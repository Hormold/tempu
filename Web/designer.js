const patches = {
  'Sub pressure': {
    voice: '808',
    tone: 0.53,
    drive: 0.26,
    release: 0.42,
    glide: 0.09,
    bend: 10,
    sub: 0.1,
    low: 3,
    decay: 0.48,
    sustain: 0.78,
  },
  'Rubber bass': {
    voice: 'pulse',
    tone: 0.34,
    resonance: 6,
    detune: 8,
    sub: 0.34,
    glide: 0.05,
    decay: 0.15,
    sustain: 0.36,
  },
  'Tape keys': {
    voice: 'bell',
    detune: 6,
    vibrato: 9,
    flutter: 3.4,
    room: 0.19,
    tone: 0.65,
    high: -3,
  },
  'Crushed brass': {
    voice: 'saw',
    detune: 13,
    drive: 0.42,
    attack: 0.045,
    tone: 0.53,
    resonance: 4,
    compress: 0.5,
  },
  Mallet: {
    voice: 'fm',
    index: 3,
    ratio: 3.5,
    decay: 0.27,
    sustain: 0.06,
    room: 0.31,
    release: 0.3,
  },
  'Distant choir': {
    voice: 'pad',
    attack: 0.48,
    release: 1.6,
    vibrato: 11,
    detune: 12,
    room: 0.52,
    echo: 0.19,
    highpass: 175,
  },
  'Needle click': {
    voice: 'noise',
    decay: 0.035,
    sustain: 0,
    release: 0.02,
    highpass: 3400,
    room: 0.08,
  },
  'Glass rim': {
    voice: 'fm',
    ratio: 6.4,
    index: 5,
    decay: 0.12,
    sustain: 0,
    release: 0.06,
    highpass: 550,
    echo: 0.13,
  },
  'Filtered radio': {
    tone: 0.63,
    highpass: 420,
    drive: 0.3,
    low: -7,
    high: -4,
    resonance: 4,
  },
  'Dusty break': {
    tone: 0.71,
    drive: 0.21,
    room: 0.12,
    compress: 0.63,
    high: -3,
    low: 2,
  },
  'Wide echoes': { echo: 0.48, delayBeats: 0.75, room: 0.35, highpass: 130 },
  'Tight drums': { compress: 0.68, drive: 0.12, low: 2, high: 2, room: 0.05 },
};
const groupKeys = {
  Envelope: ['attack', 'decay', 'sustain', 'release', 'bend', 'glide'],
  Oscillator: ['detune', 'sub', 'vibrato', 'flutter', 'index', 'ratio'],
  Filter: ['tone', 'resonance', 'highpass', 'low', 'high', 'drive'],
  Space: ['echo', 'delayBeats', 'room', 'compress', 'pan', 'rate'],
};
const names = {
  bend: 'Pitch drop',
  glide: 'Glide',
  sub: 'Sub mix',
  index: 'FM depth',
  ratio: 'FM ratio',
  delayBeats: 'Delay',
  room: 'Reverb',
  low: 'Low shelf',
  high: 'High shelf',
  highpass: 'Low cut',
  compress: 'Compression',
  flutter: 'LFO speed',
  tone: 'Cutoff',
};
let group = 'Filter';
function designer(t) {
  const synth = !t.asset && !Object.hasOwn(programs, t.voice);
  const groups = Object.keys(groupKeys).filter(
    (g) => synth || !['Envelope', 'Oscillator'].includes(g),
  );
  if (!groups.includes(group)) group = 'Filter';
  const options = Object.entries(patches).filter(
    ([, p]) => !t.asset || !p.voice,
  );
  const keys = groupKeys[group].filter(
    (k) => !['index', 'ratio'].includes(k) || t.voice === 'fm',
  );
  $('tools').innerHTML = `<div class="rack">
 <div class="rackTop">${t.asset ? btn('slice', 'Slice', 'outline') + btn('reverse', 'Reverse', t.reverse ? 'active' : 'outline') : '<select id="voice" aria-label="Instrument">' + voices.map((v) => '<option ' + (v === t.voice ? 'selected' : '') + ' value="' + v + '">' + (Object.hasOwn(programs, v) ? 'Apple · ' : '') + v + '</option>').join('') + '</select>'}
 <select id="patch" aria-label="Sound presets"><option value="">Presets</option>${options.map(([k]) => '<option>' + k + '</option>').join('')}</select>
 ${groups.map((g) => btn('group' + g, g, g === group ? 'active' : '')).join('')}
 ${btn('resetDesign', 'Reset', '', 'Reset this section')}</div>
 <div class="knobs">${keys
   .map((k) => {
     const def = soundRanges[k] || bounds[k];
     const val = t[k] ?? def[2];
     return `<label><span>${names[k] || k}</span><output id="out${k + idx}">${val.toFixed(2)}</output><input aria-label="${k}" type="range" min="${def[0]}" max="${def[1]}" step="${def[1] > 100 ? 1 : 0.001}" value="${val}" id="${k + idx}"></label>`;
   })
   .join('')}</div></div>`;
  if (t.asset) {
    on('slice', chops);
    on('reverse', () => edit((s) => (s.tracks[idx].reverse = !t.reverse)));
  } else
    $('voice').onchange = (e) =>
      edit((s) => (s.tracks[idx].voice = e.target.value));
  $('patch').onchange = (e) => {
    const p = patches[e.target.value];
    if (!p) return;
    edit((s) => {
      let a = s.tracks[idx];
      if (p.voice) for (const k of Object.keys(soundRanges)) delete a[k];
      Object.assign(a, p);
    });
  };
  groups.forEach((g) =>
    on('group' + g, () => {
      group = g;
      detail();
    }),
  );
  keys.forEach((k) => bindSlider(k, t, idx));
  on('resetDesign', () =>
    edit((s) => {
      let a = s.tracks[idx],
        defaults = layer('', t.voice, [], 4, [], 0);
      for (let k of keys) {
        if (soundRanges[k]) delete a[k];
        else a[k] = defaults[k];
      }
    }),
  );
}
const impulses = new Map();
function roomImpulse(context) {
  const rate = context.sampleRate;
  if (impulses.has(rate)) return impulses.get(rate);
  const ir = context.createBuffer(2, Math.floor(rate * 1.65), rate);
  let seed = 812;
  for (let c = 0; c < 2; c++) {
    const a = ir.getChannelData(c);
    for (let i = Math.floor(rate * 0.017); i < a.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      a[i] = (seed / 2147483648 - 1) * Math.exp((-5 * i) / rate);
    }
  }
  impulses.set(rate, ir);
  return ir;
}
function effects(context, t, shape, volume, pan, master) {
  let node = shape;
  for (const [type, freq, db] of [
    ['highpass', t.highpass, 0],
    ['lowshelf', 180, t.low],
    ['highshelf', 5500, t.high],
  ]) {
    if (type === 'highpass' ? !freq : !db) continue;
    let eq = context.createBiquadFilter();
    eq.type = type;
    eq.frequency.value = freq;
    eq.gain.value = db;
    node = node.connect(eq);
  }
  if (t.compress) {
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -8 - t.compress * 26;
    compressor.ratio.value = 1 + t.compress * 11;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.13;
    node = node.connect(compressor);
  }
  node.connect(volume);
  if (t.room) {
    const reverb = context.createConvolver(),
      wet = context.createGain();
    reverb.buffer = roomImpulse(context);
    wet.gain.value = t.room;
    pan.connect(reverb).connect(wet).connect(master);
  }
}
