// Standard MIDI File, format 1. Preserve the timeline in beats at 480 PPQ.
function midiFile(song) {
  const result = [],
    ppq = 480;
  const u16 = (n) => [(n >> 8) & 255, n & 255];
  const u32 = (n) => [...u16(n >>> 16), ...u16(n)];
  const ascii = (s) => Array.from(new TextEncoder().encode(s));
  function vlq(n) {
    let bytes = [n & 127];
    while ((n >>>= 7)) bytes.unshift((n & 127) | 128);
    return bytes;
  }
  function chunk(name, bytes) {
    result.push(...ascii(name), ...u32(bytes.length));
    for (let n of bytes) result.push(n);
  }
  let tracks = song.tracks.filter((t) => !t.asset);
  if (!tracks.length) throw Error('No note layers to export.');
  chunk('MThd', [0, 1, ...u16(tracks.length + 1), ...u16(ppq)]);
  chunk('MTrk', [
    0,
    255,
    81,
    3,
    ...u32(Math.round(60000000 / song.bpm)).slice(1),
    0,
    255,
    88,
    4,
    4,
    2,
    24,
    8,
    0,
    255,
    47,
    0,
  ]);
  let channel = 0;
  for (const t of tracks) {
    const drums = ['kick', 'snare', 'hat'].includes(t.voice);
    const ch = drums ? 9 : channel++ % 15;
    const c = !drums && ch >= 9 ? ch + 1 : ch;
    const name = ascii(t.name),
      data = [0, 255, 3, ...vlq(name.length), ...name];
    if (!drums)
      data.push(
        0,
        192 + c,
        {
          bass: 38,
          pad: 89,
          pluck: 45,
          bell: 10,
          saw: 81,
          keys: 4,
          strings: 48,
          organ: 16,
          guitar: 24,
          reed: 66,
          brass: 61,
        }[t.voice] ?? 0,
      );
    let events = [],
      budget = 0;
    for (let [start, len, offset] of t.clips) {
      let end = Math.min(song.bars * 4, start + len);
      for (
        let p = -(offset % t.period);
        p < (end - start) * t.rate;
        p += t.period
      ) {
        if ((budget += t.notes.length + 1) > 200000)
          throw Error('Reduce MIDI pattern density before export.');
        for (let [pos, n, d, v] of t.notes) {
          let a = start + (pos + p) / t.rate,
            z = Math.min(end, a + d / t.rate);
          if (z <= start || a >= end || v <= 0) continue;
          let tick = Math.round(Math.max(a, start) * ppq);
          events.push(
            [tick, 144 + c, n, Math.max(1, Math.round(v * 127))],
            [Math.max(tick + 1, Math.round(z * ppq)), 128 + c, n, 0],
          );
        }
      }
    }
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let last = 0;
    for (let [tick, ...event] of events) {
      data.push(...vlq(tick - last), ...event);
      last = tick;
    }
    data.push(0, 255, 47, 0);
    chunk('MTrk', data);
  }
  return Uint8Array.from(result);
}
if (typeof module !== 'undefined') module.exports = midiFile;
