import AVFoundation
import Cocoa
import Security

// The key never enters the web view, score, request URL, or agent process.
// Retain the original Keychain service so upgrades never orphan a saved key.
private let keyQuery: Dict = [
  kSecClass as String: kSecClassGenericPassword,
  kSecAttrService as String: reviewBuild ? "ai.tempu.studio.review.lyria" : "ai.ethanplus.relaystudio.lyria",
  kSecAttrAccount as String: "Google AI Studio",
]
func lyriaConfigured() -> Bool {
  if testing { return false }
  return SecItemCopyMatching(keyQuery as CFDictionary, nil) == errSecSuccess
    || environmentKey() != nil
}
private func environmentKey() -> String? {
  if reviewBuild { return nil }
  for name in ["GEMINI_API_KEY", "GOOGLE_API_KEY"] {
    if let key = ProcessInfo.processInfo.environment[name], !key.isEmpty { return key }
  }
  return nil
}
private func apiKey() throws -> String {
  guard !testing else { throw Issue("Cloud calls are disabled in tests.") }
  var q = keyQuery
  var out: CFTypeRef?
  q[kSecReturnData as String] = true
  let status = SecItemCopyMatching(q as CFDictionary, &out)
  if status == errSecSuccess, let data = out as? Data, let key = String(data: data, encoding: .utf8)
  {
    return key
  }
  if status == errSecItemNotFound, let key = environmentKey() { return key }
  throw Issue("Connect Google AI Studio or allow access to the saved key.")
}
func connectLyria() throws -> Bool {
  guard !testing else { return false }
  let alert = NSAlert()
  alert.messageText = "Connect Lyria 4"
  alert.informativeText =
    "Enter a paid Gemini API key from Google AI Studio. It stays in macOS Keychain. Each generation requires your approval."
  let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 340, height: 28))
  field.placeholderString = "Gemini API key"
  alert.accessoryView = field
  alert.addButton(withTitle: "Save key")
  alert.addButton(withTitle: "Cancel")
  alert.window.initialFirstResponder = field
  guard alert.runModal() == .alertFirstButtonReturn else { return false }
  let key = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
  guard key.count >= 16, key.count <= 512,
    key.allSatisfy({ $0.isASCII && !$0.isWhitespace && !$0.isNewline })
  else { throw Issue("Check the key and try again.") }
  var q = keyQuery
  q[kSecValueData as String] = Data(key.utf8)
  let status = SecItemAdd(q as CFDictionary, nil)
  guard status == errSecSuccess else {
    throw Issue(
      status == errSecDuplicateItem
        ? "A saved key already exists. Manage it in Keychain Access."
        : "Keychain could not save the key.")
  }
  return true
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}
enum Lyria {
  static func request(prompt: String, previous: String?, audio: Data?, store: Bool = false) throws
    -> URLRequest
  {
    guard !prompt.isEmpty, prompt.count <= 3000, previous == nil || audio == nil else {
      throw Issue("Use one music prompt and at most one reference.")
    }
    var payload: Dict = [
      "model": "lyria-4", "input": prompt, "store": store,
      "response_format": ["type": "audio", "mime_type": "audio/wav"],
    ]
    if let previous = previous { payload["previous_interaction_id"] = previous }
    if let audio = audio {
      guard audio.count <= 12_000_000, audio.starts(with: Data("RIFF".utf8)) else {
        throw Issue("Select a shorter instrumental WAV.")
      }
      payload["input"] = [
        ["type": "text", "text": prompt],
        ["type": "audio", "mime_type": "audio/wav", "data": audio.base64EncodedString()],
      ]
    }
    var req = URLRequest(
      url: URL(string: "https://generativelanguage.googleapis.com/v1beta/interactions")!,
      cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 300)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue("2026-05-20", forHTTPHeaderField: "Api-Revision")
    req.httpBody = try JSONSerialization.data(withJSONObject: payload)
    return req
  }
  static func decode(_ data: Data, status: Int) throws -> (Data, String?) {
    switch status {
    case 200...299: break
    case 401, 403: throw Issue("Check your Gemini API key and paid tier access.")
    case 429: throw Issue("Google quota reached. Check Google AI Studio before retrying.")
    case 400:
      throw Issue(
        "Google rejected this request. Check the prompt and use only instrumental references without voices."
      )
    default: throw Issue("Google returned HTTP \(status). Check usage before retrying.")
    }
    guard let body = try JSONSerialization.jsonObject(with: data) as? Dict else {
      throw Issue("Unreadable Lyria response.")
    }
    for step in body["steps"] as? [Dict] ?? [] where step["type"] as? String == "model_output" {
      for part in step["content"] as? [Dict] ?? [] where part["type"] as? String == "audio" {
        if let raw = part["data"] as? String, let bytes = Data(base64Encoded: raw),
          bytes.count <= 65_000_000, bytes.starts(with: Data("RIFF".utf8))
        {
          return (bytes, body["id"] as? String)
        }
      }
    }
    throw Issue(
      "No WAV returned. The generation may have been blocked. Check Google AI Studio before trying again."
    )
  }
}
private final class ResponseBox: @unchecked Sendable {
  var data: Data?
  var status: Int?
}
private let cloudQueue = DispatchQueue(label: "Studio.Lyria", qos: .userInitiated)
private let crateIndex = support.appendingPathComponent("Crate.json")
private let usageFile = support.appendingPathComponent("LyriaUsage.json")
func loadCrate() throws -> [Dict] {
  if !fm.fileExists(atPath: crateIndex.path) { return [] }
  guard
    let records = try JSONSerialization.jsonObject(with: Data(contentsOf: crateIndex)) as? [Dict]
  else { throw Issue("Could not read the Crate index.") }
  return records
}
func putCrate(_ record: Dict) throws {
  guard let key = record["asset"] as? String, fm.fileExists(atPath: try asset(key).path) else {
    throw Issue("Crate audio unavailable.")
  }
  var items = try loadCrate()
  if let i = items.firstIndex(where: { $0["asset"] as? String == key }) {
    items[i] = record
  } else {
    items.insert(record, at: 0)
  }
  try JSONSerialization.data(withJSONObject: items).write(to: crateIndex, options: .atomic)
}
func storeRecording(_ data: Data, meta: Dict, id: String? = nil) throws -> Dict {
  let url = temp.appendingPathComponent(UUID().uuidString + ".wav")
  defer { try? fm.removeItem(at: url) }
  try data.write(to: url, options: .withoutOverwriting)
  var item = try importAudio(url)
  item["name"] = String((meta["name"] as? String ?? "Untitled").prefix(80))
  item["info"] = meta
  if meta["engine"] as? String == "lyria", let key = item["asset"] as? String {
    let raw = try asset(key).appendingPathExtension("master")
    try data.write(to: raw, options: .withoutOverwriting)
    item["hasMaster"] = true
  }
  item["interaction"] = id
  try putCrate(item)
  return item
}
func usage() throws -> Dict {
  let day = Int(Date().timeIntervalSince1970 / 86400)
  var info: Dict = ["day": day, "count": 0, "limit": 10]
  if fm.fileExists(atPath: usageFile.path) {
    guard
      let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: usageFile))
        as? [String: Int], let cap = saved["limit"], let count = saved["count"]
    else { throw Issue("Cannot read the daily spending limit.") }
    info["limit"] = cap
    if saved["day"] == day { info["count"] = count }
  }
  return info
}
func changeUsage(cap: Int? = nil) throws {
  var info = try usage()
  if let cap = cap {
    guard (0...100).contains(cap) else {
      throw Issue("Select a daily limit from 0 to 100 requests.")
    }
    info["limit"] = cap
  } else {
    let n = info["count"] as! Int
    guard n < (info["limit"] as! Int) else {
      throw Issue("Daily Lyria request limit reached. Resets at midnight UTC.")
    }
    info["count"] = n + 1
  }
  try JSONSerialization.data(withJSONObject: info).write(to: usageFile, options: .atomic)
}

