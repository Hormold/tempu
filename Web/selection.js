let anchor = null;
const same = (a, b) => a.track === b.track && a.clip === b.clip;
function selected(i, j = null) {
  return targets(focus).some(
    (x) => x.track === i && (x.clip === null || x.clip === j),
  );
}
function labelFor({ track: i, clip: j }) {
  const t = song.tracks[i];
  if (!t) return 'Layer unavailable';
  if (j === null) return t.name;
  const c = t.clips[j];
  if (!c) return t.name;
  const a = Math.floor(c[0] / 4) + 1,
    b = Math.ceil((c[0] + c[1]) / 4);
  return t.name + ' · ' + (a === b ? 'bar ' + a : 'bars ' + a + '–' + b);
}
function setTargets(items, primary, open = true) {
  if (pending || waiting || busy) return;
  focus = items.length ? items : null;
  if (primary) {
    idx = primary.track;
    ci = primary.clip ?? 0;
    if (open)
      panel =
        items.length > 1 ? '' : primary.clip === null ? 'Sound' : 'Region';
  }
  if (!focus) {
    anchor = null;
    panel = '';
  }
  if (cycle && playing) play();
  paint();
}
function pick(i, j, event = {}) {
  if (pending || waiting || busy) return;
  const item = { track: i, clip: j };
  const additive = event.metaKey || event.ctrlKey;
  let items = additive ? targets(focus).slice() : [];
  if (event.shiftKey && anchor && (anchor.clip === null) === (j === null)) {
    const from = Math.min(anchor.track, i),
      to = Math.max(anchor.track, i);
    const prev = song.tracks[anchor.track]?.clips[anchor.clip],
      curr = song.tracks[i].clips[j];
    if (j === null) {
      items = sequence(to - from + 1, (k) => ({ track: from + k, clip: null }));
    } else if (prev && curr) {
      const left = Math.min(prev[0], curr[0]),
        right = Math.max(prev[0] + prev[1], curr[0] + curr[1]);
      items = [];
      for (let k = from; k <= to; k++)
        song.tracks[k].clips.forEach(([a, n], l) => {
          if (a < right && a + n > left) items.push({ track: k, clip: l });
        });
    }
  } else {
    anchor = item;
    if (items.some((x) => same(x, item)))
      items = items.filter((x) => !same(x, item));
    else {
      items = items.filter(
        (x) => x.track !== i || (j !== null && x.clip !== null),
      );
      items.push(item);
    }
  }
  setTargets(items, items.some((x) => same(x, item)) ? item : items.at(-1));
}
function clearSelection() {
  setTargets([], null);
}
function wireTarget(node, i, j) {
  const item = { track: i, clip: j },
    name = labelFor(item);
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.setAttribute('aria-pressed', String(selected(i, j)));
  node.setAttribute('aria-label', name + ' · select for chat');
  node.title = name + ' · ⌘ click to toggle · Shift click for a range';
  node.onkeydown = (e) => {
    if (e.target !== node) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.stopPropagation();
      e.preventDefault();
      const id = node.id;
      pick(i, j, e);
      $(id)?.focus({ preventScroll: true });
    }
  };
  node.onmouseenter = () => {
    $('hoverInfo').textContent = name + '   ·   ⌘ add   ·   ⇧ range';
    $('summary').hidden = true;
  };
  node.onmouseleave = clearHover;
}
function clearHover() {
  $('hoverInfo').textContent = '';
  $('summary').hidden = false;
}
function renderScope() {
  const list = targets(focus);
  $('scope').innerHTML =
    icon('target', 14) +
    esc(
      list.length
        ? list.length === 1
          ? '1 selected'
          : list.length + ' selected'
        : 'Whole song',
    ) +
    icon('down', 12);
  $('clearFocus').hidden = !list.length;
  $('picks').innerHTML = list
    .map(
      (x, k) =>
        `<button id="pick${k}" style="--c:${palette[song.tracks[x.track]?.color ?? 0]}" title="Remove ${esc(labelFor(x))}"><span>${esc(labelFor(x))}</span>${icon('close', 12)}</button>`,
    )
    .join('');
  list.forEach((x, k) =>
    on('pick' + k, () => {
      let left = list.filter((_, n) => n !== k);
      setTargets(left, left.at(-1), false);
    }),
  );
  $('prompt').placeholder = list.length
    ? 'Describe a change to the selection…'
    : 'Describe a song, sound or edit…';
  $('contextHint').textContent = list.length
    ? list.length + ' selected · ⌘ click to add'
    : '⌘ click to select multiple layers or clips';
}
function contextMenu() {
  const items = targets(focus);
  menu(
    'Focus the agent',
    [
      ['Whole song', clearSelection],
      ...song.tracks.map((t, i) => [
        (selected(i) ? '✓  ' : '') + t.name,
        () => pick(i, null, { metaKey: true }),
      ]),
    ],
    '<p>Click a layer or clip to focus. Hold ⌘ to pick several or ⇧ to select a range. Escape clears the selection.</p>',
  );
}
