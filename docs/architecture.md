# Inside TEMPU

A session is a JSON score. The Mac host owns file access, Apple’s sampler and the two command-line processes. A local WebKit view handles arrangement, chat and Web Audio. No localhost service is required.

## Crate and generation

The library has its own atomic index in `Crate.json`. Recording IDs refer to local PCM assets. New renders are indexed before waveform analysis so interrupted indexing can resume on launch. Highlights use seconds. Placement and the sample planner convert to project beats. Saving a project embeds only assets referenced by its score and references.

The producer can return a batch of constrained recording descriptions and two-bar note motifs. Local synthesis renders eight bars through the offline graph. Google generation runs in the native host through the [Gemini Interactions API](https://ai.google.dev/gemini-api/docs/music-generation). Each cloud batch has a review step. The native serial queue reserves one attempt before each call, refuses redirects and never automatically retries uncertain charges. The Keychain value never crosses into the web view. The review checkbox controls interaction storage. Only a returned ID from a stored interaction is reused for subsequent edits.

The full returned WAV stays alongside the converted asset. The library and its master files can grow over time. No background service is required. Google calls can take several minutes. Keep the app open until the current take finishes.

A `.tempu` file is `{"song": …, "audio": {key: base64 WAV}}`. It may also carry `"files": {key: path}` instead of embedded audio. Paths are absolute or relative to the project file, and TEMPU converts a working copy on open. Saving from TEMPU always embeds. Finder and `open x.tempu` open a project directly; the host queues it until the page has started.

The agent CLIs run with a scrubbed environment. `CLAUDE_CONFIG_DIR` and `CODEX_HOME` pass through from the launch environment or from `defaults write ai.tempu.studio <KEY> <path>`. Standing artist notes are read from `ProducerNotes` (env or UserDefaults, defaulting to `~/Library/Application Support/TEMPU/Producer.md`, capped at 8,000 characters) and prepended to producer context. After a stereo-mix WAV export, an optional executable configured via `ExportHook` runs detached with `<wav> <title> <bpm> mix`, logging failures to `export-hook.log`.

## One edit, end to end

A layer stores one pattern and a list of regions. Beats are quarter notes, measured from zero. Optional `song.sections` holds up to 64 `[name, startBeat, endBeat]` markers drawn on the ruler and included in producer context. A region is `[start, length, sourceOffset]` with optional trailing `gain, fadeIn, fadeOut, semitones, reversed` in that order. Fades use beats. The final pair applies to audio only. The sample planner converts seconds to beats, accounts for playback speed and maps reversed cuts into the reversed buffer. Layer volume automation interpolates between sorted `[songBeat, multiplier]` pairs. A note is `[beat, midiPitch, duration, velocity]`. A four-beat pattern can cover any number of bars.

```json
{
  "message": "A short pickup into the next bar.",
  "edits": [{
    "track": "new",
    "name": "Pickup",
    "voice": "pluck",
    "period": 4,
    "notes": [[3, 68, 0.25, 0.48], [3.5, 72, 0.4, 0.65]],
    "clips": [[16, 16, 0]],
    "echo": 0.25
  }]
}
```

For score generation the app sends a bounded recent chat history with the current score. Codex runs in a temporary working directory with ephemeral, read-only execution, shell and multi-agent tools disabled and web search off. Claude runs in print mode with built-in tools disabled, an empty strict MCP configuration and session persistence off. See [Codex noninteractive mode](https://developers.openai.com/codex/noninteractive/) and [Claude Code headless mode](https://code.claude.com/docs/en/headless).

For named references, a separate CLI call enables live search in Codex or WebSearch in Claude. It receives an extracted topic and a fixed research brief. TEMPU checks for search events and filters for distinct titles with HTTPS links and production notes. Source accuracy still needs human review. The score pass receives those notes, selected preferences and measurements. Search failures are disclosed in chat.

Reference audio stays in the asset library and is embedded on portable save. Sixteen windows provide approximate frequency balance, attack density, dynamic spread and stereo width. Pinning a role adds it to the project context. The agent can address sources by index and propose cuts in source seconds, duration in beats, pitch, direction and gain. TEMPU validates and expands phrases locally before preview.


The parser projects the proposal onto known musical fields, validates timing and ranges and enforces selected track indices and clip boundaries before creating audio buffers. An edit targeting one repetition is routed to a separate layer with only the selected time intervals. Both versions are available during review. Discard restores the previous score. Keep records one undo step. The local autosave records both scores during review. After a restart, TEMPU rebuilds the audio buffers and restores the pending decision.

## Audio path

1. Synth patterns render into deterministic PCM. Apple instruments render through [AVAudioUnitSampler](https://developer.apple.com/documentation/avfaudio/avaudiounitsampler) using [offline rendering](https://developer.apple.com/documentation/avfaudio/performing-offline-audio-processing). Audio files are converted by the system audio file converter.
2. Source buffers feed fade envelopes, tone filters, waveshaping, gain, stereo panning, a feedback delay and a master dynamics compressor. The live and offline paths use the same graph builder. Mixdown ends at the song boundary.
3. The optional separator loads safetensors weights into HTDemucs and overlap-adds windowed predictions. MIDI export writes a format 1 file at 480 ticks per quarter. Audio regions, reverse processing, plug-in state and effects do not transfer as MIDI.
4. Source analysis estimates pulse by correlating onset energy, tests periodicity on short frames from the first 24 seconds and reports an energy contour over the file. Complex chords, tempo drift, silence and percussion can mislead these estimators.

## Implementation choices

[AudioKit](https://github.com/AudioKit/AudioKit) and [Tone.js](https://github.com/Tonejs/Tone.js) offer higher-level synthesis and scheduling. Direct Web Audio kept offline and live routing together, and AVFAudio covers the system bank. [JUCE](https://github.com/juce-framework/JUCE) and [Tracktion Engine](https://github.com/Tracktion/tracktion_engine) are broader frameworks with their own licensing and build requirements. None of those four frameworks is vendored or linked here. Demucs runs as an optional external environment.

The app does not host arbitrary third-party Audio Units, load private Logic channel strips, record microphones, stream commercial catalogs or perform pitch-preserving time stretching. For those workflows export MIDI and audio to a full DAW. The MIT license covers this project's code. External software, weights, loops and recordings retain their respective terms.
