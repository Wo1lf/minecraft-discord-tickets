'use strict';
const assert = require('node:assert/strict');
const { clean, split, external } = require('../src/bridge');

assert.equal(clean('  hello\nworld §c! '), 'hello world  c!');

assert.deepEqual(split('short message'), ['short message']);
const parts = split('word '.repeat(600).trim());
assert.ok(parts.length > 1 && parts.length <= 5);
assert.ok(parts.every(part => part.length <= 400));

const actor = external('123', 'Some Name!');
assert.deepEqual(actor, external('123', 'Some Name!'));
assert.equal(actor.name, 'dc_SomeName');
assert.match(actor.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);

console.log('[OK] bridge helpers');
