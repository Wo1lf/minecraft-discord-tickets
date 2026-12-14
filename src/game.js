'use strict';
// I ticket del gioco: si leggono dal file scritto dal server Minecraft e si scrive chiamando la sua API,
// con richieste firmate HMAC. Il collegamento Discord-Minecraft sta in due file .properties.
const crypto = require('node:crypto');
const fs = require('node:fs');

function properties(file) {
  const values = new Map();
  if (!fs.existsSync(file)) return values;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0 && !line.startsWith('#')) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/\\(.)/g, '$1'));
  }
  return values;
}

function createGame({ ticketsFile, secretFile, url, linksFile, playersFile }) {
  const path = new URL(url).pathname;
  return {
    read() {
      if (!fs.existsSync(ticketsFile)) return [];
      return JSON.parse(fs.readFileSync(ticketsFile, 'utf8')).tickets || [];
    },
    actorOf(discordId) {
      const uuid = properties(linksFile).get(`dc.${discordId}`);
      const name = uuid && properties(playersFile).get(`mc.${uuid}.name`);
      return name ? { uuid, name } : null;
    },
    discordOf(uuid) {
      return properties(linksFile).get(`mc.${uuid}`) || null;
    },
    // risponde { ok, code, ticket, status }: code dice perché il gioco ha rifiutato
    async act(actor, action, fields) {
      try {
        const body = JSON.stringify({ actor, action, ...fields });
        const time = String(Math.floor(Date.now() / 1000));
        const secret = fs.readFileSync(secretFile, 'utf8').trim();
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Ticket-Time': time,
            'X-Ticket-Signature': crypto.createHmac('sha256', secret).update(`${time}.${path}.${body}`).digest('hex')
          },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(6000)
        });
        const answer = await response.json();
        if (!response.ok) return { ok: false, code: answer.error || 'offline' };
        return { ok: true, ticket: answer.ticket?.id, status: answer.ticket?.status, updatedAt: answer.ticket?.updatedAt };
      } catch {
        return { ok: false, code: 'offline' };
      }
    }
  };
}

module.exports = { createGame };
