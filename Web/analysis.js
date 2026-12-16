// Compact musical evidence for the agent. Onsets are peaks in short-window RMS growth.
// YIN-style lag differences describe periodic fragments; chords and drums can be ambiguous.
function pitchAt(data, offset, rate) {
  const size = 512,
    down = 6,
    max = 180;
  if (offset + (size + max) * down >= data.length) return null;
  let values = new Float32Array(size + max),
    energy = 0;
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    for (let j = 0; j < down; j++) sum += data[offset + i * down + j];
    values[i] = sum / down;
    energy += values[i] ** 2;
  }
  if (energy / values.length < 0.00005) return null;
  let running = 0,
    diff = new Float32Array(max);
  for (let lag = 1; lag < max; lag++) {
    let v = 0;
    for (let i = 0; i < size; i++) v += (values[i] - values[i + lag]) ** 2;
    running += v;
    diff[lag] = (v * lag) / (running || 1);
    if (lag > 6 && diff[lag - 1] < 0.15 && diff[lag] > diff[lag - 1]) {
      let a = diff[lag - 2],
        b = diff[lag - 1],
        c = diff[lag],
        period = lag - 1 + (0.5 * (a - c)) / (a - 2 * b + c);
      const note = Math.round(69 + 12 * Math.log2(rate / down / period / 440));
      if (Number.isFinite(note) && note >= 28 && note <= 97) return note;
    }
  }
  return null;
}
function evidence(data, steps, rate) {
  const seconds = data.length / rate;
  let threshold = (steps.reduce((a, b) => a + b, 0) / steps.length) * 3,
    transients = [],
    last = -10;
  for (let i = 1; i < steps.length - 1 && transients.length < 64; i++) {
    let time = (i * 512) / rate;
    if (
      time - last > 0.085 &&
      steps[i] > threshold &&
      steps[i] > steps[i - 1] &&
      steps[i] >= steps[i + 1]
    ) {
      transients.push(+time.toFixed(3));
      last = time;
    }
  }
  let notes = {},
    contour = [],
    energy = [];
  for (let i = 0; i < Math.min(192, Math.ceil(seconds * 8)); i++) {
    let midi = pitchAt(data, Math.floor((i * rate) / 8), rate);
    if (midi !== null) {
      notes[midi] = (notes[midi] || 0) + 1;
      if (contour.length < 32 && contour.at(-1)?.[1] !== midi)
        contour.push([i / 8, midi]);
    }
  }
  for (let i = 0; i < 16; i++) {
    let sum = 0,
      n = 0;
    for (
      let j = Math.floor((i * data.length) / 16);
      j < ((i + 1) * data.length) / 16;
      j += 16
    ) {
      sum += data[j] ** 2;
      n++;
    }
    energy.push(+Math.sqrt(sum / Math.max(1, n)).toFixed(3));
  }
  return {
    onsetsSeconds: transients,
    approxPitchSecondsMidi: contour,
    frequentMidi: Object.keys(notes)
      .sort((a, b) => notes[b] - notes[a])
      .slice(0, 6)
      .map(Number),
    sectionRms: energy,
  };
}
if (typeof module !== 'undefined') module.exports = { pitchAt, evidence };
