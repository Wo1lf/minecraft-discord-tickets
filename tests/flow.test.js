#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const source = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const translations = Object.fromEntries(['it', 'en'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(root, `locales/${lang}.json`), 'utf8'))]));
class MockBuilder {
  constructor() { this.options = []; this.components = []; }
  setColor(v) { this.color = v; return this; }
  setTitle(v) { this.title = v; return this; }
  setDescription(v) { this.description = v; return this; }
  setFooter(v) { this.footer = v; return this; }
  setImage(v) { this.image = v; return this; }
  setThumbnail(v) { this.thumbnail = v; return this; }
  setCustomId(v) { this.customId = v; return this; }
  setPlaceholder(v) { this.placeholder = v; return this; }
  setMinValues(v) { this.min = v; return this; }
  setMaxValues(v) { this.max = v; return this; }
  addOptions(...v) { this.options.push(...v.flat()); return this; }
  addComponents(...v) { this.components.push(...v); return this; }
}
const panelFunctions = source.slice(source.indexOf('function panel() {'), source.indexOf('async function setup(i) {'));
const { panel, categoriesPanel } = vm.runInNewContext(`${panelFunctions}\n({panel,categoriesPanel})`, {
  cfg: () => cfg,
  EmbedBuilder: MockBuilder, ActionRowBuilder: MockBuilder, StringSelectMenuBuilder: MockBuilder,
  color: () => 0x8b5cf6, https: () => false,
  panelText: (lang, key) => translations[lang].panel[key],
  normalize: lang => lang === 'en' ? 'en' : 'it',
  categoryText: (category, lang) => lang === 'it' ? category : { ...category, ...translations.en.categories[category.key] }
});
const publicView = panel();
assert.equal(publicView.embeds.length, 1);
assert.deepEqual(publicView.components[0].components[0].options.map(o => o.value), ['it', 'en']);
assert.equal(publicView.components[0].components[0].customId, 'pt:language');
assert.ok(!publicView.embeds[0].description.includes('Segnala Giocatore/Bug'), 'No duplicated categories in public panel');
assert.ok(!publicView.embeds[0].description.includes('Report Player/Bug'), 'No EN categories in public panel');
for (const lang of ['it', 'en']) {
  const privateView = categoriesPanel(lang);
  assert.equal(privateView.embeds, undefined, 'Private step must not contain a duplicate embed');
  assert.equal(privateView.content, undefined, 'Private step is just the menu');
  assert.equal(privateView.components.length, 1);
  const select = privateView.components[0].components[0];
  assert.equal(select.customId, `pt:choose:${lang}`);
  assert.equal(select.options.length, cfg.categories.length);
  assert.equal(select.options[0].label, lang === 'it' ? cfg.categories[0].label : translations.en.categories[cfg.categories[0].key].label);
  assert.equal(select.placeholder, translations[lang].panel.categoryPlaceholder);
}
assert.ok(source.includes('if (replacePrompt) await i.deferUpdate()'), 'Choosing category must edit the private menu');
console.log('[OK] Flusso in 2 passaggi, pannello pulito e selettori IT/EN corretti.');
