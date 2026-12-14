'use strict';
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { Client, GatewayIntentBits, Events, ChannelType, escapeMarkdown, PermissionFlagsBits, MessageFlags, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const { configGet, configSave, allTickets, getTicket, saveTicket, updateTicket, transcriptDir } = require('./store');
const { normalize, tr, panelText, buttonText, categoryText, displayName } = require('./i18n');
const { createGame } = require('./game');
const { createBridge } = require('./bridge');
const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
if (!TOKEN || TOKEN === 'INSERISCI_IL_TOKEN' || !/^\d{16,22}$/.test(GUILD_ID || '')) {
  console.error('[ERRORE] Completa DISCORD_TOKEN e GUILD_ID nel file .env.'); process.exit(1);
}
const bot = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });
const pending = new Set();
const busy = new Set();
const cfg = () => configGet();
const EPHEMERAL = MessageFlags.Ephemeral;
const color = () => /^#[a-f\d]{6}$/i.test(cfg().panel.color) ? parseInt(cfg().panel.color.slice(1), 16) : 0x8b5cf6;
const safe = s => String(s ?? '').replace(/[&<>"']/g, x => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[x]));
const https = url => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
const slug = s => String(s || 'utente').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'utente';
const getCategory = key => cfg().categories.find(c => c.key === key);
const rolesFor = c => [...new Set((c?.staffRoleIds?.length ? c.staffRoleIds : cfg().settings.defaultStaffRoleIds || []).filter(x => /^\d{16,22}$/.test(x)))];
const admin = i => Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const localeOf = t => normalize(t?.language || 'it'); // I ticket esistenti restano in italiano.
const languageOfInteraction = i => normalize(i.locale);
const say = (i, key, values = {}) => tr(localeOf(getTicket(i.channelId)), key, values);
async function staff(i, t) {
  if (admin(i)) return true;
  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  return Boolean(member && rolesFor(getCategory(t.categoryKey)).some(id => member.roles.cache.has(id)));
}
async function allowed(i, t) { return i.user.id === t.ownerId || await staff(i, t); }
async function answer(i, data) {
  const p = typeof data === 'string' ? { content: data } : data;
  if (i.deferred) return i.editReply(p);
  if (i.replied) return i.followUp({ ...p, flags: EPHEMERAL });
  return i.reply({ ...p, flags: EPHEMERAL });
}
function commands() {
  return [
    new SlashCommandBuilder().setName('ticket-setup').setDescription('Crea ruolo staff, categoria ticket e canale log').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    new SlashCommandBuilder().setName('ticket-panel').setDescription('Pubblica il pannello ticket').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption(o => o.setName('canale').setDescription('Canale dove inviare il pannello').addChannelTypes(ChannelType.GuildText)),
    new SlashCommandBuilder().setName('ticket').setDescription('Comandi per gestire un ticket')
      .addSubcommand(s => s.setName('info').setDescription('Info del ticket'))
      .addSubcommand(s => s.setName('close').setDescription('Chiudi il ticket'))
      .addSubcommand(s => s.setName('claim').setDescription('Prendi in carico / rilascia'))
      .addSubcommand(s => s.setName('reopen').setDescription('Riapri il ticket'))
      .addSubcommand(s => s.setName('transcript').setDescription('Esporta il transcript HTML'))
      .addSubcommand(s => s.setName('add').setDescription('Aggiungi un partecipante')
        .addUserOption(o => o.setName('utente').setDescription('Utente da aggiungere').setRequired(true)))
      .addSubcommand(s => s.setName('remove').setDescription('Rimuovi un partecipante')
        .addUserOption(o => o.setName('utente').setDescription('Utente da rimuovere').setRequired(true)))
      .addSubcommand(s => s.setName('rename').setDescription('Rinomina il canale ticket')
        .addStringOption(o => o.setName('nome').setDescription('Nuovo nome').setRequired(true).setMaxLength(60)))
      .addSubcommand(s => s.setName('delete').setDescription('Elimina il ticket chiuso'))
      .addSubcommand(s => s.setName('lingua').setDescription('Cambia la lingua del ticket / Change ticket language')
        .addStringOption(o => o.setName('scelta').setDescription('Italiano / English').setRequired(true)
          .addChoices({ name: '🇮🇹 Italiano', value: 'it' }, { name: '🇬🇧 English', value: 'en' })))
      .addSubcommand(s => s.setName('language').setDescription('Change ticket language / Cambia lingua')
        .addStringOption(o => o.setName('choice').setDescription('English / Italiano').setRequired(true)
          .addChoices({ name: '🇮🇹 Italiano', value: 'it' }, { name: '🇬🇧 English', value: 'en' })))
  ].map(x => x.toJSON());
}
function buttons(status, lang = 'it') {
  const row = new ActionRowBuilder();
  if (status === 'open') row.addComponents(
    new ButtonBuilder().setCustomId('pt:claim').setLabel(buttonText(lang, 'claim')).setEmoji('🙋').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('pt:transcript').setLabel(buttonText(lang, 'transcript')).setEmoji('📄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('pt:close').setLabel(buttonText(lang, 'close')).setEmoji('🔒').setStyle(ButtonStyle.Danger));
  else row.addComponents(
    new ButtonBuilder().setCustomId('pt:reopen').setLabel(buttonText(lang, 'reopen')).setEmoji('🔓').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('pt:transcript').setLabel(buttonText(lang, 'transcript')).setEmoji('📄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('pt:delete').setLabel(buttonText(lang, 'delete')).setEmoji('🗑️').setStyle(ButtonStyle.Danger));
  return [row];
}
// Pannello pubblico essenziale: niente categorie in doppia lingua.
function panel() {
  const c = cfg();
  const e = new EmbedBuilder().setColor(color()).setTitle(c.panel.title.slice(0, 220))
    .setDescription(panelText('it', 'description'))
    .setFooter({ text: c.panel.footer });
  if (https(c.panel.imageUrl)) e.setImage(c.panel.imageUrl);
  if (https(c.panel.thumbnailUrl)) e.setThumbnail(c.panel.thumbnailUrl);
  const select = new StringSelectMenuBuilder().setCustomId('pt:language')
    .setPlaceholder(panelText('it', 'languagePlaceholder'))
    .setMinValues(1).setMaxValues(1).addOptions(
      { label: '🇮🇹 Italiano', value: 'it', description: panelText('it', 'languageItDescription') },
      { label: '🇬🇧 English', value: 'en', description: panelText('en', 'languageEnDescription') }
    );
  return { embeds: [e], components: [new ActionRowBuilder().addComponents(select)] };
}
// Risposta privata SENZA embed e SENZA testo: solo il menu tradotto.
// Il pannello pubblico resta immutato quando utenti diversi scelgono lingue diverse.
function categoriesPanel(lang) {
  lang = normalize(lang);
  const c = cfg();
  const select = new StringSelectMenuBuilder().setCustomId(`pt:choose:${lang}`)
    .setPlaceholder(panelText(lang, 'categoryPlaceholder'))
    .setMinValues(1).setMaxValues(1).addOptions(c.categories.map(item => {
      const localized = categoryText(item, lang);
      return { label: localized.label.slice(0, 100), value: item.key, description: localized.description.slice(0, 100), emoji: item.emoji };
    }));
  // Un solo selettore privato, senza embed o testo ripetuto.
  return { components: [new ActionRowBuilder().addComponents(select)] };
}
async function setup(i) {
  if (!admin(i)) return answer(i, tr(languageOfInteraction(i), 'manageGuild'));
  await i.deferReply({ flags: EPHEMERAL });
  const c = cfg(); const guild = i.guild;
  let role = (c.settings.defaultStaffRoleIds || []).map(id => guild.roles.cache.get(id)).find(Boolean);
  if (!role) role = await guild.roles.create({ name: '🎟️ Ticket Staff', color: color(), reason: 'Ticket setup' });
  let parent = guild.channels.cache.get(c.settings.defaultParentCategoryId);
  if (!parent || parent.type !== ChannelType.GuildCategory) {
    parent = await guild.channels.create({ name: '🎟️ TICKET', type: ChannelType.GuildCategory,
      permissionOverwrites: [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
        { id: bot.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels] }
      ], reason: 'Ticket setup' });
  }
  let log = guild.channels.cache.get(c.settings.logsChannelId);
  if (!log || log.type !== ChannelType.GuildText) {
    log = await guild.channels.create({ name: 'ticket-logs', type: ChannelType.GuildText, parent: parent.id,
      permissionOverwrites: [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
        { id: bot.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory] }
      ], reason: 'Ticket setup' });
  }
  c.settings.defaultStaffRoleIds = [role.id];
  c.settings.defaultParentCategoryId = parent.id;
  c.settings.logsChannelId = log.id;
  configSave();
  return answer(i, tr(languageOfInteraction(i), 'setupOk', { roleId: role.id, category: parent.name, logsId: log.id }));
}
async function publish(i) {
  if (!admin(i)) return answer(i, tr(languageOfInteraction(i), 'manageGuild'));
  await i.deferReply({ flags: EPHEMERAL });
  if (!cfg().settings.defaultStaffRoleIds?.length) return answer(i, tr(languageOfInteraction(i), 'setupFirst'));
  const channel = i.options.getChannel('canale') || i.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return answer(i, tr(languageOfInteraction(i), 'textChannelRequired'));
  const sent = await channel.send(panel());
  return answer(i, tr(languageOfInteraction(i), 'panelSent', { channelId: channel.id, url: sent.url }));
}
async function create(i, lang = 'it', replacePrompt = false) {
  lang = normalize(lang);
  const c = getCategory(i.values[0]);
  if (!c) return answer(i, tr(lang, 'categoryUnavailable'));
  const key = `${i.guildId}:${i.user.id}`;
  if (pending.has(key)) return answer(i, tr(lang, 'alreadyOpening'));
  pending.add(key);
  try {
    // Il secondo menu è privato: aggiorna QUEL messaggio, senza crearne un terzo.
    if (replacePrompt) await i.deferUpdate();
    else await i.deferReply({ flags: EPHEMERAL });
    const settings = cfg().settings;
    const own = allTickets().filter(t => t.guildId === i.guildId && t.ownerId === i.user.id && t.status === 'open' && t.origin !== 'game');
    const open = [];
    for (const t of own) if (await i.guild.channels.fetch(t.channelId).catch(() => null)) open.push(t);
    if (open.length >= Math.max(1, Number(settings.maxOpenTicketsPerUser || 1))) return answer(i, tr(lang, 'alreadyOpen', { channelId: open[0].channelId }));
    const roles = rolesFor(c).filter(id => i.guild.roles.cache.has(id));
    if (!roles.length) return answer(i, tr(lang, 'staffNotConfigured'));
    const parentId = c.parentCategoryId || settings.defaultParentCategoryId;
    const parent = i.guild.channels.cache.get(parentId)?.type === ChannelType.GuildCategory ? parentId : null;
    const basic = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
    const overwrites = [
      { id: i.guildId, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: basic },
      { id: bot.user.id, allow: [...basic, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
      ...roles.map(id => ({ id, allow: basic }))
    ];
    const name = `${slug(settings.ticketPrefix)}-${slug(c.key)}-${slug(i.user.username)}`.slice(0, 90);
    const ch = await i.guild.channels.create({ name, type: ChannelType.GuildText, parent,
      permissionOverwrites: overwrites, topic: `Ticket | owner=${i.user.id} | type=${c.key}`,
      reason: `Ticket: ${c.key}` });
    saveTicket({ guildId: i.guildId, channelId: ch.id, ownerId: i.user.id, ownerName: i.user.username, categoryKey: c.key, language: lang,
      status: 'open', claimedBy: null, extraUsers: [], createdAt: new Date().toISOString(), closedAt: null, closedBy: null });
    const localized = categoryText(c, lang);
    const embed = new EmbedBuilder().setColor(color()).setTitle(`${c.emoji} ${localized.label}`)
      .setDescription(tr(lang, 'welcome', { ownerId: i.user.id, question: localized.openingQuestion }))
      .addFields({ name: tr(lang, 'status'), value: tr(lang, 'open'), inline: true }, { name: tr(lang, 'requestedBy'), value: `<@${i.user.id}>`, inline: true })
      .setFooter({ text: `${cfg().brand} • Ticket ${ch.id}` }).setTimestamp();
    const pings = settings.mentionStaffOnOpen ? roles : [];
    await ch.send({ content: [`<@${i.user.id}>`, ...pings.map(id => `<@&${id}>`)].join(' '),
      allowedMentions: { users: [i.user.id], roles: pings }, embeds: [embed], components: buttons('open', lang) });
    // Il ticket è creato: chiudo il menu privato e mostro soltanto il link.
    const openedText = tr(lang, 'ticketOpened', { channelId: ch.id });
    await answer(i, replacePrompt ? { content: openedText, components: [] } : openedText);
    // subito anche in gioco e sul sito
    if (GAME_ON) await bridge.open(ch.id).catch(e => console.warn('[GIOCO]', e.message));
  } finally { pending.delete(key); }
}
async function requireTicket(i) {
  const t = getTicket(i.channelId);
  if (!t || t.status === 'deleted') { await answer(i, tr(languageOfInteraction(i), 'notTicket')); return null; }
  return t;
}
async function claim(i, t) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyClaim'));
  if (t.status !== 'open') return answer(i, say(i, 'ticketIsClosed'));
  if (t.claimedBy && t.claimedBy !== i.user.id) return answer(i, say(i, 'alreadyClaimed', { userId: t.claimedBy }));
  const who = t.claimedBy === i.user.id ? null : i.user.id;
  await i.deferReply({ flags: EPHEMERAL });
  updateTicket(t.channelId, { claimedBy: who });
  await i.channel.send({ content: who ? say(i, 'claimedPublic', { userId: who }) : say(i, 'releasedPublic', { userId: i.user.id }), allowedMentions: { users: [i.user.id] } });
  const mirrored = await mirrorAction(i, t, who ? 'claim' : 'release');
  return answer(i, say(i, who ? 'claimed' : 'released') + gameNote(mirrored, localeOf(t)));
}
async function transcript(channel, t) {
  const max = Math.max(100, Math.min(10000, Number(cfg().settings.transcriptMaxMessages || 2000)));
  const messages = [];
  let before;
  while (messages.length < max) {
    const batch = await channel.messages.fetch({ limit: Math.min(100, max - messages.length), ...(before ? { before } : {}) });
    if (!batch.size) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lang = localeOf(t);
  const title = `${cfg().brand} • ${categoryText(getCategory(t.categoryKey), lang)?.label || t.categoryKey}`;
  const entries = messages.map(m => {
    const name = safe(m.author?.tag || tr(lang, 'unknownUser'));
    const time = safe(new Date(m.createdTimestamp).toLocaleString(lang === 'en' ? 'en-GB' : 'it-IT', { timeZone: 'Europe/Rome' }));
    const body = m.content ? `<div class="body">${safe(m.content)}</div>` : '';
    const attachments = m.attachments.map(a => https(a.url) ? `<div>📎 <a href="${safe(a.url)}" rel="noopener noreferrer">${safe(a.name || tr(lang, 'attachment'))}</a></div>` : '').join('');
    const embeds = m.embeds.map(e => `<div class="embed"><b>${safe(e.title || 'Embed')}</b><div>${safe(e.description || '')}</div></div>`).join('');
    return `<article><div class="meta"><b>${name}</b><time>${time}</time></div>${body}${attachments}${embeds}</article>`;
  }).join('\n');
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title><style>body{font-family:system-ui,Arial;background:#121218;color:#e9e6f2;max-width:1000px;margin:30px auto;padding:0 20px}h1{color:#a58aff}small{color:#aaa}article{background:#1e1d28;border:1px solid #383449;border-radius:10px;padding:13px 16px;margin:10px 0;overflow-wrap:anywhere}.meta{display:flex;justify-content:space-between;gap:15px;color:#bea8ff}time{color:#999;font-size:.85rem}.body{white-space:pre-wrap;margin-top:9px}.embed{border-left:3px solid #9161e6;padding:8px 12px;margin-top:8px;background:#282239}a{color:#99bbff}</style></head><body><h1>🎟️ ${safe(title)}</h1><p>${tr(lang, 'transcriptChannel')}: ${safe(channel.name)}<br>${tr(lang, 'transcriptCreated')}: ${safe(t.createdAt)}<br>${tr(lang, 'transcriptOwner')}: ${safe(t.ownerId)}<br>${tr(lang, 'transcriptMessages')}: ${messages.length}${messages.length === max ? ` (${tr(lang, 'transcriptLimit', { max })})` : ''}</p>${entries || `<p>${tr(lang, 'transcriptEmpty')}</p>`}<small>${tr(lang, 'transcriptFootnote')}</small></body></html>`;
  const file = path.join(transcriptDir, `${t.channelId}.html`);
  fs.writeFileSync(file, html, { mode: 0o600 });
  return { file, count: messages.length };
}
async function sendLog(guild, t, exported, closedBy) {
  const id = cfg().settings.logsChannelId;
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (!channel?.isTextBased()) return;
  const lang = localeOf(t);
  const embed = new EmbedBuilder().setColor(color()).setTitle(tr(lang, 'logTitle'))
    .addFields(
      { name: tr(lang, 'logCategory'), value: categoryText(getCategory(t.categoryKey), lang)?.label || t.categoryKey, inline: true },
      { name: tr(lang, 'logUser'), value: t.ownerId ? `<@${t.ownerId}>` : String(t.ownerName || '-'), inline: true },
      { name: tr(lang, 'logClosedBy'), value: closedBy, inline: true },
      { name: tr(lang, 'logTicket'), value: t.channelId },
      { name: tr(lang, 'logSavedMessages'), value: String(exported.count), inline: true }
    ).setTimestamp();
  const attached = fs.statSync(exported.file).size <= 7_000_000 ? { files: [new AttachmentBuilder(exported.file)] } : {};
  await channel.send({ embeds: [embed], ...attached, allowedMentions: { parse: [] } }).catch(e => console.warn('[LOG]', e.message));
}
async function close(i, t) {
  if (!await allowed(i, t)) return answer(i, say(i, 'closeDenied'));
  if (t.status !== 'open') return answer(i, say(i, 'alreadyClosed'));
  if (busy.has(t.channelId)) return answer(i, say(i, 'busy'));
  busy.add(t.channelId);
  try {
    await i.deferReply({ flags: EPHEMERAL });
    await finishClose(i.channel, t, i.user.id, `<@${i.user.id}>`, say(i, 'closedPublic', { userId: i.user.id }));
    const mirrored = await mirrorAction(i, t, 'close');
    return answer(i, say(i, 'closedAck') + gameNote(mirrored, localeOf(t)));
  } finally { busy.delete(t.channelId); }
}
// usata sia dal pulsante di Discord sia dalla chiusura fatta in gioco o sul sito
async function finishClose(channel, t, closedById, closedByText, publicText) {
  const exported = await transcript(channel, t);
  for (const id of [t.ownerId, ...t.extraUsers].filter(Boolean)) {
    await channel.permissionOverwrites.edit(id, { SendMessages: false }).catch(e => console.warn('[PERMESSI]', e.message));
  }
  await channel.setName(`chiuso-${channel.name.replace(/^chiuso-/, '').replace(/^ticket-/, '').slice(0, 82)}`).catch(() => {});
  updateTicket(t.channelId, { status: 'closed', closedAt: new Date().toISOString(), closedBy: closedById });
  await channel.send({ content: publicText, allowedMentions: { parse: [] }, components: buttons('closed', localeOf(t)) });
  await sendLog(channel.guild, t, exported, closedByText);
}
async function finishReopen(channel, t, publicText, users) {
  for (const id of [t.ownerId, ...t.extraUsers].filter(Boolean)) await channel.permissionOverwrites.edit(id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
  await channel.setName(channel.name.replace(/^chiuso-/, '')).catch(() => {});
  updateTicket(t.channelId, { status: 'open', closedAt: null, closedBy: null });
  await channel.send({ content: publicText, allowedMentions: { users }, components: buttons('open', localeOf(t)) });
}
async function reopen(i, t) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyReopen'));
  if (t.status !== 'closed') return answer(i, say(i, 'notClosed'));
  if (busy.has(t.channelId)) return answer(i, say(i, 'busy'));
  busy.add(t.channelId);
  try {
    await i.deferReply({ flags: EPHEMERAL });
    await finishReopen(i.channel, t, say(i, 'reopenedPublic', { userId: i.user.id }), [i.user.id]);
    const mirrored = await mirrorAction(i, t, 'reopen');
    return answer(i, say(i, 'reopened') + gameNote(mirrored, localeOf(t)));
  } finally { busy.delete(t.channelId); }
}
async function sendTranscript(i, t) {
  if (!await allowed(i, t)) return answer(i, say(i, 'transcriptDenied'));
  await i.deferReply({ flags: EPHEMERAL });
  const report = await transcript(i.channel, t);
  if (fs.statSync(report.file).size > 7_000_000) return answer(i, say(i, 'transcriptTooBig'));
  return answer(i, { content: say(i, 'transcriptReady', { count: report.count }), files: [new AttachmentBuilder(report.file)] });
}
async function changeParticipant(i, t, action) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyParticipants'));
  if (t.status !== 'open') return answer(i, say(i, 'mustReopen'));
  const user = i.options.getUser('utente', true);
  if (user.bot || user.id === t.ownerId) return answer(i, say(i, 'invalidParticipant'));
  const extras = new Set(t.extraUsers || []);
  if (action === 'add') {
    if (extras.has(user.id)) return answer(i, say(i, 'participantExists'));
    await i.guild.members.fetch(user.id);
    await i.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
    extras.add(user.id);
  } else {
    if (!extras.has(user.id)) return answer(i, say(i, 'participantMissing'));
    await i.channel.permissionOverwrites.delete(user.id);
    extras.delete(user.id);
  }
  updateTicket(t.channelId, { extraUsers: [...extras] });
  await i.channel.send({ content: say(i, action === 'add' ? 'participantAdded' : 'participantRemoved', { userId: user.id }), allowedMentions: { users: action === 'add' ? [user.id] : [] } });
  return answer(i, say(i, 'participantUpdated'));
}
async function rename(i, t) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyRename'));
  const name = slug(i.options.getString('nome', true));
  await i.channel.setName(`${t.status === 'closed' ? 'chiuso' : 'ticket'}-${name}`.slice(0, 90));
  return answer(i, say(i, 'renamed', { name: i.channel.name }));
}
async function deletePrompt(i, t) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyDelete'));
  if (t.status !== 'closed') return answer(i, say(i, 'closeFirst'));
  const lang = localeOf(t);
  return answer(i, { content: tr(lang, 'deletePrompt'),
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('pt:confirmDelete').setLabel(buttonText(lang, 'confirmDelete')).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('pt:cancelDelete').setLabel(buttonText(lang, 'cancelDelete')).setStyle(ButtonStyle.Secondary)
    )] });
}
async function confirmDelete(i, t) {
  if (!await staff(i, t)) return answer(i, say(i, 'staffOnlyDelete'));
  if (t.status !== 'closed') return answer(i, say(i, 'deleteNeedsClosed'));
  if (busy.has(t.channelId)) return answer(i, say(i, 'busy'));
  busy.add(t.channelId);
  try {
    await i.deferReply({ flags: EPHEMERAL });
    updateTicket(t.channelId, { status: 'deleted', deletedAt: new Date().toISOString(), deletedBy: i.user.id });
    try { await i.channel.delete(`Ticket eliminato da ${i.user.id}`); }
    catch (e) { updateTicket(t.channelId, { status: 'closed', deletedAt: null, deletedBy: null }); throw e; }
    return answer(i, say(i, 'deleteConfirmed'));
  } finally { busy.delete(t.channelId); }
}
async function changeLanguage(i, t) {
  if (!await allowed(i, t)) return answer(i, say(i, 'languageDenied'));
  const chosen = i.options.getString('scelta') || i.options.getString('choice');
  if (!['it', 'en'].includes(chosen)) return answer(i, say(i, 'generalError'));
  updateTicket(t.channelId, { language: chosen });
  // I pulsanti presenti nei vecchi messaggi funzionano ancora; questo messaggio ha etichette nuove.
  await i.channel.send({ content: tr(chosen, 'languageChanged', { language: displayName(chosen) }), components: buttons(t.status, chosen), allowedMentions: { parse: [] } });
  return answer(i, tr(chosen, 'languageChanged', { language: displayName(chosen) }));
}
async function handleCommand(i) {
  const t = await requireTicket(i);
  if (!t) return;
  const sub = i.options.getSubcommand();
  if (sub === 'info') {
    if (!await allowed(i, t)) return answer(i, say(i, 'accessDenied'));
    return answer(i, say(i, 'infoText', { category: categoryText(getCategory(t.categoryKey), localeOf(t))?.label || t.categoryKey, status: t.status === 'open' ? tr(localeOf(t), 'open') : tr(localeOf(t), 'closed'), ownerId: t.ownerId, claimedBy: t.claimedBy ? `<@${t.claimedBy}>` : say(i, 'nobody'), createdAt: t.createdAt, language: displayName(localeOf(t)) }));
  }
  if (sub === 'claim') return claim(i, t);
  if (sub === 'close') return close(i, t);
  if (sub === 'reopen') return reopen(i, t);
  if (sub === 'transcript') return sendTranscript(i, t);
  if (sub === 'add' || sub === 'remove') return changeParticipant(i, t, sub);
  if (sub === 'rename') return rename(i, t);
  if (sub === 'delete') return deletePrompt(i, t);
  if (sub === 'lingua' || sub === 'language') return changeLanguage(i, t);
}
// ---- collegamento con i ticket del gioco e del sito ----
const server = process.env.GAME_SERVER_DIR || path.join(__dirname, '..', 'game');
const game = createGame({
  ticketsFile: process.env.GAME_TICKETS_FILE || path.join(server, 'tickets.json'),
  secretFile: process.env.GAME_SECRET_FILE || path.join(server, 'link.secret'),
  url: process.env.GAME_TICKETS_URL || 'http://127.0.0.1:3095/tickets',
  linksFile: process.env.GAME_LINKS_FILE || path.join(server, 'links.properties'),
  playersFile: process.env.GAME_PLAYERS_FILE || path.join(server, 'players.properties')
});
const GAME_ON = process.env.GAME_BRIDGE === 'on';
const GAME_TEXT = {
  it: { offline: 'il gioco non risponde: qui è fatto, in gioco e sul sito no', forbidden: 'in gioco non è permesso', closed: who => `🔒 Ticket chiuso da **${who}** (gioco o sito).`, claimed: who => `👤 Preso in carico da **${who}**.`,
    released: () => '↩️ Ticket rilasciato (gioco o sito).', reopened: '🔓 Ticket riaperto (gioco o sito).', linked: n => `✅ Ticket **#${n}**: si vede anche in gioco e sul sito.`,
    refused: () => '⚠️ In gioco non è stato possibile aprirlo (troppi ticket aperti): questo resta solo su Discord.', cooldown: 'aspetta qualche secondo e riscrivi', claimedOther: 'è già in carico a un altro', other: 'in gioco non è stato possibile',
    intro: n => `Ticket **#${n}** aperto in gioco o dal sito. Quello che scrivi qui arriva anche lì.` },
  en: { offline: 'the game is not responding: done here, not in game or on the website', forbidden: 'not allowed in game', closed: who => `🔒 Ticket closed by **${who}** (game or website).`, claimed: who => `👤 Handled by **${who}**.`,
    released: () => '↩️ Ticket released (game or website).', reopened: '🔓 Ticket reopened (game or website).', linked: n => `✅ Ticket **#${n}**: also visible in game and on the website.`,
    refused: () => '⚠️ It could not be opened in game (too many open tickets): this one stays on Discord.', cooldown: 'wait a few seconds and write again', claimedOther: 'someone else is handling it', other: 'it was not possible in game',
    intro: n => `Ticket **#${n}** opened in game or on the website. What you write here reaches them too.` }
};
const gameText = lang => GAME_TEXT[normalize(lang)] || GAME_TEXT.it;
const gameWhy = (code, lang) => {
  const text = gameText(lang);
  const found = code === 'claimed' ? text.claimedOther : code === 'closed' ? null : text[code];
  return typeof found === 'string' ? found : text.other;
};
const gameNote = (result, lang) => !result || result.ok ? '' : `\n⚠️ ${gameWhy(result.code, lang)}.`;
async function mirrorAction(i, t, kind) {
  if (!GAME_ON) return null;
  return bridge.action(t.channelId, i.user.id, kind, { name: i.user.username, staff: await staff(i, t) });
}
async function ticketChannel(channelId) {
  return bot.channels.fetch(channelId).catch(() => null);
}
async function post(channelId, content) {
  const channel = await ticketChannel(channelId);
  if (channel) await channel.send({ content: content.slice(0, 2000), allowedMentions: { parse: [] } });
}
const discordSide = {
  label(categoryKey) {
    return categoryText(getCategory(categoryKey), 'it')?.label || categoryKey;
  },
  async createChannel(ticket, categoryKey, ownerId) {
    const guild = await bot.guilds.fetch(GUILD_ID);
    await guild.roles.fetch(); await guild.channels.fetch();
    const settings = cfg().settings; const c = getCategory(categoryKey);
    const roles = rolesFor(c).filter(id => guild.roles.cache.has(id));
    if (!c || !roles.length) return null;
    const member = ownerId ? await guild.members.fetch(ownerId).catch(() => null) : null;
    const parentId = c.parentCategoryId || settings.defaultParentCategoryId;
    const parent = guild.channels.cache.get(parentId)?.type === ChannelType.GuildCategory ? parentId : null;
    const basic = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
    const channel = await guild.channels.create({ name: `${slug(settings.ticketPrefix)}-${ticket.id}-${slug(ticket.ownerName)}`.slice(0, 90), type: ChannelType.GuildText, parent,
      permissionOverwrites: [{ id: GUILD_ID, deny: [PermissionFlagsBits.ViewChannel] }, ...(member ? [{ id: member.id, allow: basic }] : []),
        { id: bot.user.id, allow: [...basic, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] }, ...roles.map(id => ({ id, allow: basic }))],
      topic: `Ticket #${ticket.id} | ${ticket.ownerName} | type=${c.key}`, reason: `In-game ticket ${ticket.id}` });
    saveTicket({ guildId: GUILD_ID, channelId: channel.id, ownerId: member?.id || '', ownerName: ticket.ownerName, categoryKey: c.key, language: 'it', origin: 'game', game: ticket.id,
      status: 'open', claimedBy: null, extraUsers: [], createdAt: new Date(ticket.createdAt).toISOString(), closedAt: null, closedBy: null });
    const embed = new EmbedBuilder().setColor(color()).setTitle(`${c.emoji} ${categoryText(c, 'it').label}`).setDescription(gameText('it').intro(ticket.id))
      .setFooter({ text: `${cfg().brand} • ${ticket.ownerName}` }).setTimestamp();
    const pings = settings.mentionStaffOnOpen ? roles : [];
    await channel.send({ content: [member ? `<@${member.id}>` : '', ...pings.map(id => `<@&${id}>`)].join(' ').trim() || undefined,
      allowedMentions: { users: member ? [member.id] : [], roles: pings }, embeds: [embed], components: buttons('open', 'it') });
    return channel.id;
  },
  async entry(channelId, entry) {
    await post(channelId, `**${escapeMarkdown(entry.author)}**${entry.staff ? ' · Staff' : ''}\n${escapeMarkdown(entry.text)}`);
  },
  async notice(channelId, kind, who) {
    await post(channelId, gameText(localeOf(getTicket(channelId)))[kind](escapeMarkdown(String(who || '-'))));
  },
  async close(channelId, who) {
    const channel = await ticketChannel(channelId); const t = getTicket(channelId);
    if (channel && t) await finishClose(channel, t, null, escapeMarkdown(who || '-'), gameText(localeOf(t)).closed(escapeMarkdown(who || '-')));
  },
  async reopen(channelId) {
    const channel = await ticketChannel(channelId); const t = getTicket(channelId);
    if (channel && t) await finishReopen(channel, t, gameText(localeOf(t)).reopened, []);
  }
};
const bridge = createBridge({ game, discord: discordSide, records: { all: allTickets, get: getTicket, update: updateTicket } });
const warned = new Set();
bot.on(Events.MessageCreate, async m => {
  const t = m.guildId === GUILD_ID && !m.author.bot && !m.system ? getTicket(m.channelId) : null;
  if (!GAME_ON || !t) return;
  try {
    const isStaff = await staff({ guild: m.guild, user: m.author, memberPermissions: m.member?.permissions }, t);
    const result = await bridge.message(m.channelId, m.author.id, m.cleanContent, [...m.attachments.values()].map(a => a.name || 'file'),
      { name: m.member?.displayName || m.author.username, staff: isStaff });
    if (!result) return;
    if (result.ok) return void await m.react('✅');
    await m.react('⚠️');
    // la spiegazione una volta sola per persona e canale
    const key = `${m.channelId}:${m.author.id}:${result.code}`;
    if (warned.has(key)) return;
    warned.add(key);
    await m.reply({ content: `⚠️ ${gameWhy(result.code, localeOf(t))}.`, allowedMentions: { parse: [], repliedUser: false } });
  } catch (e) { console.warn('[GIOCO]', e.message); }
});
let syncing = false;
async function syncGame() {
  if (syncing) return;
  syncing = true;
  try { await bridge.sync(); } catch (e) { console.warn('[GIOCO]', e.message); } finally { syncing = false; }
}

bot.once(Events.ClientReady, async client => {
  if (GAME_ON) setInterval(syncGame, 3000);
  console.log(`[ONLINE] ${client.user.tag} | ${cfg().brand}`);
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    if (!guild) throw new Error('Server Discord non trovato. Hai invitato il bot?');
    await client.application.commands.set(commands(), GUILD_ID);
    console.log('[OK] Comandi sincronizzati. Ora esegui /ticket-setup e /ticket-panel.');
  } catch (e) { console.error('[ERRORE SETUP]', e); }
});
bot.on(Events.InteractionCreate, async i => {
  if (!i.inGuild() || i.guildId !== GUILD_ID) return;
  try {
    if (i.isChatInputCommand()) {
      if (i.commandName === 'ticket-setup') return await setup(i);
      if (i.commandName === 'ticket-panel') return await publish(i);
      if (i.commandName === 'ticket') return await handleCommand(i);
      return;
    }
    if (i.isStringSelectMenu() && i.customId === 'pt:language') {
      const lang = i.values[0];
      if (!['it', 'en'].includes(lang)) return await answer(i, tr(languageOfInteraction(i), 'generalError'));
      return await i.reply({ ...categoriesPanel(lang), flags: EPHEMERAL });
    }
    // Compatibilità con i vecchi pannelli della versione 1.0 (pt:choose).
    if (i.isStringSelectMenu() && (i.customId === 'pt:choose' || i.customId === 'pt:choose:it' || i.customId === 'pt:choose:en'))
      return await create(i, i.customId.endsWith(':en') ? 'en' : 'it', i.customId !== 'pt:choose');
    if (!i.isButton()) return;
    if (i.customId === 'pt:cancelDelete') return await i.update({ content: say(i, 'deleteCancelled'), components: [] });
    const t = await requireTicket(i);
    if (!t) return;
    if (i.customId === 'pt:claim') return await claim(i, t);
    if (i.customId === 'pt:close') return await close(i, t);
    if (i.customId === 'pt:reopen') return await reopen(i, t);
    if (i.customId === 'pt:transcript') return await sendTranscript(i, t);
    if (i.customId === 'pt:delete') return await deletePrompt(i, t);
    if (i.customId === 'pt:confirmDelete') return await confirmDelete(i, t);
  } catch (e) {
    console.error('[ERRORE INTERAZIONE]', e);
    await answer(i, say(i, 'generalError')).catch(() => {});
  }
});
bot.on(Events.ChannelDelete, ch => {
  const t = getTicket(ch.id);
  if (t && t.status !== 'deleted') updateTicket(t.channelId, { status: 'deleted', deletedAt: new Date().toISOString() });
});
bot.on(Events.Error, e => console.error('[DISCORD]', e));
process.on('unhandledRejection', e => console.error('[PROMISE]', e));
bot.login(TOKEN).catch(e => { console.error('[LOGIN]', e.message); process.exit(1); });
