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
// Sample windows across the complete recording, including sections past the intro.
function fingerprint(left, right, rate) {
  const powers = [0, 0, 0, 0, 0],
    coeff = [95, 240, 2200, 7000].map(
      (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate),
    );
  let mid = 0,
    side = 0,
    attacks = 0,
    count = 0;
  const segment = Math.min(
    Math.floor(rate * 1.5),
    Math.floor(left.length / 16),
  );
  const energy = [];
  for (let section = 0; section < 16; section++) {
    const start = Math.floor(((left.length - segment) * section) / 15),
      lp = [0, 0, 0, 0];
    let rms = 0,
      previous = 0,
      last = -Infinity;
    for (let i = start; i < start + segment; i++) {
      const m = (left[i] + right[i]) / 2;
      mid += m * m;
      side += ((left[i] - right[i]) / 2) ** 2;
      rms += m * m;
      count++;
      let prior = 0;
      for (let j = 0; j < 4; j++) {
        lp[j] += coeff[j] * (m - lp[j]);
        powers[j] += (lp[j] - prior) ** 2;
        prior = lp[j];
      }
      powers[4] += (m - prior) ** 2;
      if ((i - start) % 512 === 511) {
        const value = Math.sqrt(rms / 512);
        energy.push(value);
        if (
          value > 0.016 &&
          value > previous * 1.55 &&
          i - last > rate * 0.075
        ) {
          attacks++;
          last = i;
        }
        previous = value;
        rms = 0;
      }
    }
  }
  energy.sort((a, b) => a - b);
  const total = powers.reduce((a, b) => a + b, 0) || 1;
  return {
    bandPercentSubBassMidPresenceAir: powers.map((p) =>
      Math.round((p * 100) / total),
    ),
    width: +Math.sqrt(side / Math.max(mid, 0.001)).toFixed(2),
    attacksPerSec: +((attacks * rate) / Math.max(count, 1)).toFixed(2),
    dynamicSpreadDb: +(
      20 *
      Math.log10(
        ((energy[Math.floor(energy.length * 0.9)] || 0) + 0.0001) /
          ((energy[Math.floor(energy.length * 0.1)] || 0) + 0.0001),
      )
    ).toFixed(1),
  };
}
if (typeof module !== 'undefined') module.exports.fingerprint = fingerprint;
