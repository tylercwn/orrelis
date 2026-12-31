// The Wi-Fi bar, the Tailscale light and the things a shortcut can open.
import Cocoa
import CoreWLAN
import Network

/// Watches the connection and reports it to the screen: Wi-Fi off, no internet, or how fast it is, plus what Tailscale is doing.
/// Speed is measured by downloading up to 4 MB from Cloudflare's public speed test; nothing about you or your chats is sent.
final class Connection: NSObject, URLSessionDataDelegate {
    var report: ([String: Any]) -> Void = { _ in }
    var visible: () -> Bool = { true }
    private let monitor = NWPathMonitor()
    private var path: NWPath?
    private var reachable: Bool?
    private var mbps: Double?, measured: Date?
    private var tailscale = "off"
    private var test: URLSessionDataTask?, started = Date(), first: Date?, bytes = 0
    private lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: .main)
    private lazy var quick: URLSession = {
        let setup = URLSessionConfiguration.ephemeral
        setup.timeoutIntervalForRequest = 4
        return URLSession(configuration: setup)
    }()

    func start() {
        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                guard let self else { return }
                let names = path.availableInterfaces.map(\.name)
                let changed = self.path.map { $0.status != path.status || $0.availableInterfaces.map(\.name) != names } ?? true
                self.path = path
                if changed { self.mbps = nil; self.measured = nil; self.check(speed: true) }
            }
        }
        monitor.start(queue: .global(qos: .utility))
        // a tiny "is the internet there" check every 10 seconds, a speed test every 5 minutes, only while the window can be seen
        Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            guard let self, self.visible() else { return }
            self.check(speed: self.measured.map { -$0.timeIntervalSinceNow > 300 } ?? true)
        }
    }

    func check(speed: Bool) {
        lookAtTailscale()
        guard let path else { return }
        guard path.status == .satisfied else { reachable = false; return send() }
        quick.dataTask(with: URL(string: "https://captive.apple.com/hotspot-detect.html")!) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                // a hotel-style sign-in page answers too, but not with this word
                self.reachable = data.map { String(decoding: $0, as: UTF8.self).contains("Success") } ?? false
                if self.reachable != true { self.mbps = nil; self.measured = nil }
                self.send()
                if self.reachable == true && speed { self.measure() }
            }
        }.resume()
    }

    // ponytail: one download stream, so a very fast line reads low; add parallel streams if the top of the bar matters
    private func measure() {
        guard test == nil else { return }
        // a phone hotspot or Low Data Mode gets a much smaller test
        let size = path?.isExpensive == true || path?.isConstrained == true ? 500_000 : 4_000_000
        let task = session.dataTask(with: URL(string: "https://speed.cloudflare.com/__down?bytes=\(size)")!)
        test = task
        started = Date()
        first = nil
        bytes = 0
        task.resume()
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in if self?.test === task { task.cancel() } }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if first == nil { first = Date() } else { bytes += data.count }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard task === test else { return }
        test = nil
        if (task.response as? HTTPURLResponse)?.statusCode == 200 {
            let time = first.map { Date().timeIntervalSince($0) } ?? 0
            // on a very fast line nearly everything arrives at once, so time the whole round trip instead
            let rate = time > 0.05 && bytes > 0 ? Double(bytes) * 8 / time : Double(task.countOfBytesReceived) * 8 / Date().timeIntervalSince(started)
            mbps = rate / 1e6
            measured = Date()
        }
        send()
    }

    private func lookAtTailscale() {
        let ids = ["io.tailscale.ipn.macos", "io.tailscale.ipn.macsys"]
        if ids.allSatisfy({ NSRunningApplication.runningApplications(withBundleIdentifier: $0).isEmpty }) { tailscale = "off"; return }
        DispatchQueue.global(qos: .utility).async {
            let result = run("/Applications/Tailscale.app/Contents/MacOS/Tailscale", ["status", "--json"], extra: ["TAILSCALE_BE_CLI": "1"], limit: 5)
            // only the two facts the light needs are read; the list of your devices is ignored
            let info = (try? JSONSerialization.jsonObject(with: result.out)) as? [String: Any]
            let state = info?["BackendState"] as? String
            let online = (info?["Self"] as? [String: Any])?["Online"] as? Bool == true
            DispatchQueue.main.async {
                self.tailscale = state == "Stopped" ? "off" : state == "Running" && online ? "on" : "stuck"
                self.send()
            }
        }
    }

    private func send() {
        guard let path else { return }
        let wifiOn = CWWiFiClient.shared().interface()?.powerOn() ?? false
        let online = path.status == .satisfied && reachable != false
        var state: [String: Any] = ["net": online ? "up" : wifiOn ? "down" : "off", "tailscale": tailscale == "on" && !online ? "stuck" : tailscale]
        if online, let mbps { state["mbps"] = (mbps * 10).rounded() / 10 }
        if let measured { state["age"] = Int(-measured.timeIntervalSinceNow) }
        report(state)
    }
}

