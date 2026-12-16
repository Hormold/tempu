import Foundation

// Read only the public model metadata cached by the CLI, never its conversations.
enum ModelCatalog {
  static let primary = "gpt-6.3-astra"
  static func valid(_ id: String) -> Bool {
    id.range(of: #"^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$"#, options: .regularExpression) != nil
      && !id.contains(where: { $0.isWhitespace })
  }
  static let efforts = ["low","medium","high","xhigh","max","ultra","persistent"]
  static func models() -> [Dict] {
    var list: [Dict] = []
    if let data = try? Data(contentsOf: home.appendingPathComponent(".codex/models_cache.json")),
       let json = try? JSONSerialization.jsonObject(with: data) as? Dict {
      for item in json["models"] as? [Dict] ?? [] {
        guard item["visibility"] as? String == "list",
              let slug = item["slug"] as? String, valid(slug) else { continue }
        let levels = (item["supported_reasoning_levels"] as? [Dict] ?? []).compactMap { $0["effort"] as? String }.filter { efforts.contains($0) }
        list.append(["id":slug,"efforts":levels,"standard":item["default_reasoning_level"] as? String ?? ""])
      }
    }
    if !list.contains(where: { $0["id"] as? String == primary }) {
      list.insert(["id":primary,"efforts":["low","medium","high"]], at:0)
    }
    return list
  }
}

struct AgentChoice {
  let provider: String
  let model: String
  let effort: String
  init(_ d: Dict) throws {
    provider = d["provider"] as? String ?? ""
    model = d["model"] as? String ?? (provider == "codex" ? ModelCatalog.primary : provider == "local" ? LocalAI.model : "default")
    effort = d["effort"] as? String ?? ""
    guard ["codex","claude","local"].contains(provider), ModelCatalog.valid(model),
      provider != "local" || model == LocalAI.model else { throw Issue("Choose a valid agent model.") }
    if effort.isEmpty { return }
    let levels: [String]
    if provider == "codex" {
      let selected = model
      levels = ModelCatalog.models().first { $0["id"] as? String == selected }?["efforts"] as? [String] ?? []
    } else {
      levels = provider == "claude" && ["opus","sonnet"].contains(model) ? ["low","medium","high"] : []
    }
    guard levels.contains(effort) else { throw Issue("This model does not offer that effort. Choose Default.") }
  }
  func arguments(research: Bool) -> [String] {
    if provider == "codex" {
      var args = ["exec","--json","--ignore-user-config","--ignore-rules","--ephemeral","--skip-git-repo-check",
                  "--sandbox","read-only","--disable","shell_tool","--disable","multi_agent","-c",
                  research ? "web_search=\"live\"" : "web_search=\"disabled\"","-m",model]
      if !effort.isEmpty { args += ["-c","model_reasoning_effort=\"\(effort)\""] }
      return args + ["-"]
    }
    var args = ["-p","--tools",research ? "WebSearch" : "","--strict-mcp-config","--mcp-config","{\"mcpServers\":{}}",
                "--no-session-persistence","--disable-slash-commands","--output-format",research ? "stream-json" : "json"]
    if model != "default" { args += ["--model",model] }
    if !effort.isEmpty { args += ["--effort",effort] }
    if research { args += ["--allowedTools","WebSearch","--verbose"] }
    return args
  }
}

// Normalize counters once. Codex includes cache reads in input. Claude reports
// reads and writes separately from its uncached input. Reasoning is part of output.
func agentCounters(_ provider: String, _ event: Dict) -> Dict {
  var result: Dict = [:]
  let local = provider == "local", claude = provider == "claude"
  let u = local ? event : (event["usage"] as? Dict ?? [:])
  if let input = u[local ? "prompt_eval_count" : "input_tokens"] as? Int,
     let output = u[local ? "eval_count" : "output_tokens"] as? Int {
    let read = u[claude ? "cache_read_input_tokens" : "cached_input_tokens"] as? Int ?? 0
    let written = u["cache_creation_input_tokens"] as? Int ?? 0
    result["input"] = input + (claude ? read + written : 0)
    result["output"] = output
    result["cached"] = read
    result["written"] = written
    result["reasoning"] = u["reasoning_output_tokens"] as? Int ?? 0
  }
  if claude {
    if let price = event["total_cost_usd"] as? Double { result["usd"] = price }
    if let usage = event["modelUsage"] as? Dict, !usage.isEmpty {
      result["actual"] = usage.keys.filter(ModelCatalog.valid).sorted().joined(separator:", ")
    }
  }
  return result
}

enum AgentHistory {
  private static let lock = NSLock()
  private static var file: URL { support.appendingPathComponent("AgentActivity.json") }
  private static func read() throws -> [Dict] {
    guard fm.fileExists(atPath:file.path) else { return [] }
    guard let data = try JSONSerialization.jsonObject(with:Data(contentsOf:file)) as? [Dict] else {
      throw Issue("Could not read agent activity.")
    }
    return data
  }
  static func records() throws -> [Dict] {
    lock.lock(); defer { lock.unlock() }
    return try read()
  }
  static func clear() throws {
    lock.lock(); defer { lock.unlock() }
    if fm.fileExists(atPath:file.path) { try fm.removeItem(at:file) }
  }
  static func call(_ d: Dict, prompt: String, research: Bool) throws -> String {
    let choice = try AgentChoice(d)
    let start = Date()
    var log: Dict = ["provider":choice.provider,"model":choice.model,"effort":choice.effort,
      "start":start.timeIntervalSince1970 * 1000,
      "session":UUID(uuidString:d["session"] as? String ?? "")?.uuidString ?? UUID().uuidString,
      "title":String((d["project"] as? String ?? "Untitled session").prefix(120)),
      "kind":research ? "Research" : (d["kind"] as? String ?? "Studio chat"), "ok":false]
    var counters: Dict = [:]
    defer {
      if d["recordActivity"] as? Bool != false {
        log["seconds"] = Date().timeIntervalSince(start)
        log.merge(counters) { old,_ in old }
        lock.lock(); defer { lock.unlock() }
        do {
          var rows = try read()
          rows.append(log)
          let data = try JSONSerialization.data(withJSONObject:Array(rows.suffix(5000)))
          try data.write(to:file,options:.atomic)
          try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:file.path)
        } catch { NSLog("TEMPU could not save the activity summary.") }
      }
    }
    let text = try agent(choice,prompt,research:research,counters:&counters)
    log["ok"] = true
    return text
  }
}

