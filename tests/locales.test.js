'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const it = JSON.parse(fs.readFileSync(path.join(root, 'locales/it.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(root, 'locales/en.json'), 'utf8'));
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const sameKeys = (a, b, label) => {
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), `Missing translation keys: ${label}`);
};
for (const section of ['panel', 'buttons', 'messages']) {
  sameKeys(it[section], en[section], section);
  for (const [key, value] of Object.entries(it[section])) {
    assert.ok(typeof value === 'string' && value.trim().length, `Empty Italian ${section}.${key}`);
    assert.ok(typeof en[section][key] === 'string' && en[section][key].trim().length, `Empty English ${section}.${key}`);
    const vars = s => (s.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();
    assert.deepEqual(vars(value), vars(en[section][key]), `Different placeholders in ${section}.${key}`);
  }
}
assert.ok(cfg.categories.length <= 25, 'Discord allows at most 25 select menu options');
for (const category of cfg.categories) {
  const locale = en.categories[category.key];
  assert.ok(locale, `Missing English category ${category.key}`);
  for (const key of ['label', 'description', 'openingQuestion']) {
    assert.ok(typeof locale[key] === 'string' && locale[key].length > 0, `Missing English ${category.key}.${key}`);
  }
  assert.ok(locale.label.length <= 100 && locale.description.length <= 100, `Discord select menu label/description too long: ${category.key}`);
}
const source = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');
for (const call of source.matchAll(/(?:tr\([^,]+,|say\(i,)\s*['"]([\w]+)['"]/g)) {
  assert.ok(it.messages[call[1]], `Missing message translation ${call[1]}`);
}
assert.ok(source.includes("i.customId === 'pt:choose'"), 'Must keep compatibility with the old ticket panel');
assert.ok(source.includes("language: lang"), 'Ticket language must be saved');
assert.ok(source.includes("'pt:language'"), 'Public language selector must be present');
assert.ok(source.includes('if (replacePrompt) await i.deferUpdate()'), 'Private category menu must be updated after choosing a category');
const publicPanel = source.split('function panel() {')[1].split('function categoriesPanel')[0];
assert.ok(!publicPanel.includes('c.categories.map'), 'Public panel must not list categories twice');
const privatePanel = source.split('function categoriesPanel(lang) {')[1].split('async function setup')[0];
assert.ok(!privatePanel.includes('new EmbedBuilder'), 'Private category selection must not repeat an embed');
assert.ok(privatePanel.includes('components:'), 'Private category selector must have the menu');
assert.ok(source.includes('return await i.reply({ ...categoriesPanel(lang), flags: EPHEMERAL })'), 'Category menu must remain private');
console.log(`[OK] IT/EN, ${cfg.categories.length} ticket types, legacy panel compatible.`);
