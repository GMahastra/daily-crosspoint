import assert from 'node:assert/strict';
import { applyTopics } from '../scripts/set-topics.mjs';

const toml = 'A = "1"\nREAD_LISTS = """\nOne | wikipedia | old\n"""\nZ = "2"\n';
const terms = (p) => Array.from({ length: 31 }, (_, i) => `${p} ${i}`);
const run = (over = {}) => applyTopics({ toml, history: {}, month: '2027-01', sets: { One: terms('new') }, ...over });

const ok = run();
assert.match(ok.toml, /^A = "1"\nREAD_LISTS = """\nOne \| wikipedia \| new 0; new 1;/);
assert.ok(ok.toml.endsWith('new 30\n"""\nZ = "2"\n'), 'the rest of wrangler.toml is untouched');
assert.equal(ok.history['2027-01'].length, 31);

assert.throws(() => run({ sets: { One: terms('new').slice(1) } }), /needs 31/);
assert.throws(() => run({ sets: { One: [...terms('new').slice(1), 'NEW  1'] } }), /twice/);
assert.throws(() => run({ sets: { Two: terms('new') } }), /lists must be/);
// used within the last year: refused, whatever the spelling
for (const month of ['2027-01', '2026-12', '2026-01', '2025-12']) assert.throws(() => run({ history: { [month]: ['New 3'] } }), /used in/, month);
assert.equal(run({ history: { '2025-11': ['new 3'] } }).history['2027-01'].length, 31, '14 months later it may come back');
assert.throws(() => run({ sets: { One: [...terms('new').slice(1), 'bad; term'] } }), /character/);
console.log('topics: all assertions passed');