// Serial admission counts attempts before the network call, including uncertain failures.
func generateLyria(
  _ meta: Dict, reference: String?, previous: String?, reply: @escaping (Any?, String?) -> Void
) {
  cloudQueue.async {
    do {
      let key = try apiKey()
      let audio = reference.flatMap { Data(base64Encoded: $0) }
      guard reference == nil || audio != nil else { throw Issue("Invalid instrumental reference.") }
      var req = try Lyria.request(
        prompt: meta["prompt"] as? String ?? "", previous: previous, audio: audio,
        store: meta["store"] as? Bool == true)
      req.setValue(key, forHTTPHeaderField: "x-goog-api-key")
      let config = URLSessionConfiguration.ephemeral
      config.timeoutIntervalForResource = 315
      config.urlCache = nil
      config.httpShouldSetCookies = false
      let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
      defer { session.invalidateAndCancel() }
      let result = ResponseBox()
      let signal = DispatchSemaphore(value: 0)
      try queue.sync { try changeUsage() }
      let task = session.dataTask(with: req) { data, response, _ in
        result.data = data
        result.status = (response as? HTTPURLResponse)?.statusCode
        signal.signal()
      }
      task.resume()
      guard signal.wait(timeout: .now() + 320) == .success, let data = result.data,
        let status = result.status
      else { throw Issue("Connection interrupted. Check Google usage before retrying.") }
      let (bytes, id) = try Lyria.decode(data, status: status)
      let item = try queue.sync {
        try storeRecording(bytes, meta: meta, id: meta["store"] as? Bool == true ? id : nil)
      }
      DispatchQueue.main.async { reply(item, nil) }
    } catch { DispatchQueue.main.async { reply(nil, error.localizedDescription) } }
  }
}
func checkLyria(_ wav: Data) throws -> Bool {
  let req = try Lyria.request(prompt: "Original instrumental", previous: nil, audio: wav)
  guard let body = try JSONSerialization.jsonObject(with: req.httpBody!) as? Dict,
    body["model"] as? String == "lyria-4",
    (body["input"] as? [Dict])?.last?["data"] as? String == wav.base64EncodedString(),
    req.value(forHTTPHeaderField: "x-goog-api-key") == nil
  else { return false }
  let edit = try Lyria.request(prompt: "Replace bass", previous: "test", audio: nil, store: true)
  guard let edited = try JSONSerialization.jsonObject(with: edit.httpBody!) as? Dict,
    edited["previous_interaction_id"] as? String == "test", edited["store"] as? Bool == true,
    body["store"] as? Bool == false
  else { return false }
  let fake: Dict = [
    "id": "test",
    "steps": [
      ["type": "model_output", "content": [["type": "audio", "data": wav.base64EncodedString()]]]
    ],
  ]
  let pair = try Lyria.decode(JSONSerialization.data(withJSONObject: fake), status: 200)
  guard pair.0 == wav, pair.1 == "test", (try? Lyria.decode(Data(), status: 429)) == nil,
    (try? Lyria.request(prompt: "a", previous: "id", audio: wav)) == nil
  else { return false }
  let verified = try storeRecording(
    pair.0, meta: ["name": "Fixture", "engine": "lyria"], id: pair.1)
  guard let key = verified["asset"] as? String,
    try Data(contentsOf: asset(key).appendingPathExtension("master")) == wav
  else { return false }
  try changeUsage(cap: 1)
  try changeUsage()
  do {
    try changeUsage()
    return false
  } catch {}
  try changeUsage(cap: 10)
  return true
}
