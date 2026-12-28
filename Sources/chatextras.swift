// Photos and files in chats, renaming a chat, finding the browser tab it uses, and signing in to Claude.
import Cocoa
import ImageIO
import WebKit

// MARK: - photos and files

/// Files dropped on the window are handed over with their real location, which a web page is never told.
final class DropWeb: WKWebView {
    var hovering: (Bool) -> Void = { _ in }
    var dropped: (NSPasteboard) -> Void = { _ in }
    private func wants(_ info: NSDraggingInfo) -> Bool { !fileURLs(info.draggingPasteboard).isEmpty || pictureData(info.draggingPasteboard) != nil }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard wants(sender) else { return super.draggingEntered(sender) }
        hovering(true)
        return .copy
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { wants(sender) ? .copy : super.draggingUpdated(sender) }
    override func draggingExited(_ sender: NSDraggingInfo?) { hovering(false); super.draggingExited(sender) }
    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool { wants(sender) || super.prepareForDragOperation(sender) }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        hovering(false)
        guard wants(sender) else { return super.performDragOperation(sender) }
        dropped(sender.draggingPasteboard)
        return true
    }
    override func concludeDragOperation(_ sender: NSDraggingInfo?) { if let sender, !wants(sender) { super.concludeDragOperation(sender) } }
}

func fileURLs(_ board: NSPasteboard) -> [URL] {
    (board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []).map { ($0 as NSURL).filePathURL ?? $0 }
}
/// A copied picture that is not a file, such as a screenshot, as PNG.
func pictureData(_ board: NSPasteboard) -> Data? {
    if let png = board.data(forType: .png) { return png }
    return board.data(forType: .tiff).flatMap { NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:]) }
}
/// A smaller copy of a picture held in memory; the file itself is only read.
func shrunk(_ path: String, _ size: Int) -> CGImage? {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
    return CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: size] as [CFString: Any] as CFDictionary)
}
func encoded(_ image: CGImage) -> (type: String, data: Data)? {
    let solid = [.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo)
    return NSBitmapImageRep(cgImage: image).representation(using: solid ? .jpeg : .png, properties: solid ? [.compressionFactor: 0.85] : [:]).map { (solid ? "image/jpeg" : "image/png", $0) }
}

extension Controller {
    /// Pasted screenshots have no file of their own, so they are kept here.
    var pastedFolder: URL { support.appendingPathComponent("Pasted pictures") }

    func watchDrops(_ web: DropWeb) {
        web.hovering = { [weak self] on in self?.call("App.dropping(\(on))") }
        web.dropped = { [weak self] board in self?.attach(board) }
    }

    /// Hands files or a copied picture to the open chat. Files stay where they are; only their location is passed on.
    func attach(_ board: NSPasteboard) {
        var paths = fileURLs(board).map(\.path)
        // the little preview after a screenshot lives in a temporary folder that macOS empties, so that one is kept
        paths = paths.map { $0.contains("/TemporaryItems/") || $0.hasPrefix(NSTemporaryDirectory()) ? keep(try? Data(contentsOf: URL(fileURLWithPath: $0)), ($0 as NSString).pathExtension) ?? $0 : $0 }
        if paths.isEmpty {
            if let text = board.string(forType: .string), !text.isEmpty { return call("App.pasteText(\(js(text)))") }
            guard let saved = keep(pictureData(board), "png") else { return call("App.said('That could not be added.')") }
            paths = [saved]
        }
        paths = paths.filter { clean($0, 4000) == $0 }
        call("App.attach(\(js(Array(paths.prefix(20)))))")
    }
    private func keep(_ data: Data?, _ ending: String) -> String? {
        guard let data else { return nil }
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_GB")
        stamp.dateFormat = "yyyy-MM-dd HH.mm.ss.SSS"
        let file = pastedFolder.appendingPathComponent("Picture \(stamp.string(from: Date())).\(isWord(ending) ? ending : "png")")
        try? FileManager.default.createDirectory(at: pastedFolder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return (try? data.write(to: file, options: .withoutOverwriting)) == nil ? nil : file.path
    }

    /// What a file looks like in the chat: a small picture if it is one, and whether it is still there.
    func preview(_ path: String) {
        DispatchQueue.global(qos: .userInitiated).async {
            var folder: ObjCBool = false
            let there = path.hasPrefix("/") && FileManager.default.fileExists(atPath: path, isDirectory: &folder)
            let picture = there && !folder.boolValue ? shrunk(path, 640).flatMap(encoded) : nil
            let reply: [String: Any] = ["there": there, "folder": folder.boolValue, "src": picture.map { "data:\($0.type);base64," + $0.data.base64EncodedString() } ?? ""]
            DispatchQueue.main.async { self.call("ChatView.preview(\(js(path)),\(js(reply)))") }
        }
    }

    /// A picture in the form Claude accepts: untouched if it is small enough, otherwise a smaller copy.
    func imageBlock(_ path: String) -> [String: Any]? {
        guard path.hasPrefix("/"), let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), CGImageSourceGetCount(source) > 0 else { return nil }
        let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let longest = max(facts?[kCGImagePropertyPixelWidth] as? Int ?? 9999, facts?[kCGImagePropertyPixelHeight] as? Int ?? 9999)
        let types = ["public.png": "image/png", "public.jpeg": "image/jpeg", "com.compuserve.gif": "image/gif", "org.webmproject.webp": "image/webp"]
        var chosen: (type: String, data: Data)?
        if longest <= 2000, let type = types[CGImageSourceGetType(source) as String? ?? ""], let data = try? Data(contentsOf: URL(fileURLWithPath: path)), data.count < 3_500_000 { chosen = (type, data) }
        for size in [2000, 1200, 800] where chosen == nil { chosen = shrunk(path, size).flatMap(encoded).flatMap { $0.data.count < 3_500_000 ? $0 : nil } }
        return chosen.map { ["type": "image", "source": ["type": "base64", "media_type": $0.type, "data": $0.data.base64EncodedString()]] }
    }

