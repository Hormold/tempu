// Each cut points into the original PCM. Writing a sequence creates an independent layer.
function chops() {
  const sourceIndex = idx,
    source = track(),
    b = buffers[idx],
    beat = 60 / song.bpm,
    period = b.duration / beat;
  let start = 0,
    span = Math.min(period, 8 * source.rate),
    chosen = 0,
    pattern = [0, 1, 2, 1, 0, 3, 4, 5],
    preview;
  modal(
    'Slice ' + source.name,
    `<p>Drag across the waveform to choose eight cuts. Play a pad, then click a beat to write it. Click the same letter to clear it.</p>
<canvas id="cuts" width="740" height="164"></canvas><div class="caption" id="marks"></div><div id="pads" class="pads"></div><p>Two bars · one cut per beat</p><div id="steps" class="pads"></div>
<div class="row">${btn('hear', 'Play pattern', 'outline')}${btn('write', 'Add as layer', 'light')}</div>`,
  );
  const canvas = $('cuts'),
    g = canvas.getContext('2d'),
    samples = b.getChannelData(0);
  function stop() {
    if (preview) {
      preview.forEach((n) => n.stop());
      preview = null;
    }
  }
  $('modal').onclose = stop;
  function auditionPad(i, at) {
    if (i === null) return;
    const src = ctx.createBufferSource(),
      gain = ctx.createGain(),
      length = Math.min(beat, (span * beat) / 8 / source.rate);
    src.buffer = b;
    src.playbackRate.value = source.rate;
    src.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.5, at);
    gain.gain.linearRampToValueAtTime(0.5, at + length * 0.93);
    gain.gain.linearRampToValueAtTime(0, at + length);
    src.start(at, (start + (span * i) / 8) * beat);
    src.stop(at + length);
    preview.push(src);
  }
  function refresh() {
    g.clearRect(0, 0, 740, 164);
    g.fillStyle = '#555b69';
    for (let i = 0; i < 740; i++) {
      let peak = 0;
      for (let j = 0; j < 100; j++)
        peak = Math.max(
          peak,
          Math.abs(samples[Math.floor(((i + j / 100) * samples.length) / 740)]),
        );
      g.fillRect(i, 82 - peak * 78, 1, 1 + peak * 156);
    }
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i === chosen ? '#af98ff99' : '#af98ff33';
      g.fillRect(
        ((start + (span * i) / 8) * 740) / period,
        0,
        (span * 740) / period / 8 - 1,
        164,
      );
    }
    $('marks').textContent =
      (start * beat).toFixed(2) +
      ' s – ' +
      ((start + span) * beat).toFixed(2) +
      ' s';
    $('pads').innerHTML = sequence(8, (i) =>
      btn('cut' + i, 'ABCDEFGH'[i], chosen === i ? 'active' : 'outline'),
    ).join('');
    $('steps').innerHTML = pattern
      .map((n, i) =>
        btn(
          'step' + i,
          n === null ? '–' : 'ABCDEFGH'[n],
          n === null ? 'outline' : 'active',
        ),
      )
      .join('');
    for (let i = 0; i < 8; i++) {
      on('cut' + i, () => {
        ctx.resume();
        stop();
        preview = [];
        chosen = i;
        auditionPad(i, ctx.currentTime + 0.015);
        refresh();
      });
      on('step' + i, () => {
        pattern[i] = pattern[i] === chosen ? null : chosen;
        refresh();
      });
    }
  }
  canvas.onpointerdown = (e) => {
    let anchor = clamp(e.offsetX / canvas.clientWidth, 0, 1) * period;
    canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = (ev) => {
      let pos = clamp(ev.offsetX / canvas.clientWidth, 0, 1) * period;
      if (Math.abs(anchor - pos) < 0.25) return;
      start = Math.min(anchor, pos);
      span = Math.abs(anchor - pos);
      refresh();
    };
    canvas.onpointerup = () => (canvas.onpointermove = null);
  };
  on('hear', () => {
    ctx.resume();
    stop();
    preview = [];
    const now = ctx.currentTime + 0.025;
    pattern.forEach((i, j) => auditionPad(i, now + j * beat));
  });
  on('write', () => {
    if (locked() || !pattern.some((n) => n !== null)) return;
    let at = Math.floor(head / 4) * 4,
      cuts = clone(source);
    cuts.name += ' · Cuts';
    cuts.color = (cuts.color + 1) % 8;
    cuts.mute = false;
    cuts.solo = false;
    cuts.clips = pattern.flatMap((n, i) =>
      n === null
        ? []
        : [
            [
              at + i,
              Math.min(1, span / 8 / source.rate),
              start + (n * span) / 8,
            ],
          ],
    );
    $('modal').close();
    idx = song.tracks.length;
    ci = 0;
    panel = 'Region';
    edit((s) => {
      s.tracks[sourceIndex].mute = true;
      s.tracks[sourceIndex].solo = false;
      s.tracks.push(cuts);
      fit(s);
    });
  });
  refresh();
}
