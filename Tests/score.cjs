const test = require('node:test'),
  assert = require('node:assert/strict');
const { demo, blank, valid, prompt, applyPlan } = require('../Web/song.js');
const midi = require('../Web/midi.js');
const plan = (...edits) => ({ message: 'test', edits });
test('demo and blank sessions validate after a JSON round trip', () => {
  for (let s of [demo(), blank()])
    assert.deepEqual(valid(JSON.parse(JSON.stringify(s))), s);
});
test('agent edits are atomic and cannot escape focus', () => {
  const s = demo();
  for (let track of ['new', 'song', 0, -1, '1'])
    assert.throws(() =>
      applyPlan(s, plan({ track: 1, gain: 0 }, { track }), 1),
    );
  assert.equal(s.tracks[1].gain, 0.58);
  let next = applyPlan(
    s,
    plan({ track: 1, pan: 0.55, asset: 'fake', script: 'bad' }),
    1,
  );
  assert.equal(next.tracks[1].pan, 0.55);
  assert.equal(next.tracks[1].asset, undefined);
  assert.deepEqual(next.tracks[0], s.tracks[0]);
  assert.equal(next.tracks[1].script, undefined);
});
test('invalid notes, gain, tempo, clip timing and references are rejected', () => {
  for (const patch of [
    { notes: [[0, 155, 1, 1]] },
    { notes: [[1, 40, -1, 0.4]] },
    { gain: 9 },
    { pan: NaN },
    { clips: [[-2, 4, 0]] },
    { voice: 'constructor' },
    { period: 0 },
    { reverse: 1 },
  ]) {
    assert.throws(() => applyPlan(demo(), plan({ track: 0, ...patch }), null));
  }
  assert.throws(() => applyPlan(demo(), plan({ track: 'song', bpm: 0 }), null));
  assert.throws(() => applyPlan(demo(), plan({ track: 99 }), null));
});
test('build a new song, retain existing tracks and make changes to one layer', () => {
  const s = applyPlan(
    blank(),
    plan(
      { track: 'song', bpm: 95, bars: 8 },
      { track: 'new', notes: [[0, 60, 1, 0.7]] },
    ),
    null,
  );
  assert.equal(s.bpm, 95);
  assert.deepEqual(s.tracks[0].clips, [[0, 32, 0]]);
  assert.equal(
    applyPlan(s, plan({ track: 0, voice: 'pad' }), 0).tracks[0].voice,
    'pad',
  );
});
test('prompt excludes audio references and older chat', () => {
  const s = demo();
  s.tracks[0].asset = 'secret';
  s.chat = [
    { me: true, text: 'oldest' },
    ...Array(8).fill({ me: false, text: 'recent' }),
  ];
  let q = prompt(s, 2, 'test', 1);
  assert.doesNotMatch(q, /secret|oldest/);
  assert.match(q, /ONLY track 2/);
  assert.match(q, /recent/);
});
test('standard MIDI chunks include tempo and one track per instrument', () => {
  let s = demo(),
    data = Buffer.from(midi(s));
  assert.equal(data.toString('ascii', 0, 4), 'MThd');
  assert.equal(data.readUInt16BE(10), 8);
  assert.equal(data.readUInt16BE(12), 480);
  let i = 14,
    n = 0;
  while (i < data.length) {
    assert.equal(data.toString('ascii', i, i + 4), 'MTrk');
    i += 8 + data.readUInt32BE(i + 4);
    assert.deepEqual([...data.subarray(i - 3, i)], [255, 47, 0]);
    n++;
  }
  assert.equal(n, 8);
  assert.equal(i, data.length);
  assert.throws(() => midi(blank()));
});

test('analysis identifies A4, ignores silence and spaces transients', () => {
  const { pitchAt, evidence } = require('../Web/analysis.js');
  const tone = Float32Array.from(
    { length: 44100 },
    (_, i) => 0.4 * Math.sin((i * 2 * Math.PI * 440) / 44100),
  );
  assert.equal(pitchAt(tone, 0, 44100), 69);
  assert.equal(pitchAt(new Float32Array(12000), 0, 44100), null);
  const steps = Array(90).fill(0);
  steps[12] = 1;
  steps[14] = 0.5;
  steps[60] = 1;
  const e = evidence(tone, steps, 44100);
  assert.deepEqual(e.frequentMidi, [69]);
  assert.equal(e.onsetsSeconds.length, 2);
  assert.equal(e.sectionRms.length, 16);
});

