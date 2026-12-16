// Region fields are start, length, source offset, then optional gain, fade in and fade out.
function clipSpeed(t, c) {
  return t.rate * 2 ** ((c[6] ?? 0) / 12);
}
function trimRegion(c, start, end, t) {
  const delta = start - c[0],
    length = end - start;
  const next = [
    start,
    length,
    (((c[2] + delta * clipSpeed(t, c)) % t.period) + t.period) % t.period,
  ];
  if (c.length > 3)
    next.push(
      c[3],
      Math.min(length / 2, Math.max(0, c[4] - Math.max(0, delta))),
      Math.min(length / 2, Math.max(0, c[5] - Math.max(0, c[0] + c[1] - end))),
    );
  if (c.length === 8) next.push(c[6], c[7]);
  return next;
}
function divide(s, items, points, inside = false) {
  const next = [];
  let splits = 0;
  s.tracks.forEach((t, i) => {
    const onTrack = items.filter((x) => x.track === i);
    if (!onTrack.length) return;
    const result = [];
    t.clips.forEach((c, j) => {
      if (!onTrack.some((x) => x.clip === null || x.clip === j)) {
        result.push(c);
        return;
      }
      const edges = [
        c[0],
        ...points.filter(
          (p) => p > c[0] + 0.00099 && p < c[0] + c[1] - 0.00099,
        ),
        c[0] + c[1],
      ];
      splits += edges.length - 2;
      for (let k = 1; k < edges.length; k++) {
        const a = edges[k - 1],
          b = edges[k];
        if (
          inside
            ? a >= points[0] - 0.0001 && b <= points[1] + 0.0001
            : k === edges.length - 1
        )
          next.push({ track: i, clip: result.length });
        result.push(edges.length === 2 ? c : trimRegion(c, a, b, t));
      }
    });
    t.clips = result;
  });
  return { splits, next };
}
function shiftRegions(s, items, delta, copy) {
  return items.map(({ track: i, clip: j }) => {
    const list = s.tracks[i].clips,
      c = list[j].slice();
    c[0] += delta;
    if (!copy) list[j] = c;
    return { track: i, clip: copy ? list.push(c) - 1 : j };
  });
}
function touched(s, items) {
  return items.flatMap(({ track: i, clip: j }) =>
    j === null
      ? s.tracks[i].clips.map((_, clip) => ({ track: i, clip }))
      : [{ track: i, clip: j }],
  );
}
function removeRegions(s, items) {
  s.tracks.forEach((t, i) => {
    t.clips = t.clips.filter(
      (c, j) => !items.some((x) => x.track === i && x.clip === j),
    );
  });
}
function quantizeNotes(notes, grid, period, strength = 1, swing = 0) {
  return notes.map(([x, n, d, v]) => {
    const step = Math.round(x / grid),
      to = step * grid + (step % 2 ? swing * grid : 0);
    return [
      Math.max(0, Math.min(period - 0.001, x + (to - x) * strength)),
      n,
      d,
      v,
    ];
  });
}
function gainAt(c, time) {
  const [, length, , gain = 1, fadeIn = 0, fadeOut = 0] = c;
  return (
    gain *
    Math.max(
      0,
      Math.min(
        1,
        fadeIn ? time / fadeIn : 1,
        fadeOut ? (length - time) / fadeOut : 1,
      ),
    )
  );
}
if (typeof module !== 'undefined')
  module.exports = {
    trimRegion,
    shiftRegions,
    divide,
    removeRegions,
    touched,
    quantizeNotes,
    gainAt,
  };

function levelAt(points, beat) {
  if (!points?.length) return 1;
  if (beat <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [z, v] = points[i],
      [a, u] = points[i - 1];
    if (beat <= z) return u + ((v - u) * (beat - a)) / (z - a);
  }
  return points.at(-1)[1];
}
if (typeof module !== 'undefined') module.exports.levelAt = levelAt;