// MARK: - what a shortcut can do

extension Controller {
    func complain(_ text: String) { call("App.said(\(js(text)))") }

    /// Opens one of your own shortcuts. Each kind only does its one thing.
    func openShortcut(_ m: [String: Any]) {
        let target = clean(m["target"] as? String ?? "", 2000), via = m["via"] as? String ?? ""
        if let copy = m["copy"] as? String, !copy.isEmpty {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(copy, forType: .string)
        }
        switch m["type"] as? String {
        case "web":
            guard let url = URL(string: target), ["http", "https", "mailto", "obsidian", "vnc", "smb"].contains(url.scheme?.lowercased() ?? "") else { return complain("That address could not be opened.") }
            if isWeb(url), via.range(of: #"^(Default|Profile \d{1,4})$"#, options: .regularExpression) != nil {
                // the Chrome profile is what decides which account you are signed in to
                if run("/usr/bin/open", ["-na", "Google Chrome", "--args", "--profile-directory=" + via, url.absoluteString]).status != 0 { complain("Chrome did not open.") }
            } else if isWeb(url) { openOutside(url, with: via == "safari" ? "com.apple.Safari" : chosenBrowser) } else { NSWorkspace.shared.open(url) }
        case "path":
            let path = expanded(target)
            var directory: ObjCBool = false
            guard path.hasPrefix("/"), FileManager.default.fileExists(atPath: path, isDirectory: &directory) else { return complain("That file or folder is not there any more.") }
            let url = URL(fileURLWithPath: path)
            switch via {
            case "reveal": NSWorkspace.shared.activateFileViewerSelecting([url])
            case "iterm": terminal("cd " + quoted(directory.boolValue ? path : url.deletingLastPathComponent().path), enter: true)
            case "code":
                guard let code = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.microsoft.VSCode") else { return complain("VS Code was not found.") }
                NSWorkspace.shared.open([url], withApplicationAt: code, configuration: NSWorkspace.OpenConfiguration())
            default: NSWorkspace.shared.open(url)
            }
        case "app":
            guard target.hasPrefix("/"), target.hasSuffix(".app"), FileManager.default.fileExists(atPath: target) else { return complain("That app is not there any more.") }
            NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: target), configuration: NSWorkspace.OpenConfiguration())
        case "cmd":
            guard !target.isEmpty else { return }
            let folder = expanded(clean(m["folder"] as? String ?? "", 2000))
            if !folder.isEmpty && !isFolder(folder) { return complain("The folder for that command is not there any more.") }
            terminal((folder.isEmpty ? "" : "cd \(quoted(folder)) && ") + target, enter: m["run"] as? Bool == true)
        case "mac":
            DispatchQueue.global(qos: .userInitiated).async {
                let result = run("/usr/bin/shortcuts", ["run", target], limit: 120)
                if result.status != 0 { DispatchQueue.main.async { self.complain("That Mac Shortcut did not finish. " + clean(result.err, 160)) } }
            }
        default: break
        }
    }

    /// A new iTerm window with the command in it: run straight away, or typed and left for you to press Return.
    func terminal(_ command: String, enter: Bool) {
        let script = ["on run argv", "tell application \"iTerm\"", "activate", "set w to (create window with default profile)",
                      "tell current session of w to write text (item 1 of argv)" + (enter ? "" : " newline NO"), "end tell", "end run"]
        DispatchQueue.global(qos: .userInitiated).async {
            let result = run("/usr/bin/osascript", script.flatMap { ["-e", $0] } + [command])
            if result.status != 0 {
                DispatchQueue.main.async { self.complain(result.err.contains("-1743") ? "macOS blocked it. Allow this app to control iTerm in System Settings, Privacy & Security, Automation." : "iTerm did not open. " + clean(result.err, 160)) }
            }
        }
    }

    /// The choices for the "Add a shortcut" window: your apps, Chrome profiles and Mac Shortcuts.
    func sendLists() {
        DispatchQueue.global(qos: .userInitiated).async {
            var apps: [[String: String]] = []
            for root in ["/Applications", home + "/Applications", "/System/Applications", "/System/Applications/Utilities"] {
                for name in (try? FileManager.default.contentsOfDirectory(atPath: root)) ?? [] where name.hasSuffix(".app") {
                    apps.append(["name": String(name.dropLast(4)), "path": root + "/" + name])
                }
            }
            apps.sort { $0["name"]!.localizedCaseInsensitiveCompare($1["name"]!) == .orderedAscending }
            // only each profile's name and account address are read, so you can tell your accounts apart
            var profiles: [[String: String]] = []
            if let data = try? Data(contentsOf: URL(fileURLWithPath: home + "/Library/Application Support/Google/Chrome/Local State")),
               let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let cache = (state["profile"] as? [String: Any])?["info_cache"] as? [String: Any] {
                for (id, value) in cache {
                    let info = value as? [String: Any]
                    profiles.append(["id": id, "name": info?["name"] as? String ?? id, "email": info?["user_name"] as? String ?? ""])
                }
                profiles.sort { $0["name"]!.localizedCaseInsensitiveCompare($1["name"]!) == .orderedAscending }
            }
            let mine = String(decoding: run("/usr/bin/shortcuts", ["list"], limit: 10).out, as: UTF8.self).split(separator: "\n").map(String.init).sorted()
            DispatchQueue.main.async { self.call("Shortcuts.lists(\(js(["apps": apps, "profiles": profiles, "mac": mine])))") }
        }
    }

    func chooseTarget(_ field: String) {
        let picker = NSOpenPanel()
        picker.canChooseFiles = field == "target"
        picker.canChooseDirectories = true
        picker.directoryURL = URL(fileURLWithPath: home + "/Documents")
        picker.beginSheetModal(for: window) { answer in
            guard answer == .OK, let path = picker.url?.path else { return }
            self.call("Shortcuts.chose(\(js(path == home || path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path)),\(js(field)))")
        }
    }
}