const {
  targets,
  proposal,
  productionPrompt,
  referenceRequest,
} = require('../Web/song.js');
const {
  trimRegion,
  shiftRegions,
  divide,
  removeRegions,
  touched,
  quantizeNotes,
  gainAt,
  levelAt,
} = require('../Web/regions.js');
test('focus protects other layers and detaches only selected repetitions', () => {
  const s = demo(),
    scope = [
      { track: 0, clip: 1 },
      { track: 0, clip: 3 },
      { track: 1, clip: null },
    ];
  const next = applyPlan(
    s,
    plan(
      { track: 0, gain: 0.23 },
      { track: 1, tone: 0.24 },
      { track: 0, echo: 0.1 },
    ),
    scope,
  );
  assert.equal(next.tracks.length, 8);
  assert.deepEqual(
    next.tracks[0].clips.map((c) => c[0]),
    [0, 32],
  );
  assert.deepEqual(
    next.tracks[7].clips.map((c) => c[0]),
    [16, 48],
  );
  assert.equal(next.tracks[7].gain, 0.23);
  assert.equal(next.tracks[7].echo, 0.1);
  assert.equal(next.tracks[1].tone, 0.24);
  assert.deepEqual(next.tracks[2], s.tracks[2]);
  assert.deepEqual(s, demo());
  for (let edit of [
    { track: 2 },
    { track: 'song' },
    { track: 'new' },
    { track: 0, clips: [[15, 2, 0]] },
    { track: 0, solo: true },
  ])
    assert.throws(() => applyPlan(s, plan(edit), scope));
  assert.match(productionPrompt(s, scope, 'adjust these', 0), /track 0 clip 3/);
});
test('reference requests produce independent studies and leave previous take untouched', () => {
  const q = 'recreate stronger by kanye west';
  assert.equal(referenceRequest(q, null), true);
  assert.equal(referenceRequest(q, [{ track: 0, clip: 0 }]), false);
  const s = demo(),
    p = plan(
      { track: 'song', title: 'Study', bpm: 104 },
      ...Array.from({ length: 5 }, () => ({
        track: 'new',
        notes: [[0, 44, 1, 0.4]],
      })),
    );
  assert.equal(proposal(s, p, null, q).tracks.length, 5);
  assert.doesNotMatch(productionPrompt(s, null, q, 0), /Violet Hour/);
  assert.deepEqual(s, demo());
});
test('multi-lane marquee retains pre/post audio offsets, including speed and wrap', () => {
  const s = demo();
  s.tracks[0].rate = 1.5;
  const { splits, next } = divide(
    s,
    targets(0).concat(targets(1)),
    [18, 28],
    true,
  );
  assert.equal(splits, 4);
  assert.deepEqual(next, [
    { track: 0, clip: 2 },
    { track: 1, clip: 1 },
  ]);
  assert.deepEqual(s.tracks[0].clips.slice(1, 4), [
    [16, 2, 0],
    [18, 10, 3],
    [28, 4, 2],
  ]);
  assert.deepEqual(trimRegion([10, 4, 0], 9, 14, s.tracks[0]), [9, 5, 14.5]);
  valid(s);
});
test('group copy, move and removal preserve source clips', () => {
  const s = demo(),
    src = touched(s, [
      { track: 0, clip: 0 },
      { track: 1, clip: 0 },
    ]);
  const added = shiftRegions(s, src, 4, true);
  shiftRegions(s, added, 2, false);
  assert.deepEqual(
    added.map((x) => s.tracks[x.track].clips[x.clip][0]),
    [6, 22],
  );
  removeRegions(s, added);
  assert.deepEqual(s, demo());
});
test('gain curves, fades and swing use beat units and validate bounds', () => {
  const c = [0, 4, 0, 0.8, 1, 1];
  assert.deepEqual(
    [0, 0.5, 2, 3.5, 4].map((x) => gainAt(c, x)),
    [0, 0.4, 0.8, 0.4, 0],
  );
  assert.equal(
    levelAt(
      [
        [2, 1],
        [4, 0],
      ],
      3,
    ),
    0.5,
  );
  assert.equal(levelAt([], 3), 1);
  const s = demo();
  s.tracks[0].clips = [c];
  s.tracks[0].volume = [
    [0, 0.5],
    [4, 0.9],
  ];
  valid(s);
  c[5] = 3;
  assert.throws(() => valid(s));
  assert.equal(
    quantizeNotes([[0.46, 60, 1, 0.7]], 0.5, 4, 1, 0.16)[0][0],
    0.58,
  );
});
