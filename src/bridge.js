'use strict';
// Un ticket solo, in tre posti: Discord, gioco e sito. Qui si allineano i canali di Discord con i ticket del gioco
// (il sito legge gli stessi). Non usa discord.js: riceve le funzioni.
const crypto = require('node:crypto');

// in gioco le categorie sono quattro: il nome di quella di Discord va nel primo messaggio
const TO_GAME = { segnalazioni: 'player', store: 'shop' };
const FROM_GAME = { player: 'segnalazioni', bug: 'segnalazioni', shop: 'store', other: 'supporto' };
const MAX = 400;
const MAX_PARTS = 5;
// controlli, il simbolo dei colori di Minecraft e i separatori di riga Unicode
const HIDDEN = new RegExp('[' + [[0, 31], [127, 159], [167, 167], [0x2028, 0x2029]]
  .map(range => range.map(code => '\\u' + code.toString(16).padStart(4, '0')).join('-')).join('') + ']+', 'g');

function clean(text) {
  return String(text).replace(HIDDEN, ' ').trim();
}

// il gioco accetta messaggi corti: quelli lunghi arrivano a pezzi, tagliati tra le parole
function split(text) {
  const parts = [];
  let rest = text;
  while (rest.length > MAX && parts.length < MAX_PARTS - 1) {
    const space = rest.lastIndexOf(' ', MAX);
    const cut = space > MAX / 2 ? space : MAX;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  parts.push(rest.length > MAX ? rest.slice(0, MAX - 1).trim() + '…' : rest);
  return parts.filter(Boolean);
}

// chi non ha collegato Minecraft compare col nome Discord e un identificativo sempre uguale, che in gioco non esiste
function external(discordId, name) {
  const h = crypto.createHash('sha256').update(`discord:${discordId}`).digest('hex');
  return {
    uuid: `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`,
    name: ('dc_' + String(name || '').replace(/[^A-Za-z0-9_]/g, '')).slice(0, 16)
  };
}

function createBridge({ game, discord, records }) {
  // messaggi partiti da Discord: nel canale ci sono già
  const echoes = [];
  const echo = (ticket, author, text) => `${ticket}|${author}|${text}`;
  let chain = Promise.resolve();
  // una cosa alla volta, così niente canali o messaggi doppi
  const queue = task => {
    const run = chain.then(task);
    chain = run.catch(() => {});
    return run;
  };
  const identity = (discordId, name) => game.actorOf(discordId) || external(discordId, name);

  async function mirror(channelId, ticket) {
    for (let index = records.get(channelId).gameSent || 0; index < ticket.entries.length; index++) {
      const entry = ticket.entries[index];
      const known = echoes.indexOf(echo(ticket.id, entry.author, entry.text));
      if (known >= 0) echoes.splice(known, 1);
      else await discord.entry(channelId, entry);
      records.update(channelId, { gameSent: index + 1 });
    }
    // il file del gioco si aggiorna con un paio di secondi di ritardo: se è più vecchio di quello che abbiamo
    // appena fatto da Discord, il suo stato non va preso per un cambiamento
    if ((ticket.updatedAt || 0) < (records.get(channelId).gameAt || 0)) return;
    const before = records.get(channelId).gameStatus || 'open';
    if (before === ticket.status) return;
    if (ticket.status === 'closed') {
      if (records.get(channelId).status === 'open') await discord.close(channelId, ticket.closedBy);
    } else if (before === 'closed') {
      if (records.get(channelId).status === 'closed') await discord.reopen(channelId);
    } else {
      await discord.notice(channelId, ticket.status === 'claimed' ? 'claimed' : 'released', ticket.claimedBy);
    }
    records.update(channelId, { gameStatus: ticket.status });
  }

  // il ticket nasce in gioco appena nasce il canale; se il gioco non risponde si riprova al giro dopo
  async function open(channelId) {
    const record = records.get(channelId);
    if (!record || record.status !== 'open' || record.game || record.gameRefused) return null;
    const text = clean(`[${discord.label(record.categoryKey)}] Ticket aperto su Discord da ${record.ownerName || 'un utente'}`).slice(0, MAX);
    const request = { category: TO_GAME[record.categoryKey] || 'other', text };
    let actor = identity(record.ownerId, record.ownerName);
    let answer = await game.act(actor, 'create', request);
    if (!answer.ok && answer.code === 'forbidden') {
      // in gioco lo staff non apre ticket: il suo di Discord passa col nome Discord
      actor = external(record.ownerId, record.ownerName);
      answer = await game.act(actor, 'create', request);
    }
    if (!answer.ok) {
      if (!['offline', 'cooldown'].includes(answer.code)) {
        records.update(channelId, { gameRefused: answer.code });
        await discord.notice(channelId, 'refused', answer.code);
      }
      return answer;
    }
    records.update(channelId, { game: answer.ticket, ownerActor: actor, gameSent: 1, gameStatus: 'open' });
    await discord.notice(channelId, 'linked', answer.ticket);
    return answer;
  }

  async function sync() {
    for (const record of records.all()) {
      if (record.status === 'open' && !record.game && !record.gameRefused) await open(record.channelId);
    }
    for (const ticket of game.read()) {
      let channelId = records.all().find(record => record.game === ticket.id && record.status !== 'deleted')?.channelId;
      if (!channelId) {
        if (ticket.status === 'closed' || !FROM_GAME[ticket.category]) continue;
        channelId = await discord.createChannel(ticket, FROM_GAME[ticket.category], game.discordOf(ticket.ownerId));
        if (!channelId) continue;
        records.update(channelId, { game: ticket.id, ownerActor: { uuid: ticket.ownerId, name: ticket.ownerName }, gameSent: 0, gameStatus: 'open' });
      }
      await mirror(channelId, ticket);
    }
  }

  // who: { name, staff } di chi scrive o preme il pulsante su Discord
  function speaker(record, discordId, who) {
    if (discordId === record.ownerId) return { actor: record.ownerActor };
    if (who.staff) return { actor: { ...identity(discordId, who.name), discordStaff: true } };
    // un partecipante aggiunto al canale: il testo arriva col suo nome davanti
    return { actor: record.ownerActor, prefix: `(${clean(who.name)}) ` };
  }

  async function message(channelId, discordId, text, attachments, who) {
    let record = records.get(channelId);
    if (!record || record.status !== 'open') return null;
    const full = [clean(text), ...attachments.map(name => `[allegato su Discord: ${clean(name)}]`)].filter(Boolean).join(' ');
    if (!full) return null;
    if (!record.game) {
      const opened = await open(channelId);
      record = records.get(channelId);
      if (!record.game) return opened;
    }
    const current = game.read().find(ticket => ticket.id === record.game);
    if (current) await mirror(channelId, current);
    const { actor, prefix = '' } = speaker(record, discordId, who);
    for (const part of split(prefix + full)) {
      const answer = await game.act(actor, 'reply', { id: record.game, text: part });
      if (!answer.ok) return answer;
      echoes.push(echo(record.game, actor.name, part));
    }
    return { ok: true };
  }

  // kind: claim, release, close, reopen — dopo che su Discord è già stato fatto
  async function action(channelId, discordId, kind, who) {
    const record = records.get(channelId);
    if (!record?.game) return null;
    const { actor } = speaker(record, discordId, who);
    const answer = await game.act(actor, kind, { id: record.game });
    if (answer.ok) records.update(channelId, { gameStatus: answer.status, gameAt: answer.updatedAt });
    return answer;
  }

  return {
    sync: () => queue(sync),
    open: channelId => queue(() => open(channelId)),
    message: (...values) => queue(() => message(...values)),
    action: (...values) => queue(() => action(...values))
  };
}

module.exports = { createBridge, clean, split, external };
