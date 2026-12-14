'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const configFile = path.join(root, 'config.json');
const dataDir = path.join(root, 'data');
const ticketFile = path.join(dataDir, 'tickets.json');
const transcriptDir = path.join(dataDir, 'transcripts');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(transcriptDir, { recursive: true });

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return structuredClone(fallback);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
let config = readJson(configFile, {});
let db = readJson(ticketFile, { tickets: {} });
if (!db.tickets || typeof db.tickets !== 'object') db = { tickets: {} };
function configGet() { return config; }
function configSave() { writeJson(configFile, config); }
function allTickets() { return Object.values(db.tickets); }
function getTicket(id) { return db.tickets[id] || null; }
function saveTicket(ticket) { db.tickets[ticket.channelId] = ticket; writeJson(ticketFile, db); return ticket; }
function updateTicket(id, patch) {
  if (!db.tickets[id]) return null;
  Object.assign(db.tickets[id], patch);
  writeJson(ticketFile, db);
  return db.tickets[id];
}
module.exports = { root, configGet, configSave, allTickets, getTicket, saveTicket, updateTicket, transcriptDir };
