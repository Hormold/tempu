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

const production = require('node:vm').runInNewContext(
  ['song', 'research']
    .map((name) =>
      require('node:fs').readFileSync(
        require.resolve('../Web/' + name + '.js'),
        'utf8',
      ),
    )
    .join('\n') +
    '\n;({researchTopic,parseStudy,makeCuts,referenceRequest,realize,layer})',
  { URL },
);
test('artist search isolates a subject and respects existing targets', () => {
  const q = 'Create a beat like Big Sean with my private demo';
  assert.equal(production.researchTopic(q), 'Big Sean');
  assert.equal(
    production.researchTopic('Make a The Weeknd type beat'),
    'The Weeknd',
  );
  assert.equal(
    production.researchTopic('Recreate Stronger by Kanye West'),
    'Stronger by Kanye West',
  );
  assert.equal(
    production.researchTopic('Sample this like my private demo'),
    '',
  );
  assert.equal(production.referenceRequest(q, null), true);
  assert.equal(production.referenceRequest(q, 0), false);
});
test('study filters duplicate, uncredited and unsafe links', () => {
  const item = { title: 'Song', fact: 'Credit', source: 'https://example.org' };
  const tracks = [
    { ...item, source: 'file:///private' },
    { ...item, source: 'https://user@example.org' },
    { ...item, fact: '' },
  ];
  assert.throws(() => production.parseStudy(JSON.stringify({ tracks })));
  tracks.push(item, item);
  assert.equal(
    production.parseStudy(JSON.stringify({ tracks })).tracks.length,
    1,
  );
});
function fixtureAudio() {
  return {
    ...production.layer('Loop', 'audio', [], 8, [[0, 4, 2]], 0),
    asset: 'A'.repeat(36),
    analysis: { seconds: 4 },
  };
}
test('pitch, reverse, phrase repeats and loop boundaries use source seconds', () => {
  const clip = production.makeCuts(
    [[0, 1, 8, 12, true]],
    fixtureAudio(),
    120,
    2,
    4,
  );
  assert.equal(clip.length, 2);
  assert.equal(clip[1][0], 4);
  assert.equal(clip[0][1], 3);
  assert.equal(clip[0][2], 0);
  for (const invalid of [
    [0, 4, 1],
    [0, -1, 1],
    [0, 1, 2, 25],
    [0, 1, 2, 0, 1],
  ])
    assert.throws(() => production.makeCuts([invalid], fixtureAudio(), 120, 2));
});
test('sample edits need explicit intent and cannot add layers while focused', async () => {
  const song = demo(),
    ctx = { samples: [fixtureAudio()], wantsCuts: true },
    request = plan({ track: 'new', sample: 0, cuts: [[0, 0, 1, -7, true]] });
  await assert.rejects(production.realize(song, request, 0, 'sample', ctx));
  await assert.rejects(
    production.realize(song, request, null, 'compose', {
      ...ctx,
      wantsCuts: false,
    }),
  );
  const result = await production.realize(song, request, null, 'sample', ctx);
  assert.equal(result.tracks.at(-1).clips[0][6], -7);
  assert.equal(result.tracks.length, song.tracks.length + 1);
});
test('tempo edits keep referenced source seconds and playback speed aligned', () => {
  const s = demo();
  s.bpm = 120;
  s.references = [fixtureAudio()];
  s.tracks.push(fixtureAudio());
  const next = applyPlan(s, plan({ track: 'song', bpm: 90 }), null);
  for (const t of [next.references[0], next.tracks.at(-1)]) {
    assert.equal(t.clips[0][2], 1.5);
    assert.equal(t.period, 6);
    assert.equal(t.rate, 0.75);
  }
});
test('spectral measurements distinguish bass and treble and handle silence', () => {
  const { fingerprint } = require('../Web/analysis.js');
  function profile(hz) {
    const a = Float32Array.from({ length: 16000 }, (_, i) =>
      Math.sin((2 * Math.PI * hz * i) / 16000),
    );
    return fingerprint(a, a, 16000);
  }
  assert.equal(profile(0).width, 0);
  assert.ok(
    profile(50).bandPercentSubBassMidPresenceAir[0] >
      profile(6000).bandPercentSubBassMidPresenceAir[0],
  );
});