// Offline fixtures. Only exercised by --check in a disposable support directory.
func checkAgentActivity() throws {
  guard testing, support != appData else { throw Issue("Expected isolated activity storage.") }
  var counters: Dict = [:]
  let turn = """
  {"type":"item.completed","item":{"type":"agent_message","text":"answer"}}
  {"type":"turn.completed","usage":{"input_tokens":101,"cached_input_tokens":60,"output_tokens":19,"reasoning_output_tokens":9}}
  """
  guard try parseAgent("codex",turn,research:false,counters:&counters) == "answer",
        counters["input"] as? Int == 101, counters["cached"] as? Int == 60,
        counters["output"] as? Int == 19, counters["reasoning"] as? Int == 9,
        (try? parseAgent("codex",turn,research:true,counters:&counters)) == nil
  else { throw Issue("Codex usage or research verification failed.") }
  let result = """
  {"type":"result","result":"music",
  "usage":{"input_tokens":15,"output_tokens":4,"cache_read_input_tokens":10,"cache_creation_input_tokens":20},
  "total_cost_usd":0.01,"modelUsage":{"claude-opus-4":{}}}
  """
  guard try parseAgent("claude",result,research:false,counters:&counters) == "music",
        counters["input"] as? Int == 45, counters["usd"] as? Double == 0.01,
        counters["actual"] as? String == "claude-opus-4",
        agentCounters("local",["prompt_eval_count":8,"eval_count":2])["output"] as? Int == 2,
        (try? AgentChoice(["provider":"codex","model":"--help"])) == nil,
        (try? AgentChoice(["provider":"local","model":"other"])) == nil,
        (try? AgentChoice(["provider":"claude","model":"opus","effort":"bogus"])) == nil,
        try !AgentChoice(["provider":"claude"]).arguments(research:false).contains("--model")
  else { throw Issue("Model routing or token count failed.") }
  let expired = #"{"session_id":"private","result":"Failed to authenticate: this login reached its time limit and cannot be renewed."}"#
  let notice = agentFailure("claude",expired).localizedDescription
  guard notice.contains("needs a fresh sign-in"), !notice.contains("private"),
        !agentFailure("claude","unknown private error").localizedDescription.contains("private")
  else { throw Issue("CLI diagnostics leaked or lost the sign-in action.") }
  let request: Dict = ["provider":"local","session":UUID().uuidString]
  _ = try? AgentHistory.call(request,prompt:"private test",research:true)
  var paused = request
  paused["recordActivity"] = false
  _ = try? AgentHistory.call(paused,prompt:"private test",research:true)
  let rows = try AgentHistory.records()
  guard rows.count == 1, rows.first?["ok"] as? Bool == false,
        !String(describing:rows).contains("private test") else { throw Issue("Activity privacy failed.") }
  try AgentHistory.clear()
}
