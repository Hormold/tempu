let tool = 'pointer',
  snap = 0.25,
  clipboard = null;
const snapBeat = (x, bypass = false) =>
  bypass || !snap ? Math.round(x * 1000) / 1000 : Math.round(x / snap) * snap;
const regions = () => touched(song, targets(focus));
const region = (s, x) => s.tracks[x.track].clips[x.clip];
function chooseTool(k) {
  tool = k;
  $('board').dataset.tool = k;
  for (const name of ['pointer', 'cut', 'marquee', 'eraser', 'fade'])
    $(name).classList.toggle('active', k === name);
}
function setupTools() {
  Object.assign(paths, {
    pointer: 'M5 3l15 10-7 1-4 7Z',
    cut: 'M9 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M8 9l13 11M8 15 21 4',
    marquee: 'M3 8V4h4m4 0h2m4 0h4v4m0 4v1m0 3v4h-4m-4 0h-2m-4 0H3v-4m0-4v-1',
    eraser: 'M3 14 14 3l7 7-10 11H9z M7 10l8 7 M9 21h12',
    fade: 'M3 19h18V5Q17 17 3 19Z',
    copy: 'M8 8h12v13H8zM4 15V4h12',
    join: 'M10 7H4v10h6m4-10h6v10h-6M7 12h10',
  });
  const tools = [
    ['pointer', 'Pointer · V'],
    ['marquee', 'Marquee · R · Drag across layers to isolate a passage'],
    ['cut', 'Scissors · T · Click to cut'],
    ['fade', 'Fades · F · Drag from either side'],
    ['eraser', 'Eraser · E'],
  ];
  $('toolset').innerHTML = tools
    .map(([k, title]) => btn(k, icon(k), '', title))
    .join('');
  tools.forEach(([k]) => on(k, () => chooseTool(k)));
  chooseTool(tool);
  $('snap').onchange = () => (snap = +$('snap').value);
  on('ops', operations);
}
async function commitRegions(next, list, show = false) {
  if (locked()) return;
  const prior = focus;
  focus = null;
  if (await commit(next)) {
    const item = list[0];
    anchor = item ?? null;
    if (item) {
      idx = item.track;
      ci = item.clip ?? 0;
    }
    panel = show && list.length === 1 ? 'Region' : '';
    setTargets(list, item, false);
  } else {
    focus = prior;
    paint();
  }
}
function cutAt(points, items = regions(), inside = false) {
  if (!items.length) return toast('Select a layer or clip to cut.');
  const next = clone(song),
    result = divide(next, items, points, inside);
  if (!result.splits && !inside) return toast('Place the cut inside a region.');
  if (!result.next.length) return toast('No clips in this range.');
  return commitRegions(next, result.next);
}
function copySelected() {
  const items = regions();
  if (!items.length) return toast('Select clips to copy.');
  clipboard = items.map((x) => ({
    track: x.track,
    c: clone(region(song, x)),
    source: song.tracks[x.track].asset || song.tracks[x.track].name,
  }));
  toast('Copied ' + items.length + ' regions. Click the ruler and paste.');
}
function pasteSelected() {
  if (!clipboard) return toast('Copy some regions first.');
  let s = clone(song),
    a = Math.min(...clipboard.map((x) => x.c[0]));
  if (
    clipboard.some(
      (x) => (s.tracks[x.track]?.asset || s.tracks[x.track]?.name) !== x.source,
    )
  )
    return toast('Source layers changed. Copy again.');
  const list = clipboard.map(({ track, c }) => ({
    track,
    clip:
      s.tracks[track].clips.push([
        Math.max(0, c[0] + snapBeat(head) - a),
        ...c.slice(1),
      ]) - 1,
  }));
  fit(s);
  commitRegions(s, list);
}
function removeSelected(items = regions()) {
  if (!items.length) return;
  const s = clone(song);
  removeRegions(s, items);
  commitRegions(s, []);
}
function duplicateSelection() {
  const items = regions();
  if (!items.length) return;
  const clips = items.map((x) => region(song, x)),
    delta =
      Math.max(...clips.map((c) => c[0] + c[1])) -
      Math.min(...clips.map((c) => c[0]));
  const next = clone(song),
    list = shiftRegions(next, items, delta, true);
  fit(next);
  commitRegions(next, list);
}
function joinSelected() {
  const items = regions().sort(
    (a, b) => region(song, a)[0] - region(song, b)[0],
  );
  if (items.length < 2 || items.some((x) => x.track !== items[0].track))
    return toast('Select adjacent clips on one layer.');
  const s = clone(song),
    i = items[0].track,
    t = s.tracks[i],
    first = region(s, items[0]).slice();
  for (const x of items.slice(1)) {
    const c = region(s, x),
      offset = (first[2] + first[1] * clipSpeed(t, first)) % t.period;
    if (
      first[6] !== c[6] ||
      first[7] !== c[7] ||
      Math.abs(first[0] + first[1] - c[0]) > 0.0001 ||
      Math.min(
        Math.abs(offset - c[2]),
        Math.abs(Math.abs(offset - c[2]) - t.period),
      ) > 0.0001 ||
      (first[3] ?? 1) !== (c[3] ?? 1) ||
      first[5] ||
      c[4]
    )
      return toast(
        'Join requires contiguous source audio with matching gain and no inner fades.',
      );
    first[1] += c[1];
    if (c[5]) first.splice(3, 3, first[3] ?? 1, first[4] ?? 0, c[5]);
  }
  removeRegions(s, items);
  commitRegions(s, [{ track: i, clip: t.clips.push(first) - 1 }], true);
}
function operations() {
  menu(
    'Edit regions',
    [
      ['Split at playhead    ⌘T', () => cutAt([head])],
      ['Repeat selection    ⌘D', duplicateSelection],
      ['Copy    ⌘C', copySelected],
      ['Paste at playhead    ⌘V', pasteSelected],
      ['Join continuous regions', joinSelected],
      ['Make independent layer', detach],
      ['Slice at transients', sliceTransients],
      ['Nudge earlier', () => nudge(-1)],
      ['Nudge later', () => nudge(1)],
      [
        'Mute / unmute regions',
        () => {
          const next = clone(song);
          for (const x of regions()) {
            let c = region(next, x);
            c.splice(3, 3, c[3] === 0 ? 1 : 0, c[4] ?? 0, c[5] ?? 0);
          }
          commitRegions(next, regions());
        },
      ],
      ['Delete selected regions', () => removeSelected()],
    ],
    '<p>Option-drag copies. Hold Control to bypass snap. Trim from either edge.</p>',
  );
}
function marquee(e, i, bar) {
  const lane = $('lane' + i),
    bounds = lane.getBoundingClientRect(),
    a = clamp(
      snapBeat(((e.clientX - bounds.left) * 4) / bar, e.ctrlKey),
      0,
      song.bars * 4,
    );
  const shades = [];
  lane.setPointerCapture(e.pointerId);
  let z = a,
    lo = i,
    hi = i;
  function clear() {
    shades.forEach((x) => x.remove());
    shades.length = 0;
  }
  lane.onpointermove = (ev) => {
    clear();
    z = clamp(
      snapBeat(((ev.clientX - bounds.left) * 4) / bar, ev.ctrlKey),
      0,
      song.bars * 4,
    );
    const row = clamp(
      i + Math.floor((ev.clientY - bounds.top) / (bounds.height + 1)),
      0,
      song.tracks.length - 1,
    );
    lo = Math.min(i, row);
    hi = Math.max(i, row);
    for (let k = lo; k <= hi; k++) {
      let el = document.createElement('div');
      el.className = 'marquee';
      el.style.left = (Math.min(a, z) * bar) / 4 + 'px';
      el.style.width = (Math.abs(a - z) * bar) / 4 + 'px';
      $('lane' + k).append(el);
      shades.push(el);
    }
  };
  lane.onpointercancel = () => {
    clear();
    lane.onpointermove = null;
  };
  lane.onpointerup = () => {
    clear();
    lane.onpointermove = null;
    if (Math.abs(a - z) < 0.01) return;
    cutAt(
      [Math.min(a, z), Math.max(a, z)],
      sequence(hi - lo + 1, (k) => ({ track: lo + k, clip: null })),
      true,
    );
  };
}
function dragRegion(e, i, j, bar) {
  if (e.button !== 0 || locked()) return;
  const box = $('clip' + i + '_' + j),
    t = song.tracks[i],
    c = t.clips[j],
    item = { track: i, clip: j };
  if (tool === 'marquee') return marquee(e, i, bar);
  if (tool === 'cut')
    return cutAt(
      [
        snapBeat(
          ((e.clientX - $('lane' + i).getBoundingClientRect().left) * 4) / bar,
          e.ctrlKey,
        ),
      ],
      selected(i, j) ? regions() : [item],
    );
  if (tool === 'eraser') return removeSelected([item]);
  const fade = tool === 'fade',
    left = e.target.classList.contains('leftEdge'),
    right = e.target.tagName === 'B' && !left;
  const items = selected(i, j) && !left && !right && !fade ? regions() : [item];
  const original = items.map((x) => region(song, x)),
    min = Math.min(...original.map((c) => c[0]));
  const wasLeft =
    e.clientX < box.getBoundingClientRect().left + box.clientWidth / 2;
  let delta = 0,
    changed = false;
  box.setPointerCapture(e.pointerId);
  box.onpointermove = (ev) => {
    const raw = ((ev.clientX - e.clientX) * 4) / bar;
    if (!changed && Math.abs(ev.clientX - e.clientX) < 3) return;
    changed = true;
    delta = snapBeat(raw, ev.ctrlKey);
    if (fade) {
      delta = clamp(snapBeat(Math.abs(raw), ev.ctrlKey), 0, c[1] / 2);
      box.style.setProperty(
        wasLeft ? '--in' : '--out',
        (delta / c[1]) * 100 + '%',
      );
    } else if (left || right) {
      delta = left
        ? clamp(delta, -c[0], c[1] - 0.01)
        : Math.max(delta, 0.01 - c[1]);
      box.style.width =
        Math.max(2, ((c[1] + (left ? -delta : delta)) * bar) / 4 - 3) + 'px';
      if (left) box.style.left = ((c[0] + delta) * bar) / 4 + 'px';
    } else {
      delta = Math.max(-min, delta);
      for (const x of items)
        $('clip' + x.track + '_' + x.clip).style.transform =
          'translateX(' + (delta * bar) / 4 + 'px)';
    }
    $('hoverInfo').textContent =
      (e.altKey ? 'Copy  ' : '') +
      (delta > 0 ? '+' : '') +
      delta.toFixed(2) +
      ' beats';
  };
  box.onpointercancel = () => board();
  box.onpointerup = () => {
    box.onpointermove = null;
    if (!changed) return pick(i, j, e);
    let next = clone(song),
      list = items;
    if (fade) {
      const q = region(next, item);
      q.splice(
        3,
        3,
        c[3] ?? 1,
        wasLeft ? delta : (c[4] ?? 0),
        wasLeft ? (c[5] ?? 0) : delta,
      );
    } else if (left || right)
      next.tracks[i].clips[j] = trimRegion(
        c,
        c[0] + (left ? delta : 0),
        c[0] + c[1] + (right ? delta : 0),
        t,
      );
    else list = shiftRegions(next, items, delta, e.altKey);
    fit(next);
    commitRegions(next, list, list.length === 1);
  };
}
function toolKey(e) {
  if (e.metaKey || e.ctrlKey) {
    const action = {
      t: () => cutAt([head]),
      d: duplicateSelection,
      c: copySelected,
      v: pasteSelected,
      x: () => {
        copySelected();
        removeSelected();
      },
      a: () =>
        setTargets(
          song.tracks.map((_, track) => ({ track, clip: null })),
          { track: 0, clip: null },
        ),
    }[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      action();
      return true;
    }
    return false;
  }
  const k = { v: 'pointer', r: 'marquee', t: 'cut', f: 'fade', e: 'eraser' }[
    e.key.toLowerCase()
  ];
  if (k) {
    chooseTool(k);
    return true;
  }
  if (focus !== null && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    nudge(e.key === 'ArrowLeft' ? -1 : 1);
    return true;
  }
  if (['Delete', 'Backspace'].includes(e.key) && focus !== null) {
    e.preventDefault();
    removeSelected();
    return true;
  }
  return false;
}