const crateTools = require('node:vm').runInNewContext(
  ['song', 'research', 'engines']
    .map((name) =>
      require('node:fs').readFileSync(
        require.resolve('../Web/' + name + '.js'),
        'utf8',
      ),
    )
    .join('\n') +
    '\n;({crateIntent,crateCount,cratePlan,localScore,keyHint,groove,recordRange,realize})',
  { URL },
);
test('route source requests without hijacking normal edits or research', () => {
  for (const q of [
    'Generate me ten obscure-sounding soul records to sample',
    'Create three guitar recordings',
    'Use Lyria 4 for a new hook',
    'Generate a piano break and flip it',
  ])
    assert.ok(crateTools.crateIntent(q), q);
  for (const q of [
    'Make this sample warmer',
    'Create a beat like Big Sean and compare three records',
    'What does Lyria cost?',
    'Flip the selected sample',
  ])
    assert.equal(crateTools.crateIntent(q), false, q);
  assert.equal(
    crateTools.crateCount('Generate ten obscure-sounding soul records'),
    10,
  );
  assert.equal(crateTools.crateCount('Make 99 versions'), 10);
  assert.equal(crateTools.crateCount('Create an instrumental at 90 BPM'), 1);
});
test('local composer validates motifs and discards untrusted plan fields', () => {
  const raw = JSON.stringify({
    records: [
      {
        title: 'Theme',
        prompt: 'minor keys',
        motif: [
          [1, 75, 0.25, 0.4],
          [0, 160, 1, 1],
        ],
        asset: 'fake',
        bpm: 400,
      },
    ],
  });
  const [meta] = crateTools.cratePlan(raw, 1);
  assert.equal(meta.motif.length, 1);
  assert.equal(meta.asset, undefined);
  assert.equal(meta.bpm, 160);
  assert.throws(() => crateTools.cratePlan(raw, 2));
  assert.equal(crateTools.localScore(meta, 2).tracks[2].notes[0][1], 75);
  for (let i = 0; i < 12; i++)
    assert.equal(
      crateTools.localScore({ prompt: 'F minor soul keys with drums' }, i)
        .tracks[0].notes[0][1],
      53,
    );
});
test('agent melodies transpose from C alongside chords and bass', () => {
  const meta = { prompt: 'F minor soul', motif: [[1, 75, 0.25, 0.4]] };
  const tracks = crateTools.localScore(meta, 2).tracks;
  assert.deepEqual(
    Array.from(tracks, (t) => t.notes[0][1]),
    [53, 41, 80],
  );
  assert.equal(tracks[0].notes[1][1], 56);
  const major = crateTools.localScore(
    { ...meta, prompt: 'E♭ major soul' },
    2,
  ).tracks;
  assert.equal(major[0].notes[1][1], 55);
  assert.equal(major[2].notes[0][1], 78);
});
test('render the written eight-bar progression using the requested chord roots', () => {
  const score = crateTools.localScore(
    { prompt: 'F minor soul. Chords: Fm, Bbm, Eb, Ab, Db, Bbm, Cm, Fm.' },
    4,
  );
  assert.deepEqual(
    Array.from(
      score.tracks[1].notes.filter((n) => n[0] % 4 === 0),
      (n) => n[1],
    ),
    [41, 46, 39, 44, 37, 46, 36, 41],
  );
});
test('Crate hook picks leave enough source for a three-second instrumental reference', () => {
  const a = {
    seconds: 20,
    estimatedBpm: 174,
    sectionRms: [0.1, 0.1, 0.2, 1],
    onsetsSeconds: [18, 19],
  };
  assert.ok(crateTools.groove(a) <= 17);
  assert.equal(crateTools.keyHint(a), 'Unknown');
  assert.deepEqual(
    Array.from(crateTools.recordRange({ analysis: a, start: -2, end: 55 })),
    [0, 20],
  );
});
test('agent flips cannot read outside a highlighted time range', async () => {
  const song = demo(),
    ctx = { samples: [fixtureAudio()], wantsCuts: true, bounds: [1, 2] };
  const cut = (start) =>
    plan({ track: 'new', sample: 0, cuts: [[0, start, 4, 12, false]] });
  await assert.rejects(crateTools.realize(song, cut(0.5), null, 'flip', ctx));
  const result = await crateTools.realize(song, cut(1), null, 'flip', ctx);
  assert.equal(result.tracks.at(-1).clips[0][1], song.bpm / 120);
});
test('preparing large sessions decodes one track at a time in mixer order', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const context = vm.createContext({ AudioContext: class {}, setInterval() {} });
  vm.runInContext(fs.readFileSync(require.resolve('../Web/audio.js'), 'utf8'), context);
  let loading = 0;
  context.sound = async (track, bpm) => {
    assert.equal(++loading, 1);
    assert.equal(bpm, 101);
    await new Promise((resolve) => setImmediate(resolve));
    loading--;
    return track.name;
  };
  const tracks = Array.from({ length: 16 }, (_, i) => ({ name: 'Stem ' + i }));
  const buffers = await context.prepare({ tracks, bpm: 101 });
  assert.deepEqual(Array.from(buffers), tracks.map((t) => t.name));
});
