const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function fixture() {
  const engines = [], messages = [];
  class AudioContext {
    constructor() {
      engines.push(this);
      this.state = 'running';
      this.currentTime = 0;
    }
    async close() { this.state = 'closed'; }
  }
  const context = vm.createContext({
    AudioContext, setInterval() {}, setTimeout, clearTimeout,
    dictation: false, paintTransport() {}, toast: msg => messages.push(msg),
    song: { bpm: 120, bars: 32, tracks: [{ gain: 1, rate: 1, clips: [[0, 128, 0]] }] },
    pcm: new Float32Array([1, 1]),
  });
  const run = code => vm.runInContext(code, context);
  for (const file of ['regions', 'audio'])
    run(fs.readFileSync(require.resolve('../Web/' + file + '.js'), 'utf8'));
  run(`
    buffers = [{numberOfChannels: 1, sampleRate: 44100, length: 2, getChannelData: () => pcm}];
    graph = () => ({stop() {}, meters: [{getFloatTimeDomainData: data => data.fill(0)}]});
    head = 16;
  `);
  const poll = (advance = true) => {
    for (let i = 0; i < 6; i++) {
      if (advance) run('output.currentTime += .25');
      run('updateTransport(); checkOutput()');
    }
  };
  return { run, engines, messages, poll };
}

test('pause invalidates late resume and next play creates a fresh stream', async () => {
  const { run, engines } = fixture();
  run("output = new AudioContext(); output.state = 'suspended'; output.resume = () => new Promise(r => globalThis.finish = r)");
  const pending = run('play()');
  run('updateTransport(); halt(); finish()');
  await pending;
  assert.equal(run('active.length'), 0);
  assert.equal(run('head'), 16);
  await run('play()');
  assert.equal(engines[1].state, 'closed');
  assert.equal(run('active.length'), 1);
  assert.equal(engines.length, 3);
});

test('interrupted clock recovers at the playhead without affecting preview context', async () => {
  const { run, poll, engines } = fixture();
  await run('play()');
  run('output.currentTime = 2.04; updateTransport()');
  poll(false);
  assert.equal(run('head'), 20);
  assert.equal(engines[0].state, 'running');
  assert.equal(engines[1].state, 'closed');
  assert.equal(run('playing'), true);
  await run('restartAudio()');
  assert.equal(run('head'), 20);
  assert.equal(engines[2].state, 'closed');
});

test('clock moving with silent output retries once then stops with feedback', async () => {
  const { run, poll, engines, messages } = fixture();
  await run('play()');
  poll();
  assert.equal(engines.length, 3);
  poll();
  assert.equal(engines.length, 3);
  assert.equal(run('playing'), false);
  assert.match(messages.at(-1), /No audio signal/);
});

test('muted clips, automation, gaps, silent PCM and healthy output never reset playback', async () => {
  const { run, poll, engines } = fixture();
  await run('play()');
  for (const change of [
    'song.tracks[0].mute = true',
    'song.tracks[0].mute = false; song.tracks[0].volume = [[0,0]]',
    'song.tracks[0].volume = []; pcm.fill(0)',
    'pcm.fill(1); song.tracks[0].clips = []',
    'song.tracks[0].clips = [[0,128,0]]; active[0].meters.push({getFloatTimeDomainData: d => d.fill(.25)})',
  ]) {
    run(change);
    poll();
  }
  assert.equal(engines.length, 2);
});

test('rejected resume retries with a working output at the same beat', async () => {
  const { run, engines } = fixture();
  run("output = new AudioContext(); output.state = 'suspended'; output.resume = () => Promise.reject(new Error('Interrupted'))");
  await run('play()');
  assert.equal(engines[1].state, 'closed');
  assert.equal(run('active.length'), 1);
  assert.equal(run('head'), 16);
  assert.equal(run('output.state'), 'running');
});
