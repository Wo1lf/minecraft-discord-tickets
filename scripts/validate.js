'use strict';
const assert = require('node:assert/strict');
const cfg = require('../config.json');
assert.equal(typeof cfg.brand, 'string');
assert.match(cfg.panel.color, /^#[a-f\d]{6}$/i);
assert.ok(Array.isArray(cfg.categories) && cfg.categories.length >= 1 && cfg.categories.length <= 25);
const keys = new Set();
for (const c of cfg.categories) {
  assert.match(c.key, /^[a-z0-9_-]{1,100}$/);
  assert.ok(!keys.has(c.key), `Categoria duplicata: ${c.key}`);
  keys.add(c.key);
  assert.ok(c.label.length <= 100, `Etichetta troppo lunga: ${c.label}`);
  assert.ok(c.description.length <= 100, `Descrizione troppo lunga: ${c.key}`);
  assert.ok(typeof c.emoji === 'string' && c.emoji.length > 0);
}
console.log(`[OK] Configurazione valida: ${cfg.categories.length} categorie.`);
