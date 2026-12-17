const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const { demo, blank, valid, prompt, sectionsLine, applyPlan } = require('../Web/song.js');

test('sections validate when absent, well-formed, or overlapping', () => {
  assert.doesNotThrow(() => valid(demo()));
  const s = demo();
  s.bars = 56;
  s.sections = [
    ['Door', 16, 32],
    ['Keys', 40, 56],
    ['Before', 96, 112],
    ['Knock', 116, 136],
    ['Return', 128, 160],
  ];
  assert.deepEqual(valid(JSON.parse(JSON.stringify(s))).sections, s.sections);
  const kept = applyPlan(s, { message: 'ok', edits: [{ track: 0, gain: 0.5 }] }, null);
  assert.deepEqual(kept.sections, s.sections);
});

test('invalid sections are rejected', () => {
  const base = () => ({ ...blank(), bars: 16 });
  for (const bad of [
    'not-an-array',
    [['', 0, 4]],
    [['x'.repeat(65), 0, 4]],
    [[123, 0, 4]],
    [['OnlyTwo', 0]],
    [['Four', 0, 4, 8]],
    [['Neg', -1, 4]],
    [['ZeroLen', 8, 8]],
    [['Reversed', 12, 8]],
    [['PastEnd', 60, 68]],
    [['NaN', 0, NaN]],
    Array.from({ length: 65 }, (_, i) => ['S' + i, 0, 4]),
  ]) {
    assert.throws(() => valid({ ...base(), sections: bad }), /Invalid sections/);
  }
});

test('prompt includes 1-based bar summary and sections in session JSON', () => {
  const s = demo();
  assert.doesNotMatch(prompt(s, null, 'hello', 0), /Sections \(bars, 1-based\):/);
  s.bars = 56;
  s.sections = [
    ['Door', 16, 32],
    ['SingleBar', 0, 4],
    ['Knock', 116, 136],
    ['Return', 128, 160],
  ];
  assert.equal(
    sectionsLine(s),
    '\nSections (bars, 1-based): Door 5–8, SingleBar 1, Knock 30–34, Return 33–40',
  );
  const out = prompt(s, null, 'rework the Knock section', 0);
  assert.match(out, /Sections \(bars, 1-based\): Door 5–8, SingleBar 1, Knock 30–34, Return 33–40/);
  assert.match(out, /"sections":\[\["Door",16,32\]/);
});

test('tasteContext always prepends producerNotes even when learning is paused or votes are empty', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../Web/taste.js'), 'utf8');
  let votesReply = '[]',
    notesReply = 'Prefer warm low-end and restrained hats.';
  const sandbox = {
    localStorage: { learnTaste: 'off' },
    status: {},
    toast: () => {},
    esc: (x) => String(x),
    btn: () => '',
    bridge: async (op) => {
      if (op === 'tasteRead') return votesReply;
      if (op === 'producerNotes') return notesReply;
      return '';
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);

  await sandbox.reloadTaste();
  const paused = sandbox.tasteContext();
  assert.match(paused, /Standing notes from the artist/);
  assert.match(paused, /Prefer warm low-end/);
  assert.doesNotMatch(paused, /Cross-project musical tendencies/);

  sandbox.localStorage.learnTaste = 'on';
  votesReply = JSON.stringify([{ kept: true, traits: ['sparse palette'] }]);
  await sandbox.reloadTaste();
  const both = sandbox.tasteContext();
  assert.ok(both.indexOf('Standing notes') < both.indexOf('Cross-project musical tendencies'));

  notesReply = '';
  await sandbox.reloadTaste();
  const votesOnly = sandbox.tasteContext();
  assert.doesNotMatch(votesOnly, /Standing notes/);
  assert.match(votesOnly, /Cross-project musical tendencies/);
});
