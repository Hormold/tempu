// Sources are independent of the arrangement. The engine only returns a recording.
function crateIntent(q) {
  if (/\blyria\b/i.test(q))
    return /\b(?:use|generate|make|create|compose|edit|try|remix|record|extend|produce|with|using)\b/i.test(
      q,
    );
  if (
    /\b(?:fill|dig|stock|generate|make|create|add)\b[^.!?]*\bcrate\b/i.test(q)
  )
    return true;
  if (!/\b(?:generate|create|make|write|record|compose|produce)\b/i.test(q))
    return false;
  if (
    /\b(?:to sample|to chop|to flip|for sampling|then (?:chop|flip|sample)|and (?:chop|flip|sample))\b/i.test(
      q,
    )
  )
    return true;
  if (
    /\b(?:my|this|that|the|existing|using|from|with|of|selected)\s+(?:\w+\s+){0,2}(?:samples?|records?|recordings?)\b/i.test(
      q,
    ) ||
    /\b(?:beat|song|track) (?:like|inspired by)\b/i.test(q)
  )
    return false;
  return /\b(?:generate|create|make|write|compose|produce)\b[^.!?]*\b(?:samples?|recordings?|records?|sample pack)\b/i.test(
    q,
  );
}
function crateCount(q) {
  const n = q
    .match(
      /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[\w-]+\s+){0,6}?(?:records?|recordings?|samples?|songs?|takes?|tracks?|versions?|loops?|beats?|sources?|[a-z]+\s+(?:samples?|records?|songs?|recordings?|tracks?))\b/i,
    )?.[1]
    ?.toLowerCase();
  return clamp(
    Number(n) ||
      'zero one two three four five six seven eight nine ten'
        .split(' ')
        .indexOf(n),
    1,
    10,
  );
}
function cratePlan(raw, count) {
  const result = decodePlan(raw);
  check(
    Array.isArray(result.records) && result.records.length === count,
    'The producer returned an incomplete batch. Try a smaller batch.',
  );
  return result.records.map((r) => {
    check(
      typeof r.title === 'string' &&
        r.title.trim() &&
        typeof r.prompt === 'string' &&
        r.prompt.trim(),
      'Missing record description.',
    );
    const motif = Array.isArray(r.motif)
      ? r.motif
          .filter(
            (n) =>
              Array.isArray(n) &&
              n.length === 4 &&
              num(n[0], 0, 7.99) &&
              Number.isInteger(n[1]) &&
              num(n[1], 36, 96) &&
              num(n[2], 0.05, 8) &&
              num(n[3], 0, 1),
          )
          .slice(0, 24)
      : [];
    return {
      motif,
      name: r.title.trim().slice(0, 64),
      prompt: r.prompt.trim().slice(0, 1500),
      bpm: clamp(Math.round(Number(r.bpm) || 92), 65, 160),
      notes: String(r.notes || '').slice(0, 180),
      tags: (Array.isArray(r.tags) ? r.tags : [])
        .filter((x) => typeof x === 'string')
        .slice(0, 5)
        .map((x) => x.slice(0, 25)),
    };
  });
}
function keyHint(a) {
  const bins = Array(12).fill(0);
  for (const [, pitch] of a.approxPitchSecondsMidi || []) bins[pitch % 12]++;
  if (bins.filter(Boolean).length < 3) return 'Unknown';
  let high = -Infinity,
    label = '';
  for (let i = 0; i < 12; i++)
    for (const minor of [true, false]) {
      const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
      const score = steps.reduce(
        (s, n, j) =>
          s +
          bins[(i + n) % 12] * (j === 0 ? 1.55 : j === 2 || j === 4 ? 1.2 : 1),
        0,
      );
      if (score > high) {
        high = score;
        label =
          'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')[i] +
          (minor ? ' min' : ' maj');
      }
    }
  return label;
}
function groove(a) {
  const attacks = a.onsetsSeconds || [],
    len = a.seconds;
  const best = a.sectionRms.reduce(
    (top, x, i, all) => (x > all[top] ? i : top),
    0,
  );
  const pos = Math.max(
    0,
    Math.min(
      len - Math.max(3.1, 480 / (a.estimatedBpm || 100)),
      (best * len) / 16,
    ),
  );
  return (
    attacks.find((t) => t >= pos && t < Math.min(len - 3.1, pos + 1)) ?? pos
  );
}
function recordRange(item) {
  const len = item.analysis.seconds,
    a = clamp(item.start ?? 0, 0, Math.max(0, len - 0.05));
  return [a, clamp(item.end ?? len, a + 0.05, len)];
}
function midiRoot(match) {
  return (
    48 +
    { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[match[1]] +
    (['b', '♭'].includes(match[2]) ? -1 : match[2] ? 1 : 0)
  );
}
function writtenChords(text) {
  const line = text.match(
    /\b(?:progression|chords)\s*[:=]\s*([^.!?\n;]+)/,
  )?.[1];
  if (!line) return [];
  const parts = line
    .trim()
    .split(/[\s,|–—→-]+/)
    .slice(0, 8)
    .map((part) => part.match(/^([a-g])([#♯♭b]?)(maj|min|m)?(7|9)?$/));
  return parts.length >= 2 && parts.every(Boolean) ? parts : [];
}
function localScore(meta, seed) {
  const text = meta.prompt.toLowerCase();
  const key = text.match(/\b([a-g])([#♯♭b]?)\s*(minor|major|min\b|maj\b)/);
  const dark = key
    ? key[3].startsWith('min')
    : /dark|minor|haunt|noir|cinema|sad|melanchol|dust|soul/.test(text);
  const keys = /jazz|soul|keys|piano|rhodes|gospel/.test(text);
  const sparse = /solo|isolated|unaccompanied/.test(text);
  const drums =
    /drums?|break|beat|funk|hip.hop/.test(text) &&
    !/no drums|drumless/.test(text);
  const bpm = clamp(meta.bpm || (/slow|soul/.test(text) ? 82 : 104), 40, 240),
    s = { ...blank(), bpm, bars: 8 };
  const progression = writtenChords(text);
  const root = key ? midiRoot(key) : meta.motif?.length ? 48 : 48 + (seed % 7),
    prog = dark ? [0, -4, 3, -2] : [0, 5, 9, 7];
  const chord = [],
    bass = [],
    lead = [],
    kick = [],
    hat = [],
    snare = [];
  for (let i = 0; i < 8; i++) {
    const n = i % 4,
      symbol = progression.length ? progression[i % progression.length] : null,
      r = symbol ? midiRoot(symbol) : root + prog[n],
      b = i * 4,
      m = symbol ? ['m', 'min'].includes(symbol[3]) : dark ? n === 0 : n === 2;
    const tones = [
      r,
      r + (m ? 3 : 4),
      r + 7,
      r + (m || (!dark && n === 3) ? 10 : 11),
      r + 14,
    ];
    if (symbol) {
      if (!symbol[4]) tones.length = 3;
      else {
        tones[3] = r + (symbol[3] === 'maj' ? 11 : 10);
        if (symbol[4] === '7') tones.length = 4;
      }
    }
    tones.forEach((p, j) =>
      chord.push([b + j * 0.027, p, i === 6 ? 1.4 : 3.55, 0.39 - j * 0.025]),
    );
    if (i !== 6) chord.push([b + 3.53, tones[1] + 12, 0.32, 0.21]);
    bass.push([b, r - 12, 1.7, 0.51], [b + 2.51, r - 5, 0.74, 0.38]);
    const motif = [2, 4, 3, 1, 2, 0];
    for (const [j, time] of [0.53, 1.26, 2, 3.05].entries()) {
      if ((i + j + seed) % 4 === 0) continue;
      lead.push([
        b + time,
        tones[motif[(j + seed + (i > 3 ? 2 : 0)) % 6] % tones.length] + 12,
        j === 2 ? 0.9 : 0.44,
        0.32 + j * 0.03,
      ]);
    }
    kick.push([b, 36, 0.4, 0.62], [b + 2.5, 36, 0.38, 0.48]);
    snare.push([b + 1.03, 38, 0.35, 0.46], [b + 3.03, 38, 0.35, 0.5]);
    for (let j = 0; j < 8; j++)
      hat.push([b + j / 2 + (j % 2) * 0.045, 42, 0.1, j % 2 ? 0.21 : 0.34]);
  }
  function add(voice, notes, gain, fx = {}) {
    s.tracks.push({
      ...layer(
        voice,
        voice,
        notes,
        32,
        [[0, 32, 0, 1, 0.02, 0.25]],
        s.tracks.length,
        gain,
      ),
      ...fx,
    });
  }
  add(
    /string|orchestra|choir/.test(text)
      ? 'pad'
      : keys
        ? 'bell'
        : /guitar/.test(text)
          ? 'pluck'
          : 'triangle',
    chord,
    0.62,
    { tone: 0.68, room: 0.18, release: 0.34, flutter: 4, vibrato: 5 },
  );
  if (meta.motif?.length) {
    lead.length = 0;
    for (let i = 0; i < 4; i++)
      for (const [beat, note, len, velocity] of meta.motif)
        lead.push([beat + i * 8, note + root - 48, len, velocity]);
  }
  if (!sparse) {
    add('bass', bass, 0.57, { tone: 0.48 });
    add(
      /flute|wind/.test(text) ? 'sine' : ['pluck', 'fm', 'bell'][seed % 3],
      lead,
      0.43,
      { pan: 0.18, echo: 0.15, room: 0.23 },
    );
    if (drums) {
      add('kick', kick, 0.53);
      add('snare', snare, 0.35);
      add('hat', hat, 0.3);
    }
  }
  return valid(s);
}
async function recordLocal(meta) {
  const score = localScore(meta, meta.seed);
  const audio = await render(score, await prepare(score));
  return bridge('localRecord', encode(wav(audio, 16, true)), {
    info: {
      ...meta,
      bpm: score.bpm,
      key:
        'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')[
          score.tracks[0].notes[0][1] % 12
        ] +
        (score.tracks[0].notes[1][1] - score.tracks[0].notes[0][1] === 3
          ? ' min'
          : ' maj'),
    },
  });
}
async function referenceBytes(item) {
  const [a, z] = recordRange(item),
    b = await sound({ asset: item.asset }, song.bpm);
  const length = Math.min(
    b.length - Math.floor(a * sr),
    Math.round((z - a) * sr),
  );
  check(
    length >= sr * 3 && length <= sr * 30,
    'Highlight 3–30 seconds of instrumental audio in Crate.',
  );
  const clip = ctx.createBuffer(2, length, sr);
  for (let ch = 0; ch < 2; ch++)
    clip.copyToChannel(
      b
        .getChannelData(ch)
        .subarray(Math.floor(a * sr), Math.floor(a * sr) + length),
      ch,
    );
  return encode(wav(clip));
}
function engineLabel(id) {
  return (
    engines[id]?.label ||
    { stem: 'Stem', bounce: 'Layer', import: 'Imported' }[id] ||
    'Recording'
  );
}
const engines = {
  local: { label: 'Local synth', cost: 0, run: recordLocal },
  lyria: {
    label: 'Lyria 4',
    cost: 0.1,
    run: (info, options) => bridge('lyria', '', { info, ...options }),
  },
};
if (typeof module !== 'undefined')
  module.exports = { crateIntent, crateCount, keyHint, groove, recordRange };
