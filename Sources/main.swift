// The Mac side of Orrelis: the window, the terminals, iTerm and saved files.
// The screens are local web pages with no network access; they may only ask for the things handled in `handle`.
import Cocoa
import UniformTypeIdentifiers
import WebKit

let env = ProcessInfo.processInfo.environment
let home = FileManager.default.homeDirectoryForCurrentUser.path
let resources = Bundle.main.resourceURL!
#if SELFTEST
let support = URL(fileURLWithPath: env["CC_HOME"]!)
#else
let support = URL(fileURLWithPath: home + "/Library/Application Support/Orrelis")
/// Where the app kept its files under its earlier names, newest first; copied across once, never changed.
let oldSupport = ["Chatmander", "Claude Command Centre"].map { URL(fileURLWithPath: home + "/Library/Application Support/" + $0) }
    .first { FileManager.default.fileExists(atPath: $0.appendingPathComponent("state.json").path) }
#endif

/// A second window runs as its own copy and keeps its own layout, so the two never overwrite each other.
let windowNumber: String = {
    let args = CommandLine.arguments
    if let i = args.firstIndex(of: "--window"), i + 1 < args.count, Int(args[i + 1]) != nil { return args[i + 1] }
    return ""
}()
let stateFile = windowNumber.isEmpty ? "state.json" : "state-window\(windowNumber).json"

// MARK: - small helpers