// MARK: - OpenRouter's public price list

/// US$ per token as OpenRouter writes it ("0.000003") to US$ per 1M tokens; nil if it is missing or odd.
func perMillion(_ value: Any?) -> Double? {
    guard let text = value as? String, let number = Double(text), number >= 0, number < 1 else { return nil }
    return (number * 1e10).rounded() / 1e4
}

extension Controller {
    /// Shows the last downloaded prices and, once a day, fetches the public list again. No key and nothing about you is sent.
    func prices() {
        let file = support.appendingPathComponent("prices.json")
        if let saved = readJSON("prices.json") { call("window.CC_PRICES&&Object.assign(CC_PRICES,\(js(saved)))") }
        let written = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date
        // a list saved before the app noted which models can see pictures is fetched again
        let complete = ((readJSON("prices.json") as? [String: Any])?["models"] as? [String: [String: Any]])?.values.contains { $0["see"] != nil } ?? false
        guard !complete || written.map({ -$0.timeIntervalSinceNow > 86_400 }) ?? true else { return }
        let request = URLRequest(url: URL(string: "https://openrouter.ai/api/v1/models")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data, data.count < 10_000_000,
                  let list = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["data"] as? [[String: Any]] else { return }
            var models: [String: Any] = [:]
            for item in list {
                guard let id = item["id"] as? String, id.count < 200, let price = item["pricing"] as? [String: Any] else { continue }
                guard let input = perMillion(price["prompt"]), let output = perMillion(price["completion"]) else { continue }
                var row: [String: Any] = ["in": input, "out": output, "ctx": item["context_length"] as? Int ?? 0]
                if let takes = (item["architecture"] as? [String: Any])?["input_modalities"] as? [String] { row["see"] = takes.contains("image") }
                if let cached = perMillion(price["input_cache_read"]) { row["cache"] = cached }
                models[id] = row
            }
            guard !models.isEmpty else { return }
            let day = DateFormatter()
            day.locale = Locale(identifier: "en_GB")
            day.dateFormat = "d MMM yyyy"
            let value: [String: Any] = ["date": day.string(from: Date()), "models": models]
            try? Data(js(value).utf8).write(to: file, options: .atomic)
            DispatchQueue.main.async { self?.call("window.CC_PRICES&&Object.assign(CC_PRICES,\(js(value)))") }
        }.resume()
    }
}

