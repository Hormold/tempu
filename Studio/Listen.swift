import Foundation

// The local helper only receives our temporary WAV. Never pass paths supplied by a project.
func listenerPython() -> URL? {
  let snapshot = home.appendingPathComponent(
    ".cache/huggingface/hub/models--mlx-community--MOSS-Music-8B-Thinking-4bit/snapshots/b14123a419b6254b92d9e55b8a5b6f7285e05c70/model.safetensors"
  )
  guard fm.isReadableFile(atPath: snapshot.path) else { return nil }
  return [
    appData.appendingPathComponent("listener/bin/python"),
    legacyLibrary.appendingPathComponent("listener/bin/python"),
    home.appendingPathComponent("Library/Application Support/Resonance/.venv/bin/python"),
  ]
  .first { fm.isExecutableFile(atPath: $0.path) }
}
func listenToMix(_ value: String, musical: Bool) throws -> String {
  guard let python = listenerPython(),
    let script = Bundle.main.path(forResource: "listen", ofType: "py")
  else {
    throw Issue("Local music model unavailable. Check the listening setup.")
  }
  guard value.utf8.count <= 21_000_000, let audio = Data(base64Encoded: value), audio.count > 44,
    audio.starts(with: Data("RIFF".utf8)), audio[8..<16].elementsEqual("WAVEfmt ".utf8),
    audio[20..<28].elementsEqual([1, 0, 2, 0, 128, 62, 0, 0]),
    audio[34..<40].elementsEqual([16, 0, 100, 97, 116, 97])
  else { throw Issue("Expected a 16 kHz listening mix up to four minutes.") }
  let dir = temp.appendingPathComponent(UUID().uuidString)
  try fm.createDirectory(
    at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
  defer { try? fm.removeItem(at: dir) }
  let file = dir.appendingPathComponent("listen.wav")
  try audio.write(to: file)
  let output = try run(python.path, ["-I", script, file.path, musical ? "song" : "mix"], timeout: 360)
  let marker = "TEMPU_REPORT "
  guard let line = output.split(separator: "\n").last(where: { $0.hasPrefix(marker) }) else {
    throw Issue("The listener did not return a critique.")
  }
  return String(line.dropFirst(marker.count).prefix(1600))
}