    // MARK: - renaming a chat

    /// Gives the chat its new name in Claude Code itself, the way /rename does: one line added to the end of its file.
    /// A fork is a real chat from the start: a copy with its own id and name, kept where the chosen setup looks for its chats.
    func fork(_ m: [String: Any]) {
        guard let sid = m["sid"] as? String, isUUID(sid), let to = m["to"] as? String, isUUID(to) else { return }
        let name = clean(m["name"] as? String ?? "", 120).trimmingCharacters(in: .whitespaces), store = storeOf(m["profile"] as? String ?? "")
        DispatchQueue.global(qos: .userInitiated).async {
            var made = false
            if let from = chatFile(sid), !name.isEmpty, store.isEmpty || isWord(store) {
                let folder = URL(fileURLWithPath: from.path).deletingLastPathComponent()
                let root = store == from.store ? folder.deletingLastPathComponent().path : store.isEmpty ? home + "/.claude/projects" : "\(home)/.claude-code-router/profiles/\(store)/claude/projects"
                made = (facts(["fork", "--from", from.path, "--to", "\(root)/\(folder.lastPathComponent)/\(to).jsonl", "--name", name]) as? [String: Any])?["ok"] as? Bool == true
            }
            DispatchQueue.main.async { self.call("App.forked(\(js(to)),\(made))"); if made { self.rescan() } }
        }
    }

    func rename(_ sid: String, _ wanted: String) {
        let name = clean(wanted, 120).trimmingCharacters(in: .whitespaces)
        guard isUUID(sid), !name.isEmpty else { return }
        let running = chats.values.filter { $0.sid == sid && $0.running }
        running.forEach { $0.control(["subtype": "rename_session", "title": name]) }
        var saved = false
        if let file = chatFile(sid)?.path, let old = FileHandle(forReadingAtPath: file) {
            let size = (try? old.seekToEnd()) ?? 0
            if size > 0 { try? old.seek(toOffset: size - 1) }
            let whole = size == 0 || (try? old.read(upToCount: 1)) == Data([10])
            try? old.close()
            let line = Data(((whole ? "" : "\n") + js(["type": "custom-title", "customTitle": name, "sessionId": sid]) + "\n").utf8)
            let handle = Darwin.open(file, O_WRONLY | O_APPEND) // one write at the very end, safe beside a running chat
            if handle >= 0 {
                saved = line.withUnsafeBytes { Darwin.write(handle, $0.baseAddress, line.count) } == line.count
                Darwin.close(handle)
            }
        }
        guard saved || !running.isEmpty else { return call("App.said('This chat has no saved file yet. Rename it after its first reply.')") }
        call("App.renamed(\(js(sid)),\(js(name)))")
    }

    // MARK: - the browser tab a chat is using

    /// Brings the tab to the front in Google Chrome: by its number if known, otherwise by its address.
    func showTab(_ id: String, _ page: String) {
        let script = """
        on run argv
        if application "Google Chrome" is not running then return "closed"
        with timeout of 60 seconds
        tell application "Google Chrome"
        repeat with pass from 1 to 2
        set wanted to item pass of argv
        if wanted is not "" then
        repeat with w in windows
        if pass is 1 then
        set found to id of tabs of w
        else
        set found to URL of tabs of w
        end if
        repeat with i from 1 to count of found
        set here to (item i of found) as text
        if (pass is 1 and here is wanted) or (pass is 2 and here starts with wanted) then
        set active tab index of w to i
        set index of w to 1
        activate
        return "ok"
        end if
        end repeat
        end repeat
        end if
        end repeat
        end tell
        end timeout
        return "closed"
        end run
        """
        DispatchQueue.global(qos: .userInitiated).async {
            let result = run("/usr/bin/osascript", ["-e", script, clean(id, 20), clean(page, 2000)], limit: 70)
            let answer = String(decoding: result.out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            if answer == "ok" { return }
            let blocked = result.err.contains("-1743") || result.err.contains("-1712")
            let text = answer == "closed" ? "That tab is no longer open in Google Chrome."
                : blocked ? "macOS has not allowed this yet. Turn on Google Chrome for this app in System Settings, Privacy & Security, Automation, then click again."
                : "Chrome did not answer. " + clean(result.err, 160)
            DispatchQueue.main.async { self.call("App.said(\(js(text)))") }
        }
    }

    // MARK: - signing in to Claude

    private func claudeTask(_ args: [String]) -> Process {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: realClaude)
        task.arguments = args
        var clear = env.filter { !$0.key.hasPrefix("CLAUDE") && !$0.key.hasPrefix("ANTHROPIC") }
        clear["PATH"] = (realClaude as NSString).deletingLastPathComponent + ":/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        task.environment = clear
        return task
    }