extension Controller {
    /// What Atoll shows in its notch: the requests waiting for you, plus the last decisions.
    /// Written to a file Atoll reads; Atoll's answers arrive as small files here, one per decision.
    func publishApprovals(_ m: [String: Any]) {
        var body = m
        body["at"] = ISO8601DateFormatter().string(from: Date())
        // every window writes this file: keep what other open windows are waiting for
        let mine = Int(getpid()), others = ((readJSON("approvals.json") as? [String: Any])?["list"] as? [[String: Any]] ?? []).filter {
            guard let pid = $0["pid"] as? Int, pid != mine else { return false }
            return kill(pid_t(pid), 0) == 0
        }
        body["list"] = others + (m["list"] as? [[String: Any]] ?? []).map { $0.merging(["pid": mine]) { $1 } }
        if let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) {
            try? data.write(to: support.appendingPathComponent("approvals.json"), options: .atomic)
        }
        phone.update(m["list"] as? [[String: Any]] ?? [])
        guard !watchingDecisions else { return }
        watchingDecisions = true
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.takeDecisions() }
    }

    /// The setups, models and per-chat choices the phone page draws its buttons from.
    func publishRemote(_ data: [String: Any]) {
        lastRemote = data
        try? FileManager.default.createDirectory(at: windowsFolder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? Data(js(data["chats"] ?? [String: Any]()).utf8).write(to: windowsFolder.appendingPathComponent("\(getpid()).json"), options: .atomic)
        shareState()
    }

    /// Chats that have gone quiet while working, so the phone can say the Mac may be waiting for a permission answer.
    func publishStalled(_ list: [[String: Any]]) {
        let body: [String: Any] = ["list": list, "at": ISO8601DateFormatter().string(from: Date())]
        if let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) {
            try? data.write(to: support.appendingPathComponent("stalled.json"), options: .atomic)
        }
    }

    /// Applies answers Atoll wrote, then removes those files so each one counts once.
    func takeDecisions() {
        let folder = support.appendingPathComponent("decisions")
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        for file in files where file.pathExtension == "json" {
            // a chat in another window: leave it for that window, but never let an old answer lie around
            let written = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
            if let data = try? Data(contentsOf: file), let tab = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["tab"] as? String,
               chats[tab] == nil, -written.timeIntervalSinceNow < 30 { continue }
            defer { try? FileManager.default.removeItem(at: file) }
            guard -written.timeIntervalSinceNow < 30, let data = try? Data(contentsOf: file),
                  let d = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let tab = d["tab"] as? String, let request = d["request"] as? String, let v = d["v"] as? String,
                  ["allow", "deny", "answer"].contains(v), v != "answer" || d["answers"] is [String: String], let id = d["id"] as? String, !decisionsSeen.contains(id) else { continue }
            decisionsSeen.insert(id)
            call("App.answer(\(js(tab)),\(js(request)),\(js(v)),\(js(d["from"] as? String ?? "Another app")),\(js(d["answers"] as? [String: String] ?? [:])))")
        }
    }

    /// One line per answer: what was asked, what you said, when and from where. Only you can read the file.
    // ponytail: never trimmed; a few hundred bytes a line, so years of use stay small
    func noteApproval(_ m: [String: Any]) {
        let row: [String: Any] = ["at": ISO8601DateFormatter().string(from: Date()), "what": m["verdict"] as? String ?? "", "from": m["from"] as? String ?? "Mac",
                                  "title": m["title"] as? String ?? "", "text": String(redact(m["text"] as? String ?? "").prefix(1000))]
        let file = Darwin.open(support.appendingPathComponent("approval-record.jsonl").path, O_WRONLY | O_CREAT | O_APPEND, 0o600)
        guard file >= 0 else { return }
        let out = FileHandle(fileDescriptor: file, closeOnDealloc: true)
        out.write(Data((js(row) + "\n").utf8))
    }

    func approvalRecord() -> [Any] {
        let text = (try? String(contentsOf: support.appendingPathComponent("approval-record.jsonl"), encoding: .utf8)) ?? ""
        return text.split(separator: "\n").suffix(60).reversed().compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
    }
}

