const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { demo, localPercussion, percussionPlan, applyPlan } = vm.runInNewContext(
  ['song', 'producer']
    .map((name) => fs.readFileSync('Web/' + name + '.js', 'utf8'))
    .join('\n') + '\n;({demo,localPercussion,percussionPlan,applyPlan})',
);
const q = 'Make me a new layer for a hi hat at fast pace';
test('Qwen sixteenth-note grid produces one editable layer without touching the mix', () => {
  const s = demo(),
    spec = localPercussion(q, s, null, {});
  assert.equal(spec.steps, 16);
  const steps = Array.from({ length: 16 }, (_, i) => (i % 2 ? 65 : 95));
  const result = applyPlan(s, percussionPlan(spec, { steps, track: 0 }), null);
  const t = result.tracks.at(-1);
  assert.deepEqual(result.tracks.slice(0, -1), s.tracks);
  assert.equal(t.voice, 'hat');
  assert.equal(t.notes.length, 16);
  assert.deepEqual(Array.from(t.notes.at(-1)), [3.75, 42, 0.12, 0.65]);
  assert.equal(t.clips[0][1], s.bars * 4);
});
test('local rhythm rejects malformed proposals and respects scope and sampling', () => {
  const s = demo(),
    spec = localPercussion(q, s, null, {});
  for (const steps of [
    [],
    Array(16).fill(0),
    Array(16).fill(101),
    Array(16).fill('10'),
  ])
    assert.throws(() => percussionPlan(spec, { steps }));
  assert.equal(localPercussion(q, s, [{ track: 1 }], {}), null);
  assert.equal(localPercussion(q, s, null, { wantsCuts: true }), null);
  assert.equal(localPercussion(q + ' and a kick', s, null, {}), null);
  assert.equal(
    localPercussion('Add a two bar snare layer', s, null, {}).steps,
    32,
  );
});
test('legacy CLI failures are excluded from agent context without changing the project', () => {
  const { prompt } = require('../Web/song.js');
  const s = demo();
  s.chat = [
    { me: true, text: 'keep this request' },
    { me: false, text: 'No changes applied. {"session_id":"private-id",' },
  ];
  const input = prompt(s, null, 'retry', 0);
  assert.match(input, /keep this request/);
  assert.doesNotMatch(input, /private-id/);
  assert.equal(s.chat.length, 2);
});