    /// Asks Claude Code whether you are signed in. Your email address and account numbers are not passed on.
    func account() {
        DispatchQueue.global(qos: .userInitiated).async {
            var shown: [String: Any] = ["found": !realClaude.isEmpty]
            if !realClaude.isEmpty {
                let task = self.claudeTask(["auth", "status"]), out = Pipe()
                task.standardOutput = out
                task.standardError = FileHandle.nullDevice
                task.standardInput = FileHandle.nullDevice
                if (try? task.run()) != nil {
                    DispatchQueue.global().asyncAfter(deadline: .now() + 20) { if task.isRunning { task.terminate() } }
                    let facts = (try? JSONSerialization.jsonObject(with: out.fileHandleForReading.readDataToEndOfFile())) as? [String: Any]
                    for key in ["loggedIn", "subscriptionType", "loginExpiresAt"] { if let value = facts?[key] { shown[key] = value } }
                }
            }
            DispatchQueue.main.async { self.call("Settings.account(\(js(shown)))") }
        }
    }

    /// Claude Code's own sign-in: it opens your browser and saves the result itself. Nothing it prints is kept or shown.
    func signInToClaude() {
        guard signIn == nil else { return call("App.said('The sign-in page is already open in your browser.')") }
        guard !realClaude.isEmpty else { return call("App.said('Claude Code was not found on this Mac.')") }
        let task = claudeTask(["auth", "login", "--claudeai"]), out = Pipe(), hold = Pipe()
        task.standardOutput = out
        task.standardError = out
        task.standardInput = hold // left open: it stops if its input closes
        out.fileHandleForReading.readabilityHandler = { if $0.availableData.isEmpty { $0.readabilityHandler = nil } }
        task.terminationHandler = { [weak self] done in
            DispatchQueue.main.async {
                guard let self, self.signIn === done else { return }
                self.signIn = nil
                _ = hold
                self.call("Settings.signedIn(\(done.terminationStatus == 0))")
                self.account()
            }
        }
        do { try task.run() } catch { return call("App.said('The sign-in could not be started.')") }
        signIn = task
        call("Settings.signingIn()")
        DispatchQueue.main.asyncAfter(deadline: .now() + 600) { [weak self] in if self?.signIn === task { task.terminate() } }
    }
    func cancelSignIn() {
        guard let task = signIn else { return }
        signIn = nil
        task.terminate()
        call("Settings.signedIn(null)")
        account()
    }
}

#if SELFTEST
/// Test builds only: a pretend drag, so the real drop path runs without touching the clipboard or the mouse.
final class PretendDrag: NSObject, NSDraggingInfo {
    let draggingPasteboard = NSPasteboard.withUniqueName()
    var draggingDestinationWindow: NSWindow?, draggingSourceOperationMask: NSDragOperation = .copy, draggingLocation = NSPoint.zero, draggedImageLocation = NSPoint.zero
    var draggedImage: NSImage?, draggingSource: Any?, draggingSequenceNumber = 1, draggingFormation: NSDraggingFormation = .default
    var animatesToDestination = false, numberOfValidItemsForDrop = 1, springLoadingHighlight: NSSpringLoadingHighlight = .none
    func slideDraggedImage(to screenPoint: NSPoint) {}
    func enumerateDraggingItems(options: NSDraggingItemEnumerationOptions, for view: NSView?, classes: [AnyClass], searchOptions: [NSPasteboard.ReadingOptionKey: Any], using block: @escaping (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
    func resetSpringLoading() {}
}
extension Controller {
    func pretendDrop(_ m: [String: Any]) {
        let drag = PretendDrag()
        if let paths = m["paths"] as? [String] { drag.draggingPasteboard.writeObjects(paths.map { URL(fileURLWithPath: $0) as NSURL }) }
        else { drag.draggingPasteboard.setData(try? Data(contentsOf: URL(fileURLWithPath: m["picture"] as? String ?? "")), forType: .png) }
        let taken = web.draggingEntered(drag) == .copy && web.prepareForDragOperation(drag) && web.performDragOperation(drag)
        web.concludeDragOperation(drag)
        call("window.DROPPED=\(taken)")
        drag.draggingPasteboard.releaseGlobally()
    }
}
#endif