extension Controller {
    /// A phone reaches the app through the small web server in remote/; what you type there arrives here as a file.
    func watchInbox() {
        guard !watchingInbox else { return }
        watchingInbox = true
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.lookAtWindows(); self?.takeInbox() }
    }

    /// Runs each waiting phone message in a chat that is open here, then answers the phone through the outbox folder.
    func takeInbox() {
        guard ready else { return } /* the page is not up yet: leave the files for the next second */
        let folder = support.appendingPathComponent("inbox")
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        let out = support.appendingPathComponent("outbox")
        try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        for file in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) where file.pathExtension == "json" { // oldest first
            guard let data = try? Data(contentsOf: file),
                  let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let id = m["id"] as? String, !id.isEmpty else { try? FileManager.default.removeItem(at: file); continue }
            // a chat another window is running: that window takes it
            if let sid = m["sid"] as? String, elsewhere[sid] != nil, Date().timeIntervalSince1970 - (m["at"] as? Double ?? 0) < 12 { continue }
            guard (try? FileManager.default.removeItem(at: file)) != nil else { continue } // another window was quicker
            let text = (m["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            func answer(_ ok: Bool, _ why: String, _ sid: String = "") {
                let body: [String: Any] = ["ok": ok, "why": why, "sid": sid, "at": ISO8601DateFormatter().string(from: Date())]
                if let outData = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) {
                    try? outData.write(to: out.appendingPathComponent(id + ".json"), options: .atomic)
                }
            }
            // left over from when the app was closed: never act on it later by surprise
            if let at = m["at"] as? Double, Date().timeIntervalSince1970 - at > 18 { // the phone gives up after 20 seconds, so never send later than that
                answer(false, "The Mac app was closed, so this was not sent."); continue }
            let quiet = ["tune", "open", "stop", "now", "pin", "halt", "fork"].contains { m[$0] as? Bool == true }
            let files = (m["files"] as? [String] ?? []).filter { isWord($0) && !$0.contains(".") }
            guard !text.isEmpty || !files.isEmpty || quiet else { answer(false, "Nothing to send."); continue }
            if m["new"] as? Bool == true {
                guard let folder = m["folder"] as? String, folder.hasPrefix("/") else { answer(false, "No folder was given."); continue }
                // the folder is checked before any file is put in it
                web.callAsyncJavaScript("return App.remoteKnows(folder)", arguments: ["folder": folder], in: nil, in: .page) { result in
                    guard (try? result.get()) as? Bool == true else { return answer(false, "That folder is not one of your projects.") }
                    guard let paths = self.bringIn(files, to: folder) else { return answer(false, "The files could not be copied into that folder.") }
                    self.web.callAsyncJavaScript("return App.remoteNew(folder, profile, text, files)",
                                                 arguments: ["folder": folder, "profile": m["profile"] as? String ?? "", "text": text, "files": paths], in: nil, in: .page) { result in
                        let started = (try? result.get()) as? Bool == true
                        answer(started, started ? "Started a new chat." : "The Mac could not start that chat.")
                    }
                }
                continue
            }
            guard let sid = m["sid"] as? String else { answer(false, "No chat was given."); continue }
            let why = ["closed": "The Mac could not find that chat.",
                       "moved": "That chat's folder has moved or been deleted, so it can only be read.",
                       "terminal": "That chat is open in the terminal view on the Mac. Switch it to the chat view there.",
                       "mirror": "That chat is running in iTerm or another app on the Mac, so it can only be read here.",
                       "busy": "Claude is still working in that chat. Try again when it stops.",
                       "elsewhere": "This chat is also open in another window or in iTerm on the Mac. Close it there, then send again.",
                       "failed": "Claude could not start the fork. Try it on the Mac to see why.",
                       "bad": "The Mac does not offer that choice for this chat.",
                       "full": "Pinned to top is full. Unpin one first, or raise the number in Settings on the Mac."]
            if let what = ["open": "remoteOpen", "stop": "remoteStop", "now": "remoteNow"].first(where: { m[$0.key] as? Bool == true })?.value {
                web.callAsyncJavaScript("return App.\(what)(sid, agent)", arguments: ["sid": sid, "agent": m["agent"] as? String ?? ""], in: nil, in: .page) { result in
                    let code = (try? result.get()) as? String ?? "closed"
                    answer(code == "ok", why[code] ?? "")
                }
                continue
            }
            if let on = m["topsync"] as? Bool { // whether the phone shows the same chats pinned to the top
                call("App.topSync(\(js(["sync": on])))")
                answer(true, "")
                continue
            }
            if m["pin"] as? Bool == true {
                web.callAsyncJavaScript("return App.remotePin(sid, on, top)", arguments: ["sid": sid, "on": m["on"] as? Bool == true, "top": m["top"] as? Bool == true], in: nil, in: .page) { result in
                    let code = (try? result.get()) as? String ?? "closed"
                    answer(code == "ok", why[code] ?? "")
                }
                continue
            }
            if let side = m["side"] as? String { // a side question: kept apart from the chat
                guard let which = asideID(side) else { answer(false, "That side question could not be found."); continue }
                web.callAsyncJavaScript("return App.remoteAside(sid, id, text, past, halt)", arguments: ["sid": sid, "id": which, "text": text, "past": savedAside(which) ?? NSNull(), "halt": m["halt"] as? Bool == true], in: nil, in: .page) { result in
                    let code = (try? result.get()) as? String ?? "closed"
                    answer(code == "ok", why[code] ?? "")
                }
                continue
            }
            if m["fork"] as? Bool == true {
                web.callAsyncJavaScript("return App.remoteForkable(sid)", arguments: ["sid": sid], in: nil, in: .page) { result in
                    let ready = (try? result.get()) as? [String: Any], code = ready?["code"] as? String ?? "closed"
                    guard code == "ok" else { return answer(false, why[code] ?? "That did not work.") }
                    guard let paths = self.bringIn(files, to: ready?["folder"] as? String ?? "") else { return answer(false, "The files could not be copied into this chat's folder.") }
                    self.web.callAsyncJavaScript("return await App.remoteFork(sid, name, text, files)", arguments: ["sid": sid, "name": m["name"] as? String ?? "", "text": text, "files": paths], in: nil, in: .page) { result in
                        let made = (try? result.get()) as? [String: Any], code = made?["code"] as? String ?? "failed"
                        answer(code == "ok", code == "ok" ? "Forked." : why[code] ?? "That did not work.", made?["sid"] as? String ?? "")
                    }
                }
                continue
            }
            if m["tune"] as? Bool == true {
                let patch = ["profile", "model", "effort", "mode", "ultracode", "compact"].reduce(into: [String: Any]()) { if let v = m[$1] as? String { $0[$1] = v } }
                web.callAsyncJavaScript("return App.remoteTune(sid, patch)", arguments: ["sid": sid, "patch": patch], in: nil, in: .page) { result in
                    let code = (try? result.get()) as? String ?? "closed"
                    answer(code == "ok", code == "ok" ? "Changed." : why[code] ?? "That did not work.")
                }
                continue
            }
            // first whether this chat can take a message and where it lives, then its files, then the message itself
            web.callAsyncJavaScript("return App.remoteReady(sid, text)", arguments: ["sid": sid, "text": text], in: nil, in: .page) { result in
                let ready = (try? result.get()) as? [String: Any], code = ready?["code"] as? String ?? "closed"
                guard code == "ok" else { return answer(false, why[code] ?? "That did not work.") }
                guard let paths = self.bringIn(files, to: ready?["folder"] as? String ?? "") else { return answer(false, "The files could not be copied into this chat's folder.") }
                self.web.callAsyncJavaScript("return App.remoteSayBySid(sid, text, files, pics, before)", arguments: ["sid": sid, "text": text, "files": paths, "pics": m["pics"] as? [String] ?? [], "before": m["before"] as? [String] ?? []], in: nil, in: .page) { result in
                    let code = (try? result.get()) as? String ?? "closed"
                    answer(code == "ok", code == "ok" ? "Sent." : why[code] ?? "That did not work.")
                }
            }
        }
    }
}