func js(_ value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed, .withoutEscapingSlashes])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? "null"
}
func readJSON(_ name: String) -> Any? {
    (try? Data(contentsOf: support.appendingPathComponent(name))).flatMap { try? JSONSerialization.jsonObject(with: $0) }
}
func redact(_ text: String) -> String {
    text.replacingOccurrences(of: #"(?i)((?:api[_-]?key|secret|token|password)[A-Za-z0-9_\-]*=)(?!\$)("[^"]*"|'[^']*'|\S+)"#, with: "$1[hidden]", options: .regularExpression)
        .replacingOccurrences(of: #"\b(?:sk|nvapi)-[A-Za-z0-9_\-]{14,}"#, with: "[key hidden]", options: .regularExpression)
}
func quoted(_ s: String) -> String {
    s.range(of: #"^[A-Za-z0-9_\-./:=]+$"#, options: .regularExpression) != nil ? s : "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'"
}
func clean(_ s: String, _ limit: Int) -> String { String(s.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }.map(Character.init).prefix(limit)) }
func isUUID(_ s: String) -> Bool { s.range(of: #"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$"#, options: .regularExpression) != nil }

/// Runs a helper program and returns what it printed.
func run(_ program: String, _ args: [String], extra: [String: String] = [:], folder: String? = nil, limit: Double = 0, progress: ((String) -> Void)? = nil) -> (status: Int32, out: Data, err: String) {
    let task = Process(), out = Pipe(), err = Pipe()
    task.executableURL = URL(fileURLWithPath: program)
    task.arguments = args
    task.environment = env.merging(extra) { $1 }
    if let folder { task.currentDirectoryURL = URL(fileURLWithPath: folder) }
    task.standardOutput = out
    task.standardError = err
    task.standardInput = FileHandle.nullDevice
    var complaints = ""
    let lock = NSLock()
    err.fileHandleForReading.readabilityHandler = { handle in
        let text = String(decoding: handle.availableData, as: UTF8.self)
        lock.lock(); complaints = String((complaints + text).suffix(2000)); lock.unlock()
        if let last = text.split(separator: "\n").last { progress?(String(last)) }
    }
    do { try task.run() } catch { return (-1, Data(), "\(error.localizedDescription)") }
    if limit > 0 { DispatchQueue.global().asyncAfter(deadline: .now() + limit) { if task.isRunning { task.terminate() } } }
    let data = out.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    err.fileHandleForReading.readabilityHandler = nil
    lock.lock(); defer { lock.unlock() }
    return (task.terminationStatus, data, complaints)
}

/// The real Claude Code program (typing `claude` in your shell is a shortcut to something else).
let realClaude: String = {
    let found = run("/bin/zsh", ["-l", "-i", "-c", "whence -p claude"])
    if let path = String(decoding: found.out, as: UTF8.self).split(separator: "\n").map(String.init).last(where: { $0.hasPrefix("/") && $0.hasSuffix("/claude") }) { return path }
    let nvm = home + "/.nvm/versions/node"
    let versions = (try? FileManager.default.contentsOfDirectory(atPath: nvm)) ?? []
    let guesses = versions.sorted { $0.compare($1, options: .numeric) == .orderedDescending }.map { "\(nvm)/\($0)/bin/claude" } + [home + "/.local/bin/claude", "/opt/homebrew/bin/claude"]
    return guesses.first { FileManager.default.isExecutableFile(atPath: $0) } ?? ""
}()

func scanner(_ args: [String], progress: ((String) -> Void)? = nil) -> (status: Int32, out: Data, err: String) {
    run("/usr/bin/python3", [resources.appendingPathComponent("backend/scan.py").path] + args, extra: ["CC_HOME": support.path, "CC_CLAUDE": realClaude], progress: progress)
}

/// Setups, limits and spending, read by backend/info.py.
func facts(_ args: [String]) -> Any? {
    let result = run("/usr/bin/python3", [resources.appendingPathComponent("backend/info.py").path] + args, extra: ["CC_HOME": support.path, "CC_CLAUDE": realClaude], limit: 45)
    return try? JSONSerialization.jsonObject(with: result.out)
}

/// The same, for when the answer is needed before going on. Waiting for a program lets the app handle other events meanwhile,
/// and the message you just sent would be handled before its chat exists, so the waiting is done elsewhere.
func factsNow(_ args: [String]) -> Any? {
    var result: Any?
    let done = DispatchSemaphore(value: 0)
    DispatchQueue.global(qos: .userInitiated).async { result = facts(args); done.signal() }
    done.wait()
    return result
}

let modes = ["manual", "plan", "auto", "acceptEdits"], efforts = ["low", "medium", "high", "xhigh", "max"]
func isWord(_ s: String) -> Bool { s.range(of: #"^[A-Za-z0-9._\-]{1,80}$"#, options: .regularExpression) != nil }
func isModel(_ s: String) -> Bool { s.range(of: #"^[A-Za-z0-9][A-Za-z0-9._/@\-\[\]:]{0,150}$"#, options: .regularExpression) != nil }
func expanded(_ folder: String) -> String { folder == "~" || folder.hasPrefix("~/") ? home + folder.dropFirst() : folder }
/// Always shown in Finder, even when the folder is an app, which would otherwise start.
func showFolder(_ path: String) {
    #if SELFTEST
    print("OP folder", path)
    #else
    NSWorkspace.shared.selectFile(nil, inFileViewerRootedAtPath: path)
    #endif
}
func isFolder(_ path: String) -> Bool {
    var directory: ObjCBool = false
    return path.hasPrefix("/") && FileManager.default.fileExists(atPath: path, isDirectory: &directory) && directory.boolValue
}

/// Where a chat is saved, and which setup's own folder that is ("" for the shared one).
func chatFile(_ sid: String) -> (path: String, store: String)? {
    let files = FileManager.default, profiles = home + "/.claude-code-router/profiles"
    var roots = [(home + "/.claude/projects", "")]
    for id in (try? files.contentsOfDirectory(atPath: profiles)) ?? [] {
        let projects = "\(profiles)/\(id)/claude/projects"
        if (try? files.destinationOfSymbolicLink(atPath: projects)) == nil { roots.append((projects, id)) }
    }
    for (root, store) in roots {
        for folder in (try? files.contentsOfDirectory(atPath: root)) ?? [] {
            let path = "\(root)/\(folder)/\(sid).jsonl"
            if files.fileExists(atPath: path) { return (path, store) }
        }
    }
    return nil
}

// MARK: - one chat running inside the app

final class Terminal {
    let pid: pid_t
    private let fd: Int32
    private let queue = DispatchQueue(label: "pty.read"), writer = DispatchQueue(label: "pty.write")
    private var reader: DispatchSourceRead?, watcher: DispatchSourceProcess?
    private var pending = Data(), scheduled = false, finished = false, closed = false
    private let output: (Data) -> Void, ended: (Int32) -> Void

    init?(argv: [String], folder: String, environment: [String: String], cols: Int, rows: Int, output: @escaping (Data) -> Void, ended: @escaping (Int32) -> Void) {
        // everything the new process needs is prepared before it is created
        var args: [UnsafeMutablePointer<CChar>?] = argv.map { strdup($0) } + [nil]
        var vars: [UnsafeMutablePointer<CChar>?] = environment.map { strdup("\($0.key)=\($0.value)") } + [nil]
        let dir = strdup(folder)
        defer { args.forEach { free($0) }; vars.forEach { free($0) }; free(dir) }
        var size = winsize(ws_row: UInt16(clamping: rows), ws_col: UInt16(clamping: cols), ws_xpixel: 0, ws_ypixel: 0)
        var master: Int32 = -1
        let limit = min(getdtablesize(), 4096)
        let child = forkpty(&master, nil, nil, &size)
        if child == 0 {
            for n in 3..<limit { close(n) }
            signal(SIGPIPE, SIG_DFL)
            var none = sigset_t()
            sigemptyset(&none)
            sigprocmask(SIG_SETMASK, &none, nil)
            if chdir(dir!) != 0 { _exit(126) }
            execve(args[0]!, &args, &vars)
            _exit(127)
        }
        if child < 0 { return nil }
        pid = child
        fd = master
        self.output = output
        self.ended = ended
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
        let reader = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
        reader.setEventHandler { [weak self] in self?.read() }
        reader.setCancelHandler { [writer, fd] in writer.async { Darwin.close(fd) } }
        self.reader = reader
        reader.resume()
        let watcher = DispatchSource.makeProcessSource(identifier: child, eventMask: .exit, queue: queue)
        watcher.setEventHandler { [weak self] in self?.finish() }
        self.watcher = watcher
        watcher.resume()
    }

    private func read() {
        var buffer = [UInt8](repeating: 0, count: 65536)
        let count = Darwin.read(fd, &buffer, buffer.count)
        if count <= 0 { reader?.cancel(); reader = nil; return }
        pending.append(contentsOf: buffer[0..<count])
        // ponytail: batched every 8ms with no back-pressure; add pausing if a flood of output ever stalls the window
        if !scheduled { scheduled = true; queue.asyncAfter(deadline: .now() + 0.008) { [weak self] in self?.flush() } }
    }

    private func flush() {
        scheduled = false
        if pending.isEmpty { return }
        let chunk = pending
        pending = Data()
        DispatchQueue.main.async { self.output(chunk) }
    }

    private func finish() {
        if finished { return }
        var status: Int32 = 0
        if waitpid(pid, &status, WNOHANG) == 0 { return }
        finished = true
        watcher?.cancel()
        queue.asyncAfter(deadline: .now() + 0.15) {
            self.flush()
            let code = (status & 0x7f) == 0 ? (status >> 8) & 0xff : 128 + (status & 0x7f)
            DispatchQueue.main.async { self.ended(code) }
        }
    }

    func write(_ data: Data) {
        writer.async { [fd] in
            if self.closed { return }
            data.withUnsafeBytes { raw in
                var sent = 0
                while sent < raw.count {
                    let n = Darwin.write(fd, raw.baseAddress! + sent, raw.count - sent)
                    if n <= 0 { break }
                    sent += n
                }
            }
        }
    }

    func resize(cols: Int, rows: Int) {
        var size = winsize(ws_row: UInt16(clamping: rows), ws_col: UInt16(clamping: cols), ws_xpixel: 0, ws_ypixel: 0)
        _ = ioctl(fd, TIOCSWINSZ, &size)
    }

    var running: Bool { queue.sync { !finished } }

    /// Ask the chat to close, then insist if it has not after two seconds.
    func stop() {
        queue.sync {
            if finished { return }
            let front = tcgetpgrp(fd)
            let groups = Set([pid, front]).filter { $0 > 1 }
            groups.forEach { _ = kill(-$0, SIGHUP) }
            writer.async { self.closed = true }
            queue.asyncAfter(deadline: .now() + 2) {
                if !self.finished { groups.forEach { _ = kill(-$0, SIGKILL) }; self.finish() }
            }
        }
    }
}

// MARK: - Claude behind a chat screen (one line of JSON each way)

final class Chat {
    private let task = Process(), input = Pipe(), output = Pipe(), errors = Pipe()
    private let writer = DispatchQueue(label: "chat.write")
    private var buffer = Data(), complaints = ""
    var sid = "", title = ""

    init?(argv: [String], folder: String, environment: [String: String], message: @escaping (Any) -> Void, ended: @escaping (Int32, String) -> Void) {
        task.executableURL = URL(fileURLWithPath: argv[0])
        task.arguments = Array(argv.dropFirst())
        task.currentDirectoryURL = URL(fileURLWithPath: folder)
        task.environment = environment
        task.standardInput = input
        task.standardOutput = output
        task.standardError = errors
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard let self, !data.isEmpty else { handle.readabilityHandler = nil; return }
            self.buffer.append(data)
            while let end = self.buffer.firstIndex(of: 10) {
                let line = self.buffer.subdata(in: self.buffer.startIndex..<end)
                self.buffer.removeSubrange(self.buffer.startIndex...end)
                // anything that is not a whole message (start-up chatter from your shell) is dropped
                if line.first == 123, let parsed = try? JSONSerialization.jsonObject(with: line) { DispatchQueue.main.async { message(parsed) } }
            }
        }
        errors.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            let text = String(decoding: data, as: UTF8.self).split(separator: "\n").filter { !$0.contains(".zshrc") && !$0.contains(".zprofile") }.joined(separator: " ")
            DispatchQueue.main.async { if let self { self.complaints = String((self.complaints + " " + text).suffix(400)) } }
        }
        task.terminationHandler = { [weak self] done in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { ended(done.terminationStatus, self?.complaints.trimmingCharacters(in: .whitespaces) ?? "") }
        }
        do { try task.run() } catch { return nil }
    }

    func send(_ value: [String: Any]) {
        let line = Data((js(value) + "\n").utf8)
        writer.async { [input] in try? input.fileHandleForWriting.write(contentsOf: line) }
    }
    func control(_ request: [String: Any]) { send(["type": "control_request", "request_id": UUID().uuidString, "request": request]) }

    var running: Bool { task.isRunning }

    /// Stop whatever it is doing, say goodbye, and insist if it has not left after three seconds.
    func stop() {
        control(["subtype": "interrupt"])
        writer.asyncAfter(deadline: .now() + 0.3) { [input] in try? input.fileHandleForWriting.close() }
        DispatchQueue.global().asyncAfter(deadline: .now() + 3) { [task] in
            if task.isRunning { task.terminate() }
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) { if task.isRunning { kill(task.processIdentifier, SIGKILL) } }
        }
    }
}

// MARK: - the window

// MARK: - a web page beside the chats

/// The browser picked in Settings, by its id. Empty: whichever one the Mac uses.
var chosenBrowser = ""
/// Opens a web page outside the app. A browser that has since been removed falls back to the Mac's own choice.
func openOutside(_ url: URL, with id: String = chosenBrowser) {
    let app = id.isEmpty ? nil : NSWorkspace.shared.urlForApplication(withBundleIdentifier: id)
    #if SELFTEST
    print("OPENED", app?.lastPathComponent ?? "usual", url.absoluteString); return
    #else
    if let app { NSWorkspace.shared.open([url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration()) } else { NSWorkspace.shared.open(url) }
    #endif
}
/// The browsers on this Mac: apps that open both web addresses and web pages. iTerm and WebCatalog's one-website apps say they do, but are no use for a link; test copies sit in cache folders.
func browsers() -> (list: [[String: String]], usual: String) {
    let web = URL(string: "https://example.com")!, pages = Set(NSWorkspace.shared.urlsForApplications(toOpen: UTType.html))
    let name = { (app: URL) in FileManager.default.displayName(atPath: app.path).replacingOccurrences(of: ".app", with: "") }
    var seen = Set<String>(), list: [[String: String]] = []
    for app in NSWorkspace.shared.urlsForApplications(toOpen: web) where pages.contains(app) && !app.path.contains("/Caches/") {
        guard let id = Bundle(url: app)?.bundleIdentifier, id != "com.googlecode.iterm2", !id.hasPrefix("com.webcatalog."), seen.insert(id.lowercased()).inserted else { continue }
        list.append(["id": id, "name": name(app)])
    }
    return (list.sorted { ($0["name"] ?? "").localizedCaseInsensitiveCompare($1["name"] ?? "") == .orderedAscending }, NSWorkspace.shared.urlForApplication(toOpen: web).map(name) ?? "")
}
func isWeb(_ url: URL) -> Bool { ["http", "https"].contains(url.scheme?.lowercased() ?? "") }

/// Opens links from a chat. A separate browser with no script handlers, so a page has no way to reach the app.
final class LinkPane: NSView, WKNavigationDelegate, WKUIDelegate {
    let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    private let address = NSTextField(string: "")
    private var bar: NSStackView!
    private var folder: String? // the folder of a mockup you opened; nothing outside it may be read
    var move: () -> Void = {}
    private var wanted: URL?, failed: URL?
    private var watching: NSKeyValueObservation?
    var close: () -> Void = {}

    init() {
        super.init(frame: NSRect(x: 0, y: 0, width: 520, height: 600))
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.allowsMagnification = true
        address.lineBreakMode = .byTruncatingMiddle
        address.placeholderString = "Type a web address"
        address.usesSingleLineMode = true
        address.bezelStyle = .roundedBezel
        address.target = self
        address.action = #selector(typed)
        address.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        address.setContentHuggingPriority(.defaultLow, for: .horizontal)
        watching = web.observe(\.url) { [weak self] page, _ in if let url = page.url { self?.address.stringValue = url.absoluteString } }
        func button(_ symbol: String, _ label: String, _ action: Selector) -> NSButton {
            let b = NSButton(image: NSImage(systemSymbolName: symbol, accessibilityDescription: label) ?? NSImage(), target: self, action: action)
            b.isBordered = false
            b.toolTip = label
            b.widthAnchor.constraint(equalToConstant: 28).isActive = true
            b.heightAnchor.constraint(equalToConstant: 28).isActive = true
            return b
        }
        bar = NSStackView(views: [button("chevron.left", "Back", #selector(back)), button("arrow.clockwise", "Reload", #selector(reload)), address,
                                  button("folder", "Open a mockup or picture", #selector(choose)), button("safari", "Open in your browser", #selector(outside)),
                                  button("arrow.left.arrow.right", "Move to the other side", #selector(swap)), button("xmark", "Hide", #selector(shut))])
        bar.spacing = 4
        bar.edgeInsets = NSEdgeInsets(top: 8, left: 8, bottom: 6, right: 8)
        for view in [bar, web] as [NSView] { view.translatesAutoresizingMaskIntoConstraints = false; addSubview(view) }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: topAnchor), bar.leadingAnchor.constraint(equalTo: leadingAnchor), bar.trailingAnchor.constraint(equalTo: trailingAnchor),
            web.topAnchor.constraint(equalTo: bar.bottomAnchor), web.leadingAnchor.constraint(equalTo: leadingAnchor),
            web.trailingAnchor.constraint(equalTo: trailingAnchor), web.bottomAnchor.constraint(equalTo: bottomAnchor)])
    }
    required init?(coder: NSCoder) { nil }

    func open(_ url: URL) {
        wanted = url
        failed = nil
        address.stringValue = url.isFileURL ? url.path : url.absoluteString
        folder = url.isFileURL ? url.deletingLastPathComponent().standardizedFileURL.path + "/" : nil
        if url.isFileURL { web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent()) } else { web.load(URLRequest(url: url)) }
    }
    /// The first time it is shown with nothing in it.
    func welcome() {
        web.loadHTMLString("<body style='background:#1c1c20;color:#aeaeb8;font:14px -apple-system;display:grid;place-items:center;height:90vh;margin:0;text-align:center;padding:0 24px'><div><b style='color:#f5f5f7'>Websites and mockups</b><p>Type a web address above, press the folder button to open a mockup, or click a link in any chat.</p></div>", baseURL: nil)
    }
    /// Room for the window's close and minimise buttons when this panel sits at the left edge.
    func edge(left: Bool) { bar.edgeInsets = NSEdgeInsets(top: 8, left: left ? 78 : 8, bottom: 6, right: 8) }
    @objc private func typed() {
        var text = address.stringValue.trimmingCharacters(in: .whitespaces)
        if text.isEmpty { return }
        if text.hasPrefix("/") || text.hasPrefix("~/") { return open(URL(fileURLWithPath: expanded(text))) }
        if !text.contains("://") { text = "https://" + text }
        if let url = URL(string: text), isWeb(url) { open(url) }
    }
    @objc private func choose() {
        let picker = NSOpenPanel()
        picker.allowedContentTypes = [.html, .png, .jpeg, .pdf, .svg, .gif]
        picker.message = "Open a mockup or picture beside your chats"
        if picker.runModal() == .OK, let url = picker.url { open(url) }
    }
    @objc private func swap() { move() }
    @objc private func back() { web.goBack() }
    @objc private func reload() { if failed != nil, let wanted { open(wanted) } else { web.reload() } }
    @objc private func outside() { if let url = failed ?? web.url ?? wanted { if isWeb(url) { openOutside(url) } else { openOutside(url, with: chosenBrowser.isEmpty ? "com.apple.Safari" : chosenBrowser) } } }
    @objc private func shut() { close() }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if isWeb(url) || url.scheme == "about" || action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        if url.isFileURL, let folder, url.standardizedFileURL.path.hasPrefix(folder) { return decisionHandler(.allow) }
        if url.scheme == "mailto", action.navigationType == .linkActivated { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel) // files and other apps' links are never opened from a web page
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.canShowMIMEType { return decisionHandler(.allow) }
        if response.isForMainFrame {
            failed = response.response.url
            address.stringValue = "This is a file to download. Press the compass to get it in your browser."
        }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { failed = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let problem = error as NSError
        if problem.code == NSURLErrorCancelled || (problem.domain == "WebKitErrorDomain" && problem.code == 102) { return }
        failed = problem.userInfo[NSURLErrorFailingURLErrorKey] as? URL ?? wanted
        address.stringValue = "Could not load: " + problem.localizedDescription
    }
    // links that ask for a new tab open here instead
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, isWeb(url) { web.load(action.request) }
        return nil
    }
}

final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, NSSplitViewDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var toldOfUpdate = false
    let builtAt = Bundle.main.executablePath.flatMap { (try? FileManager.default.attributesOfItem(atPath: $0))?[.modificationDate] as? Date }
    var web: WKWebView!
    var signIn: Process?
    var terminals: [String: Terminal] = [:]
    var elsewhere: [String: [String: Any]] = [:] // chats other windows are running, and how each is set up
    var lastRemote: [String: Any] = [:], toldWindows = "", pins: [String]?, phonePins: String?, topPins: [String]?
    var chats: [String: Chat] = [:]
    var ready = false, scanning = false
    var scanAgain = false
    var router: [String: Any] = [:]
    var launchProblem = "" // why the last chat could not start, when there is something you can do about it
    let split = NSSplitView()
    var pane: LinkPane?
    var spare: LinkPane? // the web panel while it is hidden, page and all
    var paneSide = "left", paneWidth: CGFloat = 0
    var lastDown: NSEvent?
    var decisionsSeen = Set<String>()
    var watchingDecisions = false
    var watchingInbox = false
    let connection = Connection(), updater = Updater()
    lazy var phone: Phone = { let p = Phone(); p.answer = { [weak self] tab, request, v in self?.call("App.answer(\(js(tab)),\(js(request)),\(js(v)),'Phone notification')") }; return p }()
    var widened: (from: NSRect, to: NSRect)?
    let page = resources.appendingPathComponent("web/index.html")

    func applicationDidFinishLaunching(_ notification: Notification) {
        #if !SELFTEST
        // first launch after the rename: bring your settings across; the old folder stays as it was
        let files = FileManager.default
        if !files.fileExists(atPath: support.appendingPathComponent("state.json").path), let oldSupport, let old = try? files.contentsOfDirectory(atPath: oldSupport.path) {
            try? files.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            for name in old where !files.fileExists(atPath: support.appendingPathComponent(name).path) {
                try? files.copyItem(at: oldSupport.appendingPathComponent(name), to: support.appendingPathComponent(name))
            }
        }
        #endif
        try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let profiles = support.appendingPathComponent("profiles.json")
        if !FileManager.default.fileExists(atPath: profiles.path) {
            try? FileManager.default.copyItem(at: resources.appendingPathComponent("profiles.default.json"), to: profiles)
        }
        menus()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none } // a covered window still runs chats for the others and for your phone
        config.userContentController.add(self, name: "cc")
        let screen = DropWeb(frame: .zero, configuration: config)
        watchDrops(screen)
        web = screen
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground") // lets the frosted material show through
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 880), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = windowNumber.isEmpty ? "Orrelis" : "Orrelis (\(windowNumber))"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.appearance = NSAppearance(named: .darkAqua)
        window.minSize = NSSize(width: 720, height: 560)
        split.isVertical = true
        split.dividerStyle = .thin
        split.delegate = self
        web.autoresizingMask = [.width, .height]
        split.addSubview(web)
        let glass = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: 1400, height: 880))
        glass.material = .underWindowBackground
        glass.blendingMode = .behindWindow
        glass.state = .active
        split.frame = glass.bounds
        split.autoresizingMask = [.width, .height]
        glass.addSubview(split)
        window.contentView = glass
        NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in self?.lastDown = event; return event }
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("main")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        connection.report = { [weak self] state in self?.call("Status.show(\(js(state)))") }
        connection.visible = { [weak self] in self?.window.occlusionState.contains(.visible) ?? false }
        connection.start()
        watchInbox()
        Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in self?.prices() }
        splash("Reading your chats…")
        refresh(first: true)
        updatePhonePage()
        keepPhonePageOn()
        startUpdates()
        Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            self?.noticeNewVersion()
            guard let self, self.ready, self.window.occlusionState.contains(.visible) else { return }
            self.refresh(first: false)
        }
    }

    func splash(_ text: String) {
        web.loadHTMLString("<body style='background:#0b0b11;color:#a9a5c0;font:15px -apple-system;display:grid;place-items:center;height:95vh;margin:0;text-align:center'><div id='t'>\(text)</div>", baseURL: nil)
    }

    /// Read what changed in the chat files; the first time, build the screens from it.
    func refresh(first: Bool) {
        if scanning { return }
        scanning = true
        DispatchQueue.global(qos: .userInitiated).async {
            let result = scanner([]) { line in
                let part = line.split(separator: " ")
                if first, part.first == "PROGRESS", let done = part.last {
                    DispatchQueue.main.async { self.web.evaluateJavaScript("document.getElementById('t')&&(document.getElementById('t').textContent=\(js("Reading your chats… \(done). Only slow the first time.")))") }
                }
            }
            let parsed = try? JSONSerialization.jsonObject(with: result.out) as? [String: Any]
            let found = first ? facts(["setups"]) as? [String: Any] : nil
            DispatchQueue.main.async {
                self.scanning = false
                if let found { self.router = found }
                if self.scanAgain, !first { self.scanAgain = false; return self.refresh(first: false) } // a folder changed while this was being read
                guard let projects = parsed?["projects"] else {
                    if first { self.splash("The chats could not be read.<br><br><small>\(result.err.replacingOccurrences(of: "<", with: "&lt;"))</small>") }
                    return
                }
                let folders = parsed?["folders"] ?? [String: Any]()
                if first { self.load(projects, folders) } else { self.call("App.update(\(js(projects)),\(js(folders)))") }
            }
        }
    }

    /// Your saved setups, plus any switched-on router setup that is not in the list yet.
    func setups() -> [[String: Any]] {
        var list = (readJSON("profiles.json") as? [[String: Any]]) ?? []
        if list.isEmpty { list = (try? Data(contentsOf: resources.appendingPathComponent("profiles.default.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [[String: Any]] } ?? [] }
        var changed = false
        for found in router["setups"] as? [[String: Any]] ?? [] {
            guard let name = found["name"] as? String, let id = found["id"] as? String, isWord(name), isWord(id) else { continue }
            let store = found["store"] as? String ?? ""
            if let i = list.firstIndex(where: { ($0["command"] as? String)?.hasPrefix("ccr \(name) ") == true }) {
                if list[i]["store"] == nil {
                    list[i]["store"] = store
                    if (list[i]["note"] as? String)?.hasPrefix("New chats only") == true { list[i]["note"] = "Keeps its own history" }
                    changed = true
                }
            } else if found["enabled"] as? Bool == true {
                list.append(["id": id, "name": name, "family": "router", "note": "From your router", "store": store, "command": "ccr \(name) -- \"$@\""])
                changed = true
            }
        }
        if changed { saveSetups(list) }
        return list
    }

    func saveSetups(_ list: [[String: Any]]) {
        let file = support.appendingPathComponent("profiles.json"), backup = support.appendingPathComponent("profiles.json.bak")
        if FileManager.default.fileExists(atPath: file.path) {
            try? FileManager.default.removeItem(at: backup)
            try? FileManager.default.copyItem(at: file, to: backup)
        }
        if let data = try? JSONSerialization.data(withJSONObject: list, options: [.prettyPrinted, .withoutEscapingSlashes]) { try? data.write(to: file, options: .atomic) }
    }

    func shown(_ list: [[String: Any]]) -> [[String: Any]] { list.map { var p = $0; p["command"] = redact(p["command"] as? String ?? ""); return p } }

    func load(_ projects: Any, _ folders: Any) {
        let profiles = shown(setups())
        var saved = readJSON(stateFile) as? [String: Any] ?? [:]
        saved["pinned"] = sharedPins()
        saved["topPins"] = sharedTopPins()
        let phone = readJSON("phone-pins.json") as? [String: Any] ?? [:]
        notePhonePins(phone)
        saved["phonePins"] = phone
        let start = "window.CC_DATA=\(js(projects));window.CC_FOLDERS=\(js(folders));window.CC_PROFILES=\(js(profiles));window.CC_ROUTER=\(js(router));window.CC_STATE=\(js(saved));"
        #if SELFTEST
        let extra = "window.CC_ERRORS=[];addEventListener('error',e=>CC_ERRORS.push(e.message));addEventListener('securitypolicyviolation',e=>CC_ERRORS.push('blocked '+e.violatedDirective));"
        #else
        let extra = ""
        #endif
        let content = web.configuration.userContentController
        content.removeAllUserScripts()
        content.addUserScript(WKUserScript(source: "document.documentElement.classList.add('vibrant');" + start + extra, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    func call(_ script: String) {
        guard ready else { return }
        #if SELFTEST
        web.evaluateJavaScript(script) { _, wrong in if let wrong, "\(wrong)".contains("exception") { print("CALL FAILED", script.prefix(200), wrong) } }
        #else
        web.evaluateJavaScript(script)
        #endif
    }

    func openLink(_ url: URL) {
        showPane()
        pane?.open(url)
    }
    func showPane() {
        if pane != nil { return }
        let fresh = spare == nil
        let new = spare ?? LinkPane()
        spare = nil
        new.close = { [weak self] in self?.hidePane() }
        new.move = { [weak self] in
            guard let self else { return }
            let side = self.paneSide == "left" ? "right" : "left"
            self.movePane(side)
            self.call("Panels.webSide(\(js(side)))")
        }
        if fresh { new.welcome() }
        // a narrow window grows, so the chats keep their width
        let before = window.frame
        if before.width < 1400, !window.styleMask.contains(.fullScreen), let screen = window.screen?.visibleFrame {
            var wider = before
            wider.size.width = min(screen.width, before.width + max(480, paneWidth))
            let grown = wider.width - before.width
            wider.origin.x = max(screen.minX, min(paneSide == "left" ? before.minX - grown : before.minX, screen.maxX - wider.width))
            window.setFrame(wider, display: true)
            widened = (before, window.frame)
        }
        pane = new
        arrange(width: paneWidth > 0 ? paneWidth : nil)
        call("document.getElementById('app').classList.add('webopen')")
    }
    /// Puts the web panel on its side of the split, at the given width.
    func arrange(width: CGFloat?) {
        guard let pane else { return }
        pane.removeFromSuperview()
        if paneSide == "left" { split.addSubview(pane, positioned: .below, relativeTo: web) } else { split.addSubview(pane, positioned: .above, relativeTo: web) }
        pane.edge(left: paneSide == "left")
        split.adjustSubviews()
        let total = split.bounds.width, gained = widened.map { $0.to.width - $0.from.width } ?? 0
        let wide = min(total - 480, max(320, width ?? (gained >= 320 ? gained : total * 0.42)))
        split.setPosition(paneSide == "left" ? wide : total - wide, ofDividerAt: 0)
        split.setHoldingPriority(NSLayoutConstraint.Priority(250), forSubviewAt: paneSide == "left" ? 1 : 0) // the chats take up any resizing
        split.setHoldingPriority(NSLayoutConstraint.Priority(260), forSubviewAt: paneSide == "left" ? 0 : 1)
    }
    func movePane(_ side: String) {
        guard side == "left" || side == "right", side != paneSide else { return }
        let width = pane?.frame.width
        paneSide = side
        arrange(width: width)
    }
    func hidePane() {
        guard let pane else { return }
        paneWidth = pane.frame.width
        pane.removeFromSuperview()
        spare = pane
        self.pane = nil
        // shrink back unless you have resized it since; moving it is fine
        if let widened, abs(window.frame.width - widened.to.width) < 2 {
            var frame = window.frame
            frame.size.width = widened.from.width
            frame.origin.x += widened.from.minX - widened.to.minX
            window.setFrame(frame, display: true)
        }
        widened = nil
        split.adjustSubviews()
        window.makeFirstResponder(web)
        call("document.getElementById('app').classList.remove('webopen')")
    }
    func splitView(_ splitView: NSSplitView, constrainMinCoordinate proposed: CGFloat, ofSubviewAt index: Int) -> CGFloat { max(proposed, paneSide == "left" ? 320 : 480) }
    func splitView(_ splitView: NSSplitView, constrainMaxCoordinate proposed: CGFloat, ofSubviewAt index: Int) -> CGFloat { min(proposed, splitView.bounds.width - (paneSide == "left" ? 480 : 320)) }

    // the screens may only ever show the bundled page
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(url?.absoluteString == "about:blank" || (url?.isFileURL == true && url?.path == page.path) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = web.url?.path == page.path
        if ready { window.makeFirstResponder(web); prices(); call("typeof Links!=='undefined'&&Links.ask()") }
        #if SELFTEST
        if ready, let wide = ProcessInfo.processInfo.environment["CC_WIDE"].flatMap(Double.init) { window.setContentSize(NSSize(width: wide, height: 860)) }
        if ready { selfTest() }
        #endif
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        terminals.values.forEach { $0.stop() }
        chats.values.forEach { $0.stop() }
        terminals = [:]
        chats = [:]
        ready = false
        refresh(first: true)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.frameInfo.isMainFrame, message.frameInfo.request.url?.path == page.path, let m = message.body as? [String: Any], let op = m["op"] as? String { handle(op, m) }
    }

    func handle(_ op: String, _ m: [String: Any]) {
        let tab = m["tab"] as? String ?? ""
        switch op {
        case "drag": if let lastDown { window.performDrag(with: lastDown) }
        case "shortcut": openShortcut(m)
        case "lists": sendLists()
        case "choose": chooseTarget(m["field"] as? String ?? "target")
        case "netcheck": connection.check(speed: true)
        case "tailscale":
            _ = run("/usr/bin/open", ["-a", "/Applications/Tailscale.app"])
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.connection.check(speed: false) }
        case "panel":
            if m["do"] as? String == "side", let side = m["side"] as? String { movePane(side) }
            if m["do"] as? String == "toggle" { if pane == nil { showPane() } else { hidePane() } }
        case "input": if let text = m["data"] as? String { terminals[tab]?.write(Data(text.utf8)) }
        case "resize": if let cols = m["cols"] as? Int, let rows = m["rows"] as? Int { terminals[tab]?.resize(cols: cols, rows: rows) }
        case "close":
            terminals.removeValue(forKey: tab)?.stop()
            chats.removeValue(forKey: tab)?.stop()
        case "chat": startChat(tab, m)
        case "say": say(tab, m)
        case "pasted": attach(.general)
        case "preview": if let path = m["path"] as? String { preview(path) }
        case "folder":
            let path = expanded(m["path"] as? String ?? "")
            if path.hasPrefix("/"), isFolder(path) { showFolder(path) } else { complain("This folder has moved or been deleted.") }
        case "folderlook": lookFolder(m)
        case "folderpick": pickFolder(m)
        case "folderdo": changeFolder(m)
        case "aside": keepAside(m)
        case "relay": relay(m)
        case "decide": decide(m)
        case "phone": connectPhone(m["do"] as? String ?? "")
        case "finder": if let path = m["path"] as? String, path.hasPrefix("/") { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)]) }
        case "rename":
            if let chat = chats[tab], let sid = m["sid"] as? String { chat.sid = sid } // a fork has its own id once it starts
            rename(m["sid"] as? String ?? "", m["name"] as? String ?? "")
        case "fork": fork(m)
        case "browsertab": showTab(m["id"] as? String ?? "", m["page"] as? String ?? "")
        case "account": account()
        case "signin": signInToClaude()
        case "signinStop": cancelSignIn()
        case "interrupt": chats[tab]?.control(["subtype": "interrupt"])
        case "tune": tune(tab, m)
        case "info":
            guard let kind = m["kind"] as? String, ["claude", "turn", "spend", "balance"].contains(kind), let key = m["key"] as? String else { return }
            var args = [kind]
            for name in ["client", "since", "provider"] { if let value = m[name] as? String { args += ["--" + name, clean(value, 100)] } }
            DispatchQueue.global(qos: .utility).async {
                guard let result = facts(args) else { return }
                DispatchQueue.main.async { self.call("App.info(\(js(kind)),\(js(key)),\(js(result)))") }
            }
        case "addSetup":
            guard let name = m["name"] as? String, isWord(name) else { return }
            if m["kind"] as? String == "local" {
                guard let server = (router["local"] as? [[String: Any]] ?? []).first(where: { $0["id"] as? String == name }), let title = server["name"] as? String else { return }
                var list = setups()
                if let i = list.firstIndex(where: { $0["server"] as? String == name }) { list[i]["hidden"] = false }
                else { list.append(["id": "local-" + name, "name": title, "family": "local", "server": name, "note": "Models on this Mac", "command": "env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL claude \"$@\""]) }
                saveSetups(list)
                return call("App.setups(\(js(shown(setups()))));App.said(\(js(title + " is now in the list at the top of each chat.")))")
            }
            let routed = m["kind"] as? String == "router"
            if routed, !(router["setups"] as? [[String: Any]] ?? []).contains(where: { $0["name"] as? String == name }) { return }
            let command = routed ? "ccr \(name) -- \"$@\"" : "\(name) \"$@\""
            var list = setups()
            if let i = list.firstIndex(where: { $0["command"] as? String == command }) { list[i]["hidden"] = false }
            else { list.append(["id": "added-" + name, "name": name, "family": "router", "note": "Added by you", "command": command]) }
            saveSetups(list)
            call("App.setups(\(js(shown(setups()))));App.said(\(js(name + " is now in the list at the top of each chat.")))")
        case "local":
            DispatchQueue.global(qos: .userInitiated).async {
                guard let found = facts(["local"]) else { return }
                DispatchQueue.main.async { self.router["local"] = found; self.call("App.local(\(js(found)))") }
            }
        case "hideSetup":
            guard let id = m["id"] as? String else { return }
            var list = setups()
            guard let i = list.firstIndex(where: { $0["id"] as? String == id }) else { return }
            list[i]["hidden"] = m["hidden"] as? Bool == true
            saveSetups(list)
            call("App.setups(\(js(shown(list))))")
        case "remember": remember(m)
        #if SELFTEST
        case "selftestDrop": pretendDrop(m)
        case "selftestKey": // a real command-key press, the same path as the keyboard
            if let key = m["key"] as? String, let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command, timestamp: 0, windowNumber: window.windowNumber,
                                                                          context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 43) { NSApp.sendEvent(event) }
        #endif
        #if SELFTEST
        case "testclick": // a real control-click, as the mouse would send it
            let at = NSPoint(x: m["x"] as? Double ?? 0, y: Double(web.bounds.height) - (m["y"] as? Double ?? 0)), spot = web.convert(web.isFlipped ? NSPoint(x: at.x, y: m["y"] as? Double ?? 0) : at, to: nil)
            for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                if let e = NSEvent.mouseEvent(with: kind, location: spot, modifierFlags: m["ctrl"] as? Bool == true ? .control : [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1) { kind == .leftMouseDown ? web.mouseDown(with: e) : web.mouseUp(with: e) }
            }
        #endif
        case "browsers":
            chosenBrowser = m["use"] as? String ?? ""
            let found = browsers()
            if let data = try? JSONSerialization.data(withJSONObject: found.list), let text = String(data: data, encoding: .utf8) { call("Links.browsers(\(text),\(js(found.usual)))") }
        case "link", "outside":
            #if SELFTEST
            print("OP", op, m["url"] ?? "")
            #endif
            guard let text = m["url"] as? String, let url = URL(string: text), isWeb(url) || url.scheme == "mailto" else { return call("App.said('That link could not be opened.')") }
            if !isWeb(url) { NSWorkspace.shared.open(url) } else if op == "outside" { openOutside(url) } else { openLink(url) }
        case "copylink":
            if let text = m["url"] as? String { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(text, forType: .string); call("App.said('Link copied.')") }
        case "reveal": NSWorkspace.shared.activateFileViewerSelecting([support])
        case "answer": if let id = m["request"] as? String, let reply = m["reply"] as? [String: Any] { chats[tab]?.send(["type": "control_response", "response": ["subtype": "success", "request_id": id, "response": reply]]) }
        case "refuse": if let id = m["request"] as? String { chats[tab]?.send(["type": "control_response", "response": ["subtype": "error", "request_id": id, "error": "Not supported by this app"]]) }
        case "shell": shell(tab, m)
        case "history":
            let sid = m["sid"] as? String ?? "", limit = m["limit"] as? Int ?? 300
            DispatchQueue.global(qos: .userInitiated).async {
                let result = scanner(["history", "--sid", sid, "--limit", String(limit)])
                let parsed = (try? JSONSerialization.jsonObject(with: result.out)) ?? ["items": [], "earlier": 0] as [String: Any]
                DispatchQueue.main.async { self.call("App.history(\(js(tab)),\(js(parsed)))") }
            }
        case "tails":
            let sids = (m["sids"] as? [String] ?? []).filter(isUUID).prefix(40).joined(separator: ",")
            DispatchQueue.global(qos: .userInitiated).async {
                let parsed = (try? JSONSerialization.jsonObject(with: scanner(["tails", "--sids", sids]).out)) ?? [String: Any]()
                DispatchQueue.main.async { self.call("Approvals.tails(\(js(parsed)))") }
            }
        case "agents", "agent": readHelpers(op, tab, m)
        case "live": shareLive(m)
        case "stopAgent": if let task = m["task"] as? String, isWord(task) { chats[tab]?.control(["subtype": "stop_task", "task_id": task]) }
        case "relaunch": relaunch()
        case "updates": updater.tell()
        case "updateCheck": updater.check()
        case "updatePage": openOutside(Updater.page)
        case "seen":
            // the date on this empty file is when the chat was last looked at, in any window or on the phone
            guard let sid = m["sid"] as? String, isWord(sid), !sid.contains(".") else { return }
            let folder = support.appendingPathComponent("seen")
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? Data().write(to: folder.appendingPathComponent(sid))
        case "peek": peek(tab, m["sid"] as? String ?? "")
        case "open": open(tab, m)
        case "iterm":
            openInITerm(m)
        case "save": save(m)
        case "pending": publishApprovals(m)
        case "approved": noteApproval(m)
        case "record": call("Settings.record(\(js(approvalRecord())))")
        case "stalled": publishStalled(m["list"] as? [[String: Any]] ?? [])
        case "remote": if let data = m["data"] as? [String: Any] { publishRemote(data) }
        case "newwindow": newWindow()
        case "wake": wake(m["sid"] as? String ?? "")
        case "copy":            #if SELFTEST
            call("window.COPIED=\(js(m["text"] as? String ?? ""))")
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(m["text"] as? String ?? "", forType: .string)
            #else
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(m["text"] as? String ?? "", forType: .string)
            #endif
        case "log":
            let text = (try? String(contentsOf: support.appendingPathComponent("commands.jsonl"), encoding: .utf8)) ?? ""
            let rows = text.split(separator: "\n").suffix(500).reversed().compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
            call("App.logged(\(js(rows)))")
        case "commands":
            let sid = m["sid"] as? String ?? "", q = clean(m["q"] as? String ?? "", 200)
            DispatchQueue.global(qos: .userInitiated).async {
                let result = scanner(["commands"] + (sid.isEmpty ? [] : ["--sid", sid]) + ["--q", q])
                let parsed = (try? JSONSerialization.jsonObject(with: result.out)) ?? ["total": 0, "rows": []] as [String: Any]
                DispatchQueue.main.async { self.call("App.listed(\(js(parsed)))") }
            }
        case "pick":
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.canCreateDirectories = true
            panel.directoryURL = URL(fileURLWithPath: home + "/Documents")
            panel.beginSheetModal(for: window) { answer in
                guard answer == .OK, let path = panel.url?.path else { return }
                self.call("App.picked(\(js(path == home || path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path)))")
            }
        case "saveText": // you choose where it goes, and macOS asks before replacing a file
            let panel = NSSavePanel(), text = m["text"] as? String ?? ""
            panel.nameFieldStringValue = clean(m["name"] as? String ?? "", 80)
            panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
            let write = { (url: URL) in
                do { try Data(text.utf8).write(to: url, options: .atomic); self.call("App.said(\(js("Saved as " + url.lastPathComponent + ".")))") }
                catch { self.call("App.said(\(js("That file could not be saved. " + error.localizedDescription)))") }
            }
            #if SELFTEST
            write(URL(fileURLWithPath: "/private/tmp/orl-local").appendingPathComponent(panel.nameFieldStringValue))
            #else
            panel.beginSheetModal(for: window) { answer in if answer == .OK, let url = panel.url { write(url) } }
            #endif
        case "editProfiles":
            NSWorkspace.shared.open([support.appendingPathComponent("profiles.json")], withApplicationAt: URL(fileURLWithPath: "/System/Applications/TextEdit.app"), configuration: NSWorkspace.OpenConfiguration())
            call("App.said('Save the file, then quit and reopen the app.')")
        default: break
        }
    }

    /// Which setup's own folder a setup keeps its chats in. Empty means the usual one.
    func storeOf(_ id: String) -> String {
        let setup = ((readJSON("profiles.json") as? [[String: Any]]) ?? []).first { $0["id"] as? String == id }
        return setup?["store"] as? String ?? ((setup?["sharesChats"] as? Bool) == false ? id : "")
    }

    struct Launch { let folder, command, display, title, sid, profile: String; let args: [String] }

    /// Points Claude Code at a model app on this Mac. Given as settings, because an address in someone's own Claude settings
    /// file beats the usual variables, and the chat would quietly go there instead. Every helper uses the same model.
    func localSettings(_ server: String, _ wanted: String) -> (model: String, settings: [String: Any])? {
        guard let app = (factsNow(["local", "--only", server]) as? [[String: Any]])?.first, let name = app["name"] as? String, app["running"] as? Bool == true else {
            launchProblem = server == "lmstudio" ? "LM Studio is not answering. Open it, switch on its server (Developer, then Start server), and send your message again." : "Ollama is not running. Open it, then send your message again."
            return nil
        }
        let models = app["models"] as? [[String: Any]] ?? []
        guard let pick = wanted.isEmpty ? models.first : models.first(where: { $0["id"] as? String == wanted }), let model = pick["id"] as? String, let url = app["url"] as? String else {
            launchProblem = app["locked"] as? Bool == true ? "\(name) asks for a key. Switch off Require Authentication in its server settings, then send your message again."
                : models.isEmpty ? "\(name) has no models yet. Download one there, then send your message again." : "\(wanted) is no longer in \(name). Pick another model below the message box."
            return nil
        }
        let known = pick["memory"] as? Int ?? 0, room = known > 0 ? known : 64000 // the least both makers suggest for this kind of work
        var variables = ["ANTHROPIC_BASE_URL": url, "ANTHROPIC_AUTH_TOKEN": server, "ANTHROPIC_API_KEY": "", "CLAUDE_CODE_ATTRIBUTION_HEADER": "0",
                         "CLAUDE_CODE_MAX_CONTEXT_TOKENS": String(room), "CLAUDE_CODE_SUBAGENT_MODEL": model, "CLAUDE_CODE_SUBAGENT_MODEL_FORCE": "1"]
        for slot in ["OPUS", "SONNET", "HAIKU", "FABLE"] { variables["ANTHROPIC_DEFAULT_\(slot)_MODEL"] = model }
        return (model, ["env": variables])
    }

    /// Claude Code repeats "... output style is active" before every step, and each copy stays in the chat. Here the style and its
    /// reminder go into the starting instructions instead, so they are there once. nil leaves it to Claude Code.
    func styleFile(_ folder: String, _ command: String, _ note: String, _ words: String) -> String? {
        guard ["once", "never"].contains(note), !command.contains("system-prompt") else { return nil }
        let parts = command.split(separator: " "), setup = parts.first == "ccr" && parts.count > 1 ? String(parts[1]) : ""
        guard let style = factsNow(["style", "--folder", folder, "--setup", setup]) as? [String: Any], let name = style["name"] as? String, let text = style["text"] as? String else { return nil }
        let usual = "{style} output style is active. Remember to follow the specific guidelines for this style."
        let reminder = note == "never" ? "" : "\n\n" + (words.isEmpty ? usual : String(words.prefix(500))).replacingOccurrences(of: "{style}", with: name)
        let place = support.appendingPathComponent("styles"), file = place.appendingPathComponent(name.map { $0.isLetter || $0.isNumber || "-_".contains($0) ? String($0) : "-" }.joined().prefix(80) + ".txt")
        try? FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        guard (try? Data("# Output Style: \(name)\n\(text)\(reminder)\n".utf8).write(to: file, options: .atomic)) != nil else { return nil }
        return file.path
    }

    /// Turns a request from the screens into a command. Only a known setup, a real folder and a proper chat id get through.
    func launch(_ m: [String: Any]) -> Launch? {
        launchProblem = ""
        let profiles = (readJSON("profiles.json") as? [[String: Any]]) ?? []
        guard let id = m["profile"] as? String, let setup = profiles.first(where: { $0["id"] as? String == id }), let command = setup["command"] as? String else { return nil }
        let folder = expanded(m["folder"] as? String ?? "")
        guard clean(folder, 2000) == folder, isFolder(folder) else { return nil }
        let store = storeOf(id)
        var args: [String], sid: String
        if let old = m["resume"] as? String, isUUID(old) {
            sid = old
            // a chat saved in another setup's folder is opened from its file, as a copy, so the original is never touched
            if let saved = chatFile(old), saved.store != store { args = ["--resume", saved.path, "--fork-session"] }
            else { args = ["--resume", old] + (m["fork"] as? Bool == true ? ["--fork-session"] : []) }
        } else if let new = m["new"] as? String, isUUID(new) {
            sid = new
            args = ["--session-id", new]
            let name = clean(m["name"] as? String ?? "", 80)
            if !name.isEmpty { args += ["--name", name] }
        } else { return nil }
        if let mode = m["mode"] as? String, modes.contains(mode) { args += ["--permission-mode", mode] }
        var settings: [String: Any] = [:]
        if let server = setup["server"] as? String {
            guard let here = localSettings(server, m["model"] as? String ?? "") else { return nil }
            settings = here.settings
            args += ["--model", here.model]
        } else if let model = m["model"] as? String, isModel(model) { args += ["--model", model] }
        if let effort = m["effort"] as? String, efforts.contains(effort) { args += ["--effort", effort] }
        // how full a chat gets before it is compacted. Claude Code ignores sizes outside this range
        if let size = m["compact"] as? Int, (100_000...1_000_000).contains(size) { settings["autoCompactWindow"] = size }
        if let note = m["styleNote"] as? String, let file = styleFile(folder, command, note, m["styleText"] as? String ?? "") {
            settings["outputStyle"] = "default"
            args += ["--append-system-prompt-file", file]
        }
        // a side question: no tools, nothing saved, gone when its window closes
        if m["side"] as? Bool == true { args += ["--no-session-persistence", "--strict-mcp-config", "--tools", ""]; settings["disableAllHooks"] = true }
        if !settings.isEmpty { args += ["--settings", js(settings)] }
        let typed = command.replacingOccurrences(of: "\"$@\"", with: args.map(quoted).joined(separator: " "))
        return Launch(folder: folder, command: command, display: "cd \(quoted(folder)) && \(typed)", title: clean(m["title"] as? String ?? "", 140), sid: sid, profile: id, args: args)
    }

    func record(_ l: Launch, _ place: String) {
        let row: [String: Any] = ["ts": ISO8601DateFormatter().string(from: Date()), "command": redact(l.display), "sid": l.sid, "profile": l.profile, "where": place, "title": redact(l.title), "folder": l.folder]
        append(row)
    }

    func append(_ row: [String: Any]) {
        let file = support.appendingPathComponent("commands.jsonl")
        if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
        if let handle = try? FileHandle(forWritingTo: file) {
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: Data((js(row) + "\n").utf8))
            try? handle.close()
        }
    }

    func open(_ tab: String, _ m: [String: Any]) {
        guard !tab.isEmpty, terminals[tab] == nil, let l = launch(m) else {
            call("App.failed(\(js(tab)), \(js(launchProblem.isEmpty ? "That chat could not be opened. Check the folder still exists and the setup is in your setups file." : launchProblem)))")
            return
        }
        // your own shell runs the setup, so your own shortcuts and aliases work exactly as they do in iTerm
        let terminal = Terminal(argv: ["/bin/zsh", "-l", "-i", "-c", l.command, "cc"] + l.args, folder: l.folder, environment: environment(l.folder),
                                cols: m["cols"] as? Int ?? 100, rows: m["rows"] as? Int ?? 30,
                                output: { [weak self] data in self?.call("App.data(\(js(tab)),'\(data.base64EncodedString())')") },
                                ended: { [weak self] code in self?.call("App.ended(\(js(tab)),\(code))") })
        guard let terminal else { call("App.failed(\(js(tab)), 'The Mac would not start a new terminal.')"); return }
        terminals[tab] = terminal
        record(l, "app")
        call("App.started(\(js(tab)),\(js(redact(l.display))))")
    }

    /// The environment a chat runs in: yours, minus anything left over from another Claude session.
    func environment(_ folder: String) -> [String: String] {
        var variables = env.filter { !$0.key.hasPrefix("CLAUDE") && !$0.key.hasPrefix("ANTHROPIC") }
        variables.merge(["TERM": "xterm-256color", "COLORTERM": "truecolor", "LANG": "en_GB.UTF-8", "TERM_PROGRAM": "Orrelis", "PWD": folder]) { $1 }
        return variables
    }

    func startChat(_ tab: String, _ m: [String: Any]) {
        guard !tab.isEmpty, chats[tab] == nil, let l = launch(m) else {
            call("App.failed(\(js(tab)), \(js(launchProblem.isEmpty ? "That chat could not be started. Check the folder still exists and the setup is in your setups file." : launchProblem)))")
            return
        }
        let stream = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio"]
        // the callbacks only speak for the process they belong to, not one that has since replaced it
        var mine: Chat?
        mine = Chat(argv: ["/bin/zsh", "-l", "-i", "-c", l.command, "cc"] + stream + l.args, folder: l.folder, environment: environment(l.folder),
                    message: { [weak self] value in if let self, let current = mine, self.chats[tab] === current { self.call("App.chat(\(js(tab)),\(js(value)))") } },
                    ended: { [weak self] code, why in
                        let current = mine != nil && self?.chats[tab] === mine
                        mine = nil // lets the finished chat be freed
                        guard let self, current else { return }
                        self.chats[tab] = nil
                        self.call("App.ended(\(js(tab)),\(code),\(js(redact(why))))")
                    })
        guard let chat = mine else { call("App.failed(\(js(tab)), 'The Mac would not start Claude.')"); return }
        chat.sid = l.sid
        chat.title = l.title
        chats[tab] = chat
        chat.control(["subtype": "initialize"])
        if m["side"] as? Bool != true {
            if m["ultracode"] as? Bool == true { chat.control(["subtype": "apply_flag_settings", "settings": ["ultracode": true]]) }
            chat.control(["subtype": "get_usage"]) // plan limits, and what this chat had cost before today's messages
            chat.control(["subtype": "get_context_usage"]) // how full the chat is; answered on this Mac, no request to the model
            record(l, "app")
        }
        call("App.started(\(js(tab)),\(js(redact(l.display))))")
    }

    /// Change a running chat: permissions, model, effort, ultracode, or ask for its usage.
    func tune(_ tab: String, _ m: [String: Any]) {
        guard let chat = chats[tab] else { return }
        if let mode = m["mode"] as? String, modes.contains(mode) { chat.control(["subtype": "set_permission_mode", "mode": mode]) }
        if let model = m["model"] as? String, isModel(model) { chat.control(["subtype": "set_model", "model": model]) }
        var settings: [String: Any] = [:]
        if let effort = m["effort"] as? String, efforts.contains(effort) { settings["effortLevel"] = effort }
        if let on = m["ultracode"] as? Bool { settings["ultracode"] = on }
        if !settings.isEmpty { chat.control(["subtype": "apply_flag_settings", "settings": settings]) }
        if m["usage"] as? Bool == true { chat.control(["subtype": "get_usage"]) }
        if m["context"] as? Bool == true || m["model"] != nil { chat.control(["subtype": "get_context_usage"]) }
    }

    /// Adds a side question and its answer to memory.md in the chat's folder. Only ever adds to the end.
    func remember(_ m: [String: Any]) {
        let folder = expanded(m["folder"] as? String ?? "")
        guard isFolder(folder), let question = m["q"] as? String, let answer = m["a"] as? String else { return }
        let file = URL(fileURLWithPath: folder).appendingPathComponent("memory.md"), first = m["first"] as? Bool == true
        var text = ""
        if first {
            let stamp = DateFormatter()
            stamp.locale = Locale(identifier: "en_GB")
            stamp.dateFormat = "d MMM yyyy, HH:mm"
            text = "\n## Side chat (/btw), \(stamp.string(from: Date())): \(clean(m["title"] as? String ?? "", 100))\n"
        }
        text += "\n**You:** \(question.prefix(4000))\n\n**Claude:** \(answer.prefix(8000))\n"
        if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: Data("# Memory\n".utf8)) }
        do {
            let handle = try FileHandle(forWritingTo: file)
            try handle.seekToEnd()
            try handle.write(contentsOf: Data(redact(text).utf8))
            try handle.close()
            if first { call("App.said('Noted in memory.md in this folder.')") }
        } catch { call("App.said('Could not write to memory.md in that folder.')") }
    }

    func say(_ tab: String, _ m: [String: Any]) {
        guard let chat = chats[tab], let texts = m["texts"] as? [String], !texts.isEmpty else { return }
        let pictures = (m["pictures"] as? [String] ?? []).prefix(20).compactMap(imageBlock)
        var message: [String: Any] = ["type": "user", "session_id": "", "parent_tool_use_id": NSNull(), "message": ["role": "user", "content": pictures + texts.map { ["type": "text", "text": $0] }]]
        if let id = m["uuid"] as? String, isUUID(id) { message["uuid"] = id } // Claude Code then says when it takes this one
        chat.send(message)
        if let typed = texts.last(where: { !$0.hasPrefix("<picture-note>") }), typed.hasPrefix("/") { note(typed, m, "slash") }
    }

    /// `!` in a chat: runs exactly what you typed, in that chat's folder, with your own shell.
    func shell(_ tab: String, _ m: [String: Any]) {
        guard let command = m["command"] as? String, !command.isEmpty, let n = m["n"] as? String else { return }
        var folder = m["folder"] as? String ?? ""
        if folder == "~" || folder.hasPrefix("~/") { folder = home + folder.dropFirst() }
        note(command, m, "typed")
        DispatchQueue.global(qos: .userInitiated).async {
            let marker = "__command_centre__"
            let result = run("/bin/zsh", ["-l", "-i", "-c", "print -u2 -- \(marker); eval \"$1\"", "cc", command], folder: folder, limit: 120)
            let printed = String(decoding: result.out, as: UTF8.self), errors = result.err.components(separatedBy: marker + "\n").last ?? ""
            let output = redact(String((printed + errors).suffix(20000)))
            DispatchQueue.main.async { self.call("App.shell(\(js(tab)),\(js(n)),\(js(output)),\(result.status))") }
        }
    }

    /// Keep what you typed yourself in the list of commands.
    func note(_ text: String, _ m: [String: Any], _ place: String) {
        append(["ts": ISO8601DateFormatter().string(from: Date()), "command": redact(place == "typed" ? "! " + text : text), "sid": m["sid"] as? String ?? "",
                "profile": "", "where": place, "title": redact(clean(m["title"] as? String ?? "", 140))])
    }

    func openInITerm(_ m: [String: Any]) {
        guard let l = launch(m) else { return call("App.failed('', \(js(launchProblem.isEmpty ? "That chat could not be opened in iTerm." : launchProblem)))") }
        let script = ["on run argv", "tell application \"iTerm\"", "activate", "set w to (create window with default profile)",
                      "tell current session of w to write text (item 1 of argv)", "end tell", "end run"]
        record(l, "iterm")
        #if SELFTEST
        call("window.ITERM=\(js(l.display))") // tests never open a real iTerm window
        #else
        DispatchQueue.global(qos: .userInitiated).async {
            let result = run("/usr/bin/osascript", script.flatMap { ["-e", $0] } + [l.display])
            if result.status != 0 {
                DispatchQueue.main.async { self.call("App.said(\(js(result.err.contains("-1743") ? "macOS blocked it. Allow this app to control iTerm in System Settings, Privacy & Security, Automation." : "iTerm did not open. " + clean(result.err, 160))))") }
            }
        }
        #endif
    }

    func save(_ m: [String: Any]) {
        guard let key = m["key"] as? String, let text = m["value"] as? String, text.utf8.count < 2_000_000,
              let value = try? JSONSerialization.jsonObject(with: Data(text.utf8), options: .fragmentsAllowed) else { return }
        if key == "pinned", let list = value as? [String] { sharePins(list) }
        if key == "topPins", let list = value as? [String] { shareTopPins(list) }
        if key == "phonePins", let now = value as? [String: Any] { sharePhonePins(now) }
        var state = readJSON(stateFile) as? [String: Any] ?? [:]
        state[key] = value
        let file = support.appendingPathComponent(stateFile), backup = support.appendingPathComponent(stateFile + ".bak")
        if FileManager.default.fileExists(atPath: file.path) {
            try? FileManager.default.removeItem(at: backup)
            try? FileManager.default.copyItem(at: file, to: backup)
        }
        try? Data(js(state).utf8).write(to: file, options: .atomic)
    }

    // closing

    func windowShouldClose(_ sender: NSWindow) -> Bool { NSApp.terminate(nil); return false }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let open = terminals.values.filter { $0.running }
        let talking = chats.values.filter { $0.running }
        #if !SELFTEST
        if !open.isEmpty {
            // idle chat screens are simply closed; only live terminals need a warning
            let alert = NSAlert()
            alert.messageText = open.count == 1 ? "1 chat is still open" : "\(open.count) chats are still open"
            alert.informativeText = "Quitting closes them. They are saved and you can reopen them."
            alert.addButton(withTitle: "Quit")
            alert.addButton(withTitle: "Cancel")
            if alert.runModal() != .alertFirstButtonReturn { return .terminateCancel }
        }
        #endif
        if pane != nil { hidePane() } // so the widened size is not what opens next time
        signIn?.terminate()
        if open.isEmpty && talking.isEmpty { return .terminateNow }
        open.forEach { $0.stop() }
        talking.forEach { $0.stop() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.6) { NSApp.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }

    // menus (copy and paste only work in the window if these exist)

    /// The right-click menu on the app's Dock icon.
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()
        let item = NSMenuItem(title: "New Window", action: #selector(newWindowFromDock), keyEquivalent: "")
        item.target = self
        menu.addItem(item)
        return menu
    }

    @objc func newWindowFromDock() { newWindow() }

    @objc func openSettings() { call("Settings.open()") }
    @objc func checkUpdates() { call("Settings.open('updates')"); updater.check() }

    @objc func closeTab() {
        if let pane, let focus = window.firstResponder as? NSView, focus.isDescendant(of: pane) { hidePane() } else { call("App.closeActive()") }
    }

    func menus() {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [(String, Selector?, String)]) {
            let holder = NSMenuItem(), sub = NSMenu(title: title)
            for (name, action, key) in items {
                if name == "-" { sub.addItem(.separator()); continue }
                let item = NSMenuItem(title: name, action: action, keyEquivalent: key)
                if action == #selector(closeTab) || action == #selector(openSettings) || action == #selector(checkUpdates) { item.target = self }
                sub.addItem(item)
            }
            holder.submenu = sub
            bar.addItem(holder)
        }
        menu("Orrelis", [("Settings…", #selector(openSettings), ","), ("Check for Updates…", #selector(checkUpdates), ""), ("-", nil, ""), ("Hide Orrelis", #selector(NSApplication.hide(_:)), "h"), ("-", nil, ""), ("Quit Orrelis", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [("Undo", Selector(("undo:")), "z"), ("Redo", Selector(("redo:")), "Z"), ("-", nil, ""), ("Cut", #selector(NSText.cut(_:)), "x"),
                      ("Copy", #selector(NSText.copy(_:)), "c"), ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("View", ["Graph", "Grid", "Approvals", "Commands", "Chats"].enumerated().map { ($1, #selector(showTab(_:)), String($0 + 1)) })
        for (i, item) in (bar.items.last?.submenu?.items ?? []).enumerated() { item.tag = i + 1; item.target = self }
        menu("Window", [("Close Chat Tab", #selector(closeTab), "w"), ("Minimise", #selector(NSWindow.performMiniaturize(_:)), "m"), ("Zoom", #selector(NSWindow.performZoom(_:)), "")])
        NSApp.mainMenu = bar
    }

    #if SELFTEST
    var tested = false
    /// Test builds only: run a script inside the real window, print its answer, save a picture, quit.
    func selfTest() {
        if tested { return }
        tested = true
        let script = (try? String(contentsOfFile: env["CC_SELFTEST"]!, encoding: .utf8)) ?? "return 'no script'"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            self.web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let value): print("RESULT \(js(value))")
                case .failure(let error): print("FAILED \(error)")
                }
                self.web.takeSnapshot(with: nil) { image, _ in
                    if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                        try? png.write(to: URL(fileURLWithPath: env["CC_SHOT"]!))
                    }
                    print("PANE \(self.pane?.web.url?.absoluteString ?? "none")")
                    print("SIDES panel x \(Int(self.pane?.frame.minX ?? -1)) w \(Int(self.pane?.frame.width ?? 0)), chats x \(Int(self.web.frame.minX)) w \(Int(self.web.frame.width)), window w \(Int(self.window.frame.width))")
                    let finish = { fflush(stdout); NSApp.terminate(nil) }
                    guard let beside = self.pane else { return finish() }
                    beside.web.takeSnapshot(with: nil) { picture, _ in
                        if let tiff = picture?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                            try? png.write(to: URL(fileURLWithPath: env["CC_SHOT"]! + ".pane.png"))
                        }
                        beside.close()
                        print("CLOSED \(self.pane == nil) chats width \(Int(self.web.frame.width)), window \(Int(self.window.frame.width))")
                        finish()
                    }
                }
            }
        }
    }
    #endif
}

signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
let controller = Controller()
app.delegate = controller
app.setActivationPolicy(.regular)
app.run()
