# Relay Studio

**Make music with your own coding agent.** A Mac arrangement editor with a conversation beside it. Ask Codex or Claude Code for a bass line, pull it apart in the piano roll, then take the session into Logic.

![Relay Studio with the seven layers of Violet Hour, regions on a 16-bar timeline and Studio chat](docs/studio.png)

Built by [Ethan](https://x.com/ethanplusai) · [MIT](LICENSE) · macOS · Local audio engine

## Try it in a minute

1. Press **Space** to hear *Violet Hour*, an original 102 BPM session. The drums enter in stages. Listen for the answer in bar nine.
2. Click **Sub glide**. Its name appears above the composer. Type *“Leave holes before the kick, soften the top end and add a pickup into bar nine.”*
3. Press play. Switch between **Hear original** and **Hear edit**. Keep the take or discard it. You can undo a kept take.
4. Choose **Whole song** and ask for a new part. Try *“Write a four-bar electric piano answer in F minor. Put it in bars 5–8, leave bar 8 almost empty.”*

The agent proposes edits to the score. The app checks the layer boundary and renders the notes locally. Changes to another layer or the tempo fail as a unit while a selection is active.

## Point at the part you mean

Click a layer name to select the whole part. Click a clip to select just one passage. **⌘ click** adds or removes individual targets. **Shift-click** extends a range across layers and time. Hover for the layer and bar range. Press Escape or click Clear to return to the whole song.

Try selecting just the kick and bass in bars five through eight. Ask *“Shorten the bass whenever the kick lands, then give the last beat a pickup.”* If the pattern repeats elsewhere, Relay creates a separate take for the selected clips. You can switch back and forth before keeping it.

For a new instrumental study, type *“Recreate [title] by [artist]”*. The agent interprets the reference from its knowledge and builds independent parts in a fresh preview. Estimates of key, rhythm and instrumentation can differ by provider. No recording is fetched. Keep commits the study to your session, Discard brings back the previous song. For a closer comparison, import a recording you can use and inspect its stems.

## Build on a Mac

Use a recent macOS with Xcode command-line tools. Tested on Apple silicon with macOS 26 and Swift 6.2. The core app uses system frameworks, with no package manager, background server or account required for playback.

```sh
git clone https://github.com/ethanplusai/relay-studio.git
cd relay-studio
./build.sh
open "build/Relay Studio.app"
```

You can copy the built app to Applications. This is an ad-hoc signed source build. There is no notarized installer yet.

For chat, install [Codex CLI](https://developers.openai.com/codex/cli/) or [Claude Code](https://code.claude.com/docs/en/quickstart). Click the agent name under the composer to check sign-in or start a login in Terminal. You can also run `codex login` or `claude auth login`. The Codex route requests GPT-6.3 Astra and requires access to that model. Claude uses its CLI default. Your provider’s usage limits and billing apply.

## From a loop to a song

| To do this | In Relay Studio |
| --- | --- |
| Sketch an arrangement | Open the project menu → New session. Start blank or load the demo. Change BPM in the transport and bar count at the bottom. |
| Shape a sound | Click a layer. Choose a synth or an Apple sampler preset. Adjust tone, gain, pan, drive, echo and speed. Synths also expose attack and release. |
| Edit a pattern | Open Notes. Click to write or remove. Drag a note to move it or its right edge to resize. Option-drag copies. Option-click cycles velocity. Quantize, swing and transpose apply to the pattern. Regions on one layer share a pattern. Duplicate the layer for independent variations. |
| Arrange regions | Drag to move, drag either edge to trim, or double-click empty lane space to place a region. Click the ruler to seek. Click a region to set its offset, split, repeat or delete it. |
| Loop a passage | Select a region and turn on the loop button. The whole mix cycles over that selection. |
| Flip a sample | Import an audio file. Click its layer → Sound → Slice. Drag over the waveform, audition A–H and write a two-bar sequence. Adding the cuts mutes the original. |
| Study a recording | In the layer’s ••• menu, try Extract notes for a rough melody sketch, or Separate into four stems when configured. |
| Take it further | Export stereo or isolated 16-bit 44.1 kHz WAV, or a multitrack MIDI file with timing, velocity and tempo. MIDI carries the notes. Use WAV to preserve the sound. |

### Editing at speed

| Tool | Gesture |
| --- | --- |
| Pointer · V | Move a group, Option-drag a copy, trim from either edge. Left/right arrows nudge by the Snap setting. Hold Control while dragging to bypass snapping. |
| Marquee · R | Drag through a passage across one or more lanes. Relay cuts both edges and selects the middle. Ask the agent about it, move it, delete it or loop it. Undo restores the original cuts. |
| Scissors · T | Click at the cut point. ⌘T splits selected layers or clips at the playhead. For imported audio, Edit → Slice at transients uses the first detected attacks in the source. |
| Fade · F | Drag from the left or right half to set the corresponding fade length. Enter exact beat lengths and clip gain in Region. |
| Eraser · E | Click to remove a clip. Delete removes the current region selection. |
| Automation | Click a layer, open Automation, add points and drag to draw a volume curve across the song. Option-click removes a point. |

**⌘C / ⌘X / ⌘V** copy, cut and paste regions on their source lanes. **⌘D** repeats a selection. The Edit menu beside the tools also joins continuous clips, mutes regions and separates a selection into an independent layer. Use **Detach** before changing notes if only one repetition should change.

![Piano roll showing the chord voicing in Glass keys under the arrangement](docs/editor.png)

**Keyboard**  Space plays or pauses. ⌘J toggles chat. ⌘I imports audio. ⌘S saves a portable copy. ⌘O opens one. ⌘E renders a mix. ⌘Z undoes. ⇧⌘Z redoes.

### Audio and instruments

The sound engine includes kick, snare, hat, bass, bell, pad, pluck, saw, sine and noise. Piano, electric keys, organ, strings, guitar, brass and reed use Apple's system sound bank through AVAudioUnitSampler. **Loops** searches installed CAF files under `/Library/Audio/Apple Loops/Apple`. Nothing from that library is bundled.

Use audio you have permission to sample and distribute. Audio imported into the app is converted to stereo PCM. Fitting loops changes pitch with speed. The editor uses 4/4, with up to 64 layers and 512 bars. Source files and mix exports are limited to 15 minutes, and synthesized patterns to two minutes. Full files are decoded in memory. Short loops are a good place to start.

### Optional stem separation

The **Separate into four stems** action runs [HTDemucs](https://github.com/facebookresearch/demucs) locally. It creates drums, bass, other and vocals, then mutes the source. Some bleed is normal. For a Mac already set up with Python, Torch, NumPy, safetensors and the Demucs package, link the environment directory into the app’s support folder.

```sh
support="$HOME/Library/Application Support/Relay Studio"
mkdir -p "$support"
ln -s /absolute/path/to/your/venv "$support/venv"
```

The optional helper expects the [HTDemucs checkpoint](https://huggingface.co/adefossez/HTDemucs) at `~/.cache/huggingface/hub/models--adefossez--HTDemucs/snapshots/<revision>/955717e8.safetensors`. No checkpoint, Python environment or vendor instrument content is included in the repository.

### Your projects and your data

- **Save As** writes a self-contained `.relay` file with score, chat and embedded audio. Save a copy before switching projects. Autosave holds the most recent session, including both versions of a pending preview, in `~/Library/Application Support/Relay Studio`. Imported audio stays there for reuse, including audio from older sessions. Project files can be large.
- Chat sends your request, score, layer names, playhead, recent conversation and local audio measurements to the chosen CLI. Measurements include approximate pitch, transients and energy. The app does not attach audio files. MIDI estimates work best on a single clear voice. The agent cannot directly listen to a mix through this integration.
- Proposals are data. No generated scripts are executed. CLI sign-in is handled by the installed provider tools. Review imported projects before sending their contents to an agent.

## Practice and offline rendering

Start a separate practice session with `"build/Relay Studio.app/Contents/MacOS/Relay Studio" --practice`. It uses its own autosave. Render a portable project without touching your session with `"build/Relay Studio.app/Contents/MacOS/Relay Studio" --render input.relay mix.wav`. The destination must be a new file.

## Development

Run `./Tests/check.sh` on a Mac with Node 22+ and an active desktop. It builds the app, runs the score tests, plays a short passage, verifies offline renders and refreshes the screenshots. Use `--compact` for a smaller test window. The optional `--integration` flag uses both signed-in agents, a local Apple Loop and the configured stem separator. It spends provider usage on synthetic score requests.

See [how the studio works](docs/architecture.md) for the edit protocol, audio path, dependencies and limitations.