extension Controller {
    /// Moves photos and files that came from the phone into the chat's own folder. Nothing already there is ever replaced.
    func bringIn(_ ids: [String], to chosen: String) -> [String]? {
        if ids.isEmpty { return [] }
        let manager = FileManager.default, folder = expanded(chosen)
        guard isFolder(folder) else { return nil }
        var paths: [String] = []
        for id in ids {
            let from = support.appendingPathComponent("uploads/\(id)")
            guard let name = (try? manager.contentsOfDirectory(atPath: from.path))?.first else { return nil }
            let stem = (name as NSString).deletingPathExtension, ending = (name as NSString).pathExtension
            var to = URL(fileURLWithPath: folder).appendingPathComponent(name), n = 2
            while manager.fileExists(atPath: to.path) {
                to = URL(fileURLWithPath: folder).appendingPathComponent("\(stem) \(n)" + (ending.isEmpty ? "" : "." + ending))
                n += 1
            }
            do { try manager.moveItem(at: from.appendingPathComponent(name), to: to) } catch { return nil }
            try? manager.removeItem(at: from)
            paths.append(to.path)
        }
        return paths
    }

    /// Keeps an installed phone page in step with the app; its server restarts itself when its file changes.
    func updatePhonePage(create: Bool = false) {
        let to = support.appendingPathComponent("remote"), from = resources.appendingPathComponent("remote")
        if create { try? FileManager.default.createDirectory(at: to, withIntermediateDirectories: true) }
        guard create || FileManager.default.fileExists(atPath: to.appendingPathComponent("remote.py").path) else { return }
        for name in ["scan.py", "index.html", "link.py", "lock.py", "remote.py"] { // the server last, so it starts again with the rest in place
            guard let new = try? Data(contentsOf: from.appendingPathComponent(name)), new != (try? Data(contentsOf: to.appendingPathComponent(name))) else { continue }
            try? new.write(to: to.appendingPathComponent(name), options: .atomic)
        }
    }

