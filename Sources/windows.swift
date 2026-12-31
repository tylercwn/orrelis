// Several windows of Orrelis are separate copies of the app. Here they tell each other which chats they are running,
// and hand over messages, so a chat can be used from any of them while only one ever writes to it.
import Cocoa

extension Controller {
    var windowsFolder: URL { support.appendingPathComponent("windows") }

    /// What the other open windows say about their chats. Notes left by windows that have closed are cleared away.
    func otherWindows() -> [[String: [String: Any]]] {
        let files = (try? FileManager.default.contentsOfDirectory(at: windowsFolder, includingPropertiesForKeys: nil)) ?? []
        return files.compactMap { file in
            guard file.pathExtension == "json", let pid = pid_t(file.deletingPathExtension().lastPathComponent), pid != getpid() else { return nil }
            guard kill(pid, 0) == 0 else { try? FileManager.default.removeItem(at: file); return nil }
            return (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: [String: Any]]
        }
    }

    /// Once a second: which chats are running in another window? The page is only told when that changes.
    func lookAtWindows() {
        guard ready else { return }
        if let now = readJSON("pinned.json") as? [String], let had = pins, now != had { pins = now; call("App.pins(\(js(now)))") }
        if let now = readJSON("top-pins.json") as? [String], let had = topPins, now != had { topPins = now; call("App.topPins(\(js(now)))") }
        if let now = readJSON("phone-pins.json") as? [String: Any], let had = phonePins, js(now.sorted { $0.key < $1.key }.map { [$0.key, $0.value] }) != had { notePhonePins(now); call("App.phonePins(\(js(now)))") }
        var found: [String: [String: Any]] = [:]
        for window in otherWindows() { for (sid, chat) in window where chat["proc"] as? Bool == true { found[sid] = chat } }
        elsewhere = found
        let now = js(found.mapValues { chat in chat.filter { ["profile", "model", "effort", "mode", "ultracode", "compact", "waits"].contains($0.key) } }.sorted { $0.key < $1.key }.map { [$0.key, js($0.value.sorted { $0.key < $1.key }.map { [$0.key, $0.value] })] })
        guard now != toldWindows else { return }
        toldWindows = now
        shareState()
        call("App.windows(\(js(found)))")
    }

    /// The phone page sees the chats of every window. For a chat open in several, the window running it counts.
    func shareState() {
        guard !lastRemote.isEmpty else { return }
        var data = lastRemote, all = data["chats"] as? [String: [String: Any]] ?? [:]
        for window in otherWindows() { for (sid, chat) in window where all[sid] == nil || chat["proc"] as? Bool == true && all[sid]?["proc"] as? Bool != true { all[sid] = chat } }
        data["chats"] = all
        try? Data(js(data).utf8).write(to: support.appendingPathComponent("remote-state.json"), options: .atomic)
    }

    /// Pinned chats are the same in every window and on the phone. Before 1.5 each window had its own list: those are joined once.
    func sharedPins() -> [String] {
        if let list = readJSON("pinned.json") as? [String] { pins = list; return list }
        let files = ((try? FileManager.default.contentsOfDirectory(atPath: support.path)) ?? []).filter { $0 == "state.json" || $0.hasPrefix("state-window") && $0.hasSuffix(".json") }.sorted().reversed()
        var list: [String] = []
        for file in files { for id in (readJSON(file) as? [String: Any])?["pinned"] as? [String] ?? [] where !list.contains(id) { list.append(id) } }
        sharePins(list)
        return list
    }
    func sharePins(_ list: [String]) {
        pins = list
        try? Data(js(list).utf8).write(to: support.appendingPathComponent("pinned.json"), options: .atomic)
    }

