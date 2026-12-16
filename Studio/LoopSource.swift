import AVFoundation
import Foundation

func loopFile(_ path: String) throws -> URL {
  let url = library.appendingPathComponent(path).resolvingSymlinksInPath()
  guard url.path.hasPrefix(library.path + "/"), url.pathExtension.lowercased() == "caf" else {
    throw Issue("Unknown loop")
  }
  return url
}

// Apple Loops stores paired, NUL-separated fields in the CAF metadata UUID chunk.
// Read only bounded headers for the shortlist, without decoding the whole library.
func loopInfo(_ path: String) -> Dict {
  guard let url = try? loopFile(path), let file = try? FileHandle(forReadingFrom: url) else {
    return [:]
  }
  defer { try? file.close() }
  guard let head = try? file.read(upToCount: 65536), head.starts(with: Data("caff".utf8)) else {
    return [:]
  }
  var i = 8
  while i + 12 <= head.count {
    let size = head[(i + 4)..<(i + 12)].reduce(UInt64(0)) { ($0 << 8) | UInt64($1) }
    let uuid = head[i..<(i + 4)].elementsEqual("uuid".utf8)
    i += 12
    guard size <= head.count - i else { break }
    let end = i + Int(size)
    if uuid && size > 20, let text = String(data: head[(i + 20)..<end], encoding: .utf8) {
      let pairs = text.components(separatedBy: "\0")
      func item(_ key: String) -> String {
        guard let index = pairs.firstIndex(of: key), index + 1 < pairs.count else { return "" }
        return String(pairs[index + 1].prefix(60))
      }
      if let beats = Int(item("beat count")), (1...128).contains(beats),
        let audio = try? AVAudioFile(forReading: url)
      {
        let seconds = Double(audio.length) / audio.processingFormat.sampleRate
        guard seconds > 0, seconds <= 60 else { return [:] }
        return [
          "beats": beats, "root": item("key signature"), "meter": item("time signature"),
          "bpm": (60 * Double(beats) / seconds).rounded(), "character": item("descriptors"),
        ]
      }
    }
    i = end
  }
  return [:]
}

// Keep the recording's pitch when the song and source have different tempos.
// Only a fresh copy of an installed loop is rendered. The source stays untouched.
func arrangedLoop(_ path: String, bpm: Double) throws -> Dict {
  let url = try loopFile(path)
  guard (40...240).contains(bpm), let beats = loopInfo(path)["beats"] as? Int else {
    throw Issue("Loop has no usable beat grid")
  }
  let file = try AVAudioFile(forReading: url)
  let format = file.processingFormat
  let seconds = 60 * Double(beats) / bpm
  let ratio = Double(file.length) / format.sampleRate / seconds
  guard (0.5...2.0).contains(ratio) else { throw Issue("Choose a loop closer to the song tempo.") }
  if abs(ratio - 1) < 0.0005 { return try importAudio(url) }
  let engine = AVAudioEngine()
  let player = AVAudioPlayerNode()
  let stretch = AVAudioUnitTimePitch()
  engine.attach(player)
  engine.attach(stretch)
  engine.connect(player, to: stretch, format: format)
  engine.connect(stretch, to: engine.mainMixerNode, format: format)
  stretch.rate = Float(ratio)
  stretch.overlap = 8
  let target = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!
  try engine.enableManualRenderingMode(.offline, format: target, maximumFrameCount: 2048)
  let key = UUID().uuidString
  let output = try asset(key)
  var success = false
  defer {
    engine.stop()
    if !success { try? fm.removeItem(at: output) }
  }
  var settings = target.settings
  settings[AVLinearPCMIsFloatKey] = false
  settings[AVLinearPCMBitDepthKey] = 24
  settings[AVLinearPCMIsNonInterleaved] = false
  let dest = try AVAudioFile(forWriting: output, settings: settings)
  try engine.start()
  player.scheduleFile(file, at: nil)
  player.play()
  let buf = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: 2048)!
  var skip = Int((stretch.auAudioUnit.latency * 44100).rounded())
  var left = Int((seconds * 44100).rounded())
  while left > 0 {
    let count = min(2048, skip > 0 ? skip : left)
    guard try engine.renderOffline(AVAudioFrameCount(count), to: buf) == .success,
      buf.frameLength > 0
    else {
      throw Issue("Could not fit this loop to the session.")
    }
    if skip > 0 {
      skip -= Int(buf.frameLength)
      continue
    }
    try dest.write(from: buf)
    left -= Int(buf.frameLength)
  }
  success = true
  return ["asset": key, "name": url.deletingPathExtension().lastPathComponent]
}
