import Foundation

let legacyLibrary = home.appendingPathComponent("Library/Application Support/Relay Studio")
var separatorPython: String {
  let preferred = appData.path + "/venv/bin/python"
  return fm.isExecutableFile(atPath: preferred) ? preferred : legacyLibrary.path + "/venv/bin/python"
}

// Publish a complete snapshot once. Never move a library another build may still be using.
func prepareLibrary(at destination: URL, from source: URL) throws {
  if fm.fileExists(atPath: destination.path) { return }
  let staging = destination.deletingLastPathComponent().appendingPathComponent(".tempu-" + UUID().uuidString)
  try fm.createDirectory(at: staging, withIntermediateDirectories: true,
                         attributes: [.posixPermissions: 0o700])
  defer { if fm.fileExists(atPath: staging.path) { try? fm.removeItem(at: staging) } }
  if fm.fileExists(atPath: source.path) {
    let files = try fm.contentsOfDirectory(at: source, includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey])
    for file in files where ["json", "wav"].contains(file.pathExtension.lowercased()) {
      let info = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
      guard info.isRegularFile == true, info.isSymbolicLink != true else { continue }
      try fm.copyItem(at: file, to: staging.appendingPathComponent(file.lastPathComponent))
    }
  }
  try fm.moveItem(at: staging, to: destination)
}

func checkLibraryUpgrade(in root: URL) throws {
  let source = root.appendingPathComponent("legacy")
  let target = root.appendingPathComponent("current")
  defer {
    try? fm.removeItem(at: source)
    try? fm.removeItem(at: target)
  }
  try fm.createDirectory(at: source, withIntermediateDirectories: true)
  for file in ["Session.json", "Crate.json", "PracticePrevious.json", "asset.wav"] {
    try Data([1]).write(to: source.appendingPathComponent(file))
  }
  try prepareLibrary(at: target, from: source)
  for file in ["Session.json", "Crate.json", "PracticePrevious.json", "asset.wav"] {
    guard try Data(contentsOf: target.appendingPathComponent(file)) == Data([1]) else {
      throw Issue("Missing upgraded library file")
    }
  }
  let session = target.appendingPathComponent("Session.json")
  try Data([2]).write(to: session)
  try prepareLibrary(at: target, from: source)
  guard try Data(contentsOf: session) == Data([2]),
        try Data(contentsOf: source.appendingPathComponent("Session.json")) == Data([1])
  else { throw Issue("Upgrade overwrote a session") }
}