    /// Chats pinned to the top of the sidebar: one list for every window, and for the phone when it is set to match.
    func sharedTopPins() -> [String] {
        if let list = readJSON("top-pins.json") as? [String] { topPins = list; return list }
        let files = ((try? FileManager.default.contentsOfDirectory(atPath: support.path)) ?? []).filter { $0 == "state.json" || $0.hasPrefix("state-window") && $0.hasSuffix(".json") }.sorted().reversed()
        var list: [String] = []
        for file in files { for id in (readJSON(file) as? [String: Any])?["topPins"] as? [String] ?? [] where !list.contains(id) { list.append(id) } }
        shareTopPins(list)
        return list
    }
    func shareTopPins(_ list: [String]) {
        topPins = list
        try? Data(js(list).utf8).write(to: support.appendingPathComponent("top-pins.json"), options: .atomic)
    }

    /// Whether the phone shows these same pins, and its own list for when it does not. Shared by every window.
    func notePhonePins(_ now: [String: Any]) { phonePins = js(now.sorted { $0.key < $1.key }.map { [$0.key, $0.value] }) }
    func sharePhonePins(_ now: [String: Any]) {
        notePhonePins(now)
        try? Data(js(now).utf8).write(to: support.appendingPathComponent("phone-pins.json"), options: .atomic)
    }

    /// Brings the window running this chat to the front, for Show other chat. False when it runs in iTerm or another app.
    func wake(_ sid: String) {
        let files = (try? FileManager.default.contentsOfDirectory(at: windowsFolder, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.pathExtension == "json" {
            guard let pid = pid_t(file.deletingPathExtension().lastPathComponent), pid != getpid(), kill(pid, 0) == 0,
                  let notes = (try? Data(contentsOf: file)).flatMap({ try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any], notes[sid] != nil else { continue }
            NSRunningApplication(processIdentifier: pid)?.activate(options: [.activateAllWindows])
            return call("App.woke(true)")
        }
        call("App.woke(false)")
    }

    /// Gives a message, a Stop or a changed setting to the window running the chat, by the same route a phone uses, and reports back how it went.
    func relay(_ m: [String: Any]) {
        guard let n = m["n"] as? String, let sid = m["sid"] as? String, isUUID(sid) else { return }
        let id = String(format: "%016llx", UInt64(Date().timeIntervalSince1970 * 1e9)) + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        var body = m.filter { ["sid", "text", "pics", "before", "stop", "now", "tune", "profile", "model", "effort", "mode", "ultracode", "compact"].contains($0.key) }
        body["id"] = id
        body["at"] = Date().timeIntervalSince1970
        guard drop(body, in: "inbox", as: id) else { return call("App.relayed(\(js(n)),false,'The message could not be passed on.')") }
        let answer = support.appendingPathComponent("outbox/\(id).json")
        var tries = 0
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] timer in
            tries += 1
            let got = (try? Data(contentsOf: answer)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            guard got != nil || tries > 80 else { return }
            timer.invalidate()
            try? FileManager.default.removeItem(at: answer)
            self?.call("App.relayed(\(js(n)),\(js(got?["ok"] as? Bool ?? false)),\(js(got?["why"] as? String ?? "The other window did not answer.")))")
        }
    }

    /// Allow or Deny for a request waiting in another window.
    func decide(_ m: [String: Any]) {
        guard let tab = m["tab"] as? String, let request = m["request"] as? String, let v = m["v"] as? String, v == "allow" || v == "deny" else { return }
        let id = UUID().uuidString.lowercased()
        _ = drop(["tab": tab, "request": request, "v": v, "id": id, "from": "Mac, another window"], in: "decisions", as: id)
    }

    /// Written under another name first, so a reader never sees half a message.
    private func drop(_ body: [String: Any], in folder: String, as id: String) -> Bool {
        let to = support.appendingPathComponent(folder), part = to.appendingPathComponent(id + ".part")
        try? FileManager.default.createDirectory(at: to, withIntermediateDirectories: true)
        guard FileManager.default.createFile(atPath: part.path, contents: Data(js(body).utf8), attributes: [.posixPermissions: 0o600]) else { return false }
        return (try? FileManager.default.moveItem(at: part, to: to.appendingPathComponent(id + ".json"))) != nil
    }
}