    /// Copying a new version over the app does nothing until it is reopened, so say so.
    func noticeNewVersion() {
        guard !toldOfUpdate, let file = Bundle.main.executablePath, let changed = (try? FileManager.default.attributesOfItem(atPath: file))?[.modificationDate] as? Date,
              let mine = builtAt, changed != mine else { return }
        toldOfUpdate = true
        call("App.newVersion()")
    }
    func relaunch() {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/bin/sh")
        task.arguments = ["-c", "n=0; while kill -0 \"$1\" 2>/dev/null && [ $n -lt 600 ]; do sleep 0.3; n=$((n+1)); done; kill -0 \"$1\" 2>/dev/null || open \"$2\"", "sh", String(ProcessInfo.processInfo.processIdentifier), Bundle.main.bundlePath]
        try? task.run()
        NSApp.terminate(nil)
    }

    /// Another full window of the app: the same chats on disk, its own layout and its own running chats.
    func newWindow() {
        let next = (Int(windowNumber) ?? 1) + 1
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        task.arguments = ["-n", Bundle.main.bundlePath, "--args", "--window", String(next)]
        try? task.run()
    }
}

// MARK: - helper agents, and replies shown live in a second window

extension Controller {
    /// What a chat's helper agents have done, read from Claude Code's own record of them.
    func readHelpers(_ op: String, _ tab: String, _ m: [String: Any]) {
        let sid = m["sid"] as? String ?? "", key = m["key"] as? String ?? "", from = m["from"] as? Int ?? 0
        guard isUUID(sid), !key.hasPrefix("-") else { return }
        let args = op == "agents" ? ["agents", "--sid", sid] : ["agent", "--sid", sid, "--key", key, "--from", String(max(0, from))]
        DispatchQueue.global(qos: .userInitiated).async {
            let parsed = (try? JSONSerialization.jsonObject(with: scanner(args).out)) ?? ["agents": [], "missing": true] as [String: Any]
            DispatchQueue.main.async { self.call(op == "agents" ? "Agents.listed(\(js(tab)),\(js(parsed)))" : "Agents.shown(\(js(key)),\(js(parsed)))") }
        }
    }