function automation(t) {
  $('tools').innerHTML =
    '<div class="noteTools">Volume · Click to add, drag to move, Option-click to remove' +
    btn('resetPoints', 'Reset') +
    '</div><canvas id="curve" aria-label="Volume automation"></canvas>';
  on('resetPoints', () => edit((s) => (s.tracks[idx].volume = [])));
  const el = $('curve'),
    g = el.getContext('2d'),
    length = song.bars * 4;
  el.width = 1800;
  el.height = 220;
  const points = clone(t.volume || []);
  const x = (a) => 12 + (1776 * a) / length,
    y = (v) => 208 - v * 128;
  function drawCurve() {
    g.clearRect(0, 0, 1800, 220);
    g.strokeStyle = '#ffffff12';
    g.lineWidth = 2;
    for (let a = 0; a <= length; a += 4) {
      g.beginPath();
      g.moveTo(x(a), 8);
      g.lineTo(x(a), 214);
      g.stroke();
    }
    g.strokeStyle = palette[t.color];
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x(0), y(levelAt(points, 0)));
    for (let p of points) g.lineTo(x(p[0]), y(p[1]));
    g.lineTo(x(length), y(levelAt(points, length)));
    g.stroke();
    g.fillStyle = palette[t.color];
    for (const [a, v] of points) {
      g.beginPath();
      g.arc(x(a), y(v), 8, 0, Math.PI * 2);
      g.fill();
    }
  }
  drawCurve();
  el.onpointerdown = (e) => {
    if (locked()) return;
    const loc = (ev) => [
      (ev.offsetX * 1800) / el.clientWidth,
      (ev.offsetY * 220) / el.clientHeight,
    ];
    const [u, v] = loc(e);
    let point = points.find(([a, b]) => Math.hypot(x(a) - u, y(b) - v) < 20);
    if (e.altKey) {
      if (point)
        edit((s) => (s.tracks[idx].volume = points.filter((p) => p !== point)));
      return;
    }
    if (!point) {
      point = [0, 1];
      points.push(point);
    }
    const move = (ev) => {
      const [a, b] = loc(ev);
      point[0] = clamp(
        snapBeat(((a - 12) * length) / 1776, ev.ctrlKey),
        0,
        length,
      );
      point[1] = clamp(Math.round(((208 - b) * 100) / 128) / 100, 0, 1.5);
      points.sort((a, b) => a[0] - b[0]);
      drawCurve();
    };
    el.setPointerCapture(e.pointerId);
    move(e);
    el.onpointermove = move;
    el.onpointerup = () => {
      el.onpointermove = null;
      edit(
        (s) =>
          (s.tracks[idx].volume = points.filter(
            (p) => p === point || p[0] !== point[0],
          )),
      );
    };
    el.onpointercancel = () => detail();
  };
}
function detach() {
  const selectedItems = targets(focus);
  if (!selectedItems.length || selectedItems.some((x) => x.clip === null))
    return toast('Select individual clips first.');
  const ids = [...new Set(selectedItems.map((x) => x.track))];
  const next = applyPlan(
    song,
    { message: '', edits: ids.map((track) => ({ track })) },
    focus,
  );
  if (next.tracks.length === song.tracks.length)
    return toast('These clips already occupy their own layer.');
  commitRegions(
    next,
    next.tracks
      .slice(song.tracks.length)
      .map((_, i) => ({ track: song.tracks.length + i, clip: null })),
  );
}
function nudge(direction) {
  const list = regions();
  if (!list.length) return;
  const next = clone(song),
    delta = Math.max(
      -Math.min(...list.map((x) => region(song, x)[0])),
      direction * (snap || 0.01),
    );
  shiftRegions(next, list, delta, false);
  fit(next);
  commitRegions(next, list);
}
async function editCommand(action) {
  if (view !== 'arrange' || locked()) return;
  const keys = {
    copy: 'c',
    cut: 'x',
    paste: 'v',
    selectAll: 'a',
    split: 't',
    repeat: 'd',
  };
  toolKey({ metaKey: true, key: keys[action], preventDefault() {} });
}

function sliceTransients() {
  const list = regions(),
    next = clone(song);
  let count = 0;
  for (const { track: i, clip: j } of list.sort((a, b) => b.clip - a.clip)) {
    const t = next.tracks[i],
      c = t.clips[j];
    if (!t.asset || t.reverse || !t.analysis?.onsetsSeconds) continue;
    const points = t.analysis.onsetsSeconds
      .map((sec) => c[0] + ((sec * song.bpm) / 60 - c[2]) / t.rate)
      .filter((x) => x > c[0] + 0.04 && x < c[0] + c[1] - 0.04);
    if (points.length)
      count += divide(next, [{ track: i, clip: j }], points).splits;
  }
  if (!count)
    return toast('Select a forward audio clip with detected attacks.');
  commitRegions(next, []);
  toast('Cut at ' + count + ' detected attacks.');
}
