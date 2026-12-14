'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { root } = require('./store');

const supported = ['it', 'en'];
const locales = {};
for (const lang of supported) {
  locales[lang] = JSON.parse(fs.readFileSync(path.join(root, 'locales', `${lang}.json`), 'utf8'));
}
function normalize(lang) { return String(lang || '').toLowerCase().startsWith('en') ? 'en' : 'it'; }
function pick(locale, section, key) {
  return locales[normalize(locale)]?.[section]?.[key] ?? locales.it?.[section]?.[key];
}
function tr(lang, key, values = {}) {
  const value = pick(lang, 'messages', key);
  if (typeof value !== 'string') throw new Error(`Missing locale message: ${key}`);
  return value.replace(/\{([a-zA-Z0-9_]+)\}/g, (_whole, variable) => String(values[variable] ?? ''));
}
function panelText(lang, key) { return pick(lang, 'panel', key); }
function buttonText(lang, key) { return pick(lang, 'buttons', key); }
function categoryText(category, lang) {
  if (!category) return null;
  if (normalize(lang) === 'it') return category;
  return { ...category, ...(locales.en.categories?.[category.key] || {}) };
}
function displayName(lang) { return normalize(lang) === 'en' ? 'English' : 'Italiano'; }
module.exports = { supported, normalize, tr, panelText, buttonText, categoryText, displayName };