    // side questions asked on the phone: one small private file each, with passwords and keys blanked out
    private var asideFolder: URL { support.appendingPathComponent("side") }
    private func asideID(_ id: String) -> String? { id.range(of: "^[0-9a-f]{16}$", options: .regularExpression) == nil ? nil : id }

    func savedAside(_ id: String) -> [String: Any]? {
        guard let name = (try? FileManager.default.contentsOfDirectory(atPath: asideFolder.path))?.first(where: { $0.hasSuffix(".\(id).json") }),
              var saved = readJSON("side/" + name) as? [String: Any], saved["turns"] is [Any] else { return nil }
        saved["fresh"] = Date().timeIntervalSince1970 - (saved["saved"] as? Double ?? 0) < 30
        return saved
    }

    func keepAside(_ m: [String: Any]) {
        guard let id = asideID(m["id"] as? String ?? ""), let sid = m["sid"] as? String, isUUID(sid) else { return }
        let turns = (m["turns"] as? [[String: Any]] ?? []).map { ["q": redact($0["q"] as? String ?? ""), "a": redact($0["a"] as? String ?? "")] }
        let body: [String: Any] = ["id": id, "sid": sid, "at": m["at"] as? Double ?? 0, "saved": Date().timeIntervalSince1970, "busy": m["busy"] as? Bool == true, "text": redact(m["text"] as? String ?? ""), "turns": turns]
        try? FileManager.default.createDirectory(at: asideFolder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? Data(js(body).utf8).write(to: asideFolder.appendingPathComponent("\(sid).\(id).json"), options: .atomic)
    }

    private func liveFile(_ sid: String) -> URL { support.appendingPathComponent("live/\(sid).json") }

    /// While another window of Orrelis or the phone page is open, the reply being written is kept in a private file that window can read. It goes when the reply ends.
    func shareLive(_ m: [String: Any]) {
        guard let sid = m["sid"] as? String, isUUID(sid) else { return }
        let seen = (try? FileManager.default.attributesOfItem(atPath: support.appendingPathComponent("phone-seen").path))?[.modificationDate] as? Date
        let phone = seen.map { Date().timeIntervalSince($0) < 20 } ?? false // the phone page has this open
        let file = liveFile(sid), others = phone || NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "").count > 1
        guard others, m["done"] as? Bool != true else { try? FileManager.default.removeItem(at: file); return }
        let folder = file.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? Data(js(["text": m["text"] as? String ?? "", "status": m["status"] as? String ?? ""]).utf8).write(to: file, options: .atomic)
    }

    /// For a read-only copy: the reply being written elsewhere, and when the chat's own file last changed.
    func peek(_ tab: String, _ sid: String) {
        guard isUUID(sid) else { return }
        func changed(_ path: String) -> Double { ((try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0 }
        let live = liveFile(sid), fresh = Date().timeIntervalSince1970 - changed(live.path) < 60
        var out = (fresh ? (try? Data(contentsOf: live)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } : nil) ?? [:]
        if elsewhere[sid] != nil { out["asks"] = ((readJSON("approvals.json") as? [String: Any])?["list"] as? [[String: Any]] ?? []).filter { $0["sid"] as? String == sid } }
        out["stamp"] = chatFile(sid).map { changed($0.path) } ?? 0
        call("App.peeked(\(js(tab)),\(js(out)))")
    }
}
