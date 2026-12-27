import AppKit
import Darwin

// Real folders: add, rename, relink and delete. Every change is checked here, on the Mac side, whatever the page asked for.
// Chat files are never touched. folders.json only notes where a folder went, and scan.py shows its chats in the new place.

private var folderBack: (label: String, undo: () -> String?)? // puts the last change made in this window back

/// A folder's own path, with no "..", no doubled slashes and nothing hidden in it. nil if it is not a plain path.
private func plainPath(_ shown: String) -> String? {
    let path = expanded(shown)
    guard path.hasPrefix("/"), clean(path, 2000) == path, !path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }) else { return nil }
    return "/" + path.split(separator: "/").joined(separator: "/")
}
private func shownPath(_ path: String) -> String { path == home || path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path }
private func inside(_ path: String, _ top: String) -> Bool { path == top || path.hasPrefix(top + "/") }
private func realPath(_ path: String) -> String { realpath(path, nil).map { p in defer { free(p) }; return String(cString: p) } ?? path }
private func leaf(_ path: String) -> String { (path as NSString).lastPathComponent }
private func parent(_ path: String) -> String { (path as NSString).deletingLastPathComponent }

/// Folders of your own. Everything the Mac or another app relies on is left out. `change` is false when only adding something inside.
/// Checked twice, as written and with every shortcut in it followed, so a link cannot lead somewhere it should not.
private func yours(_ path: String, change: Bool) -> Bool {
    allowed(path, home, change) && allowed(change ? (realPath(parent(path)) as NSString).appendingPathComponent(leaf(path)) : realPath(path), realPath(home), change)
}
private func allowed(_ path: String, _ home: String, _ change: Bool) -> Bool {
    let low = path.lowercased(), base = home.lowercased()
    if inside(base, low) { return !change && low == base }
    let parts: [Substring]
    if low.hasPrefix(base + "/") {
        parts = low.dropFirst(base.count).split(separator: "/")
        if parts[0] == "library" {
            let cloud = low.hasPrefix(base + "/library/mobile documents/com~apple~clouddocs/") || low.hasPrefix(base + "/library/cloudstorage/") && parts.count > 3
            if !cloud { return false }
        }
        if change, parts.count == 1, ["desktop", "documents", "downloads", "movies", "music", "pictures", "public", "applications", "sites"].contains(parts[0]) { return false }
    } else if low.hasPrefix("/users/shared/") {
        parts = low.dropFirst(14).split(separator: "/")
    } else if low.hasPrefix("/volumes/") {
        parts = low.dropFirst(9).split(separator: "/")
        if parts.count < (change ? 2 : 1) { return false }
    } else { return !change && low == "/users/shared" }
    return !parts.contains { $0.hasPrefix(".") }
}

private func isThere(_ path: String) -> Bool { var s = stat(); return lstat(path, &s) == 0 }

/// The first program working inside a folder, if any. Idle Terminal windows do not count.
private func working(in folder: String) -> String? {
    let top = realPath(folder)
    var pids = [pid_t](repeating: 0, count: 8192)
    let bytes = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
    var other: String?
    for pid in pids.prefix(max(0, Int(bytes))) where pid > 0 && pid != getpid() {
        var info = proc_vnodepathinfo()
        let size = Int32(MemoryLayout<proc_vnodepathinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &info, size) == size else { continue }
        let at = withUnsafeBytes(of: &info.pvi_cdir.vip_path) { String(cString: $0.bindMemory(to: CChar.self).baseAddress!) }
        guard inside(at, top) else { continue }
        var raw = [CChar](repeating: 0, count: 256)
        proc_name(pid, &raw, 256)
        let name = String(cString: raw)
        if name.lowercased().hasPrefix("claude") { return "claude" }
        if ["zsh", "bash", "sh", "fish", "login", "mdworker_shared", "mds"].contains(name) { continue }
        other = other ?? name
    }
    return other
}

private func inUse(_ path: String) -> String? {
    guard let who = working(in: path) else { return nil }
    return who == "claude" ? "A Claude chat is still running in this folder. Close that chat first, then try again." : "“\(clean(who, 60))” is still working in this folder. Quit it first, then try again."
}

/// Gives a folder a new path without ever landing on something that is already there. Returns what went wrong, or nil.
private func shift(_ from: String, _ to: String) -> String? {
    var a = stat(), b = stat()
    guard lstat(from, &a) == 0 else { return "That folder is not there any more." }
    var result: Int32
    if lstat(to, &b) == 0 {
        // the same folder under another spelling, such as "work" to "Work"
        guard a.st_ino == b.st_ino, a.st_dev == b.st_dev, from.lowercased() == to.lowercased() || from.precomposedStringWithCanonicalMapping.lowercased() == to.precomposedStringWithCanonicalMapping.lowercased() else {
            return "There is already something called “\(leaf(to))” there."
        }
        result = rename(from, to)
    } else {
        result = renamex_np(from, to, UInt32(RENAME_EXCL))
        if result != 0, errno == ENOTSUP { result = rename(from, to) } // a disk without that check; the line above has just looked
    }
    if result == 0 { return nil }
    switch errno {
    case EEXIST, ENOTEMPTY: return "There is already something called “\(leaf(to))” there."
    case EPERM, EACCES, EROFS: return "The Mac did not allow it. You may not have permission to change that folder."
    default: return "The Mac could not do it: \(String(cString: strerror(errno)))."
    }
}

/// Where folders went, and the folders you added that have no chats yet.
private struct Log {
    var moves: [[String: Any]], added: [String]
    init?() {
        let file = support.appendingPathComponent("folders.json")
        if !FileManager.default.fileExists(atPath: file.path) { moves = []; added = []; return }
        guard let all = readJSON("folders.json") as? [String: Any] else { return nil } // damaged: better to stop than to lose it
        moves = all["moves"] as? [[String: Any]] ?? []
        added = all["added"] as? [String] ?? []
    }
    func save() -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: ["moves": moves, "added": added], options: [.prettyPrinted, .withoutEscapingSlashes]) else { return false }
        return (try? data.write(to: support.appendingPathComponent("folders.json"), options: .atomic)) != nil
    }
    mutating func went(_ from: String, _ to: String, since: Double = 0) {
        moves.append(["from": from, "to": to, "at": Date().timeIntervalSince1970, "since": since])
        carry(from, to)
    }
    mutating func carry(_ from: String, _ to: String) {
        added = added.map { inside($0, from) ? to + $0.dropFirst(from.count) : $0 }
    }
    mutating func add(_ path: String) { if !added.contains(path) { added.append(path) } }
}
private let noLog = "Orrelis could not save its own note of the change, so nothing was changed."

/// Claude keeps a folder's memory under the folder's path. Copies it to the new path when there is none there yet; the first one stays.
private func carryMemory(_ from: String, _ to: String, _ chats: [String]) {
    func code(_ path: String) -> String { String(path.utf16.map { u in (48...57).contains(u) || (65...90).contains(u) || (97...122).contains(u) ? Character(UnicodeScalar(UInt8(u))) : "-" }) }
    let files = FileManager.default, profiles = home + "/.claude-code-router/profiles"
    #if SELFTEST
    var roots = [env["CC_PROJECTS"] ?? home + "/.claude/projects"]
    #else
    var roots = [home + "/.claude/projects"]
    #endif
    roots += ((try? files.contentsOfDirectory(atPath: profiles)) ?? []).map { "\(profiles)/\($0)/claude/projects" }.filter { (try? files.destinationOfSymbolicLink(atPath: $0)) == nil }
    var all: Set<String> = [from]
    for chat in chats { var at = chat; while at.count > from.count, inside(at, from) { all.insert(at); at = parent(at) } }
    for old in all {
        let new = to + old.dropFirst(from.count)
        if old.count > 190 || new.count > 190 || code(old) == code(new) { continue } // Claude shortens longer ones its own way
        for root in roots {
            let a = "\(root)/\(code(old))/memory", b = "\(root)/\(code(new))/memory"
            guard let have = try? files.contentsOfDirectory(atPath: a), !have.isEmpty else { continue }
            if let there = try? files.contentsOfDirectory(atPath: b) { if !there.isEmpty { continue } } else { try? files.createDirectory(atPath: b, withIntermediateDirectories: true) }
            for name in have { try? files.copyItem(atPath: a + "/" + name, toPath: b + "/" + name) }
        }
    }
}

private func badName(_ name: String, was: String = "") -> String? {
    if name.isEmpty { return "Give the folder a name." }
    if name.hasPrefix(".") { return "A name cannot start with a dot, or the Mac would hide the folder." }
    if name.contains("/") || name.contains(":") && !was.contains(":") { return "A name cannot contain / or :" }
    if name.utf8.count > 240 || clean(name, 300) != name { return "That name is too long, or has characters a folder cannot have." }
    return nil
}

extension Controller {
    /// What the pop-up needs to know about a folder before you decide.
    func lookFolder(_ m: [String: Any]) {
        let what = m["do"] as? String ?? "", asked = m["path"] as? String ?? ""
        guard let path = plainPath(asked) else { return }
        DispatchQueue.global(qos: .userInitiated).async {
            let files = FileManager.default, there = isFolder(path)
            var info: [String: Any] = ["do": what, "path": asked, "there": there, "link": (try? files.destinationOfSymbolicLink(atPath: path)) != nil]
            if there {
                info["items"] = ((try? files.contentsOfDirectory(atPath: path)) ?? []).filter { $0 != ".DS_Store" }.count
                var up = path
                while up.count > 1 { if files.fileExists(atPath: up + "/.stfolder") { info["synced"] = true }; up = parent(up) }
                if path.contains("/Library/CloudStorage/") || path.contains("/Library/Mobile Documents/") { info["synced"] = true }
            }
            if what != "relink" {
                if !there { info["no"] = "This folder is not on the Mac any more. Use Relink to show Orrelis where it is now." }
                else if !yours(path, change: what != "add") { info["no"] = what == "add" ? "Orrelis does not add folders there. Choose somewhere in your own files." : "Your Mac or another app relies on this folder, so Orrelis leaves it alone." }
                else if what != "add" { info["no"] = inUse(path) }
            }
            DispatchQueue.main.async { self.call("Folders.ready(\(js(info)))") }
        }
    }

    /// The Mac's own folder chooser.
    func pickFolder(_ m: [String: Any]) {
        let panel = NSOpenPanel(), start = plainPath(m["from"] as? String ?? "") ?? home + "/Documents"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "Choose"
        panel.message = clean(m["say"] as? String ?? "", 200)
        panel.directoryURL = URL(fileURLWithPath: isFolder(start) ? start : home + "/Documents")
        panel.beginSheetModal(for: window) { answer in
            if answer == .OK, let path = panel.url?.path { self.call("Folders.picked(\(js(shownPath(path))))") }
        }
    }

    func changeFolder(_ m: [String: Any]) {
        let what = m["do"] as? String ?? ""
        let chats = (m["chats"] as? [String] ?? []).compactMap(plainPath)
        var now = "" // where the folder is after this
        let wrong: String? = {
            if what == "undo" {
                guard let back = folderBack else { return "There is nothing to undo." }
                if let wrong = back.undo() { return wrong }
                folderBack = nil
                return nil
            }
            guard let path = plainPath(m["path"] as? String ?? ""), var log = Log() else { return "Orrelis could not read its own list of folders, so nothing was changed." }
            let name = (m["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines), before = log.added
            switch what {
            case "add":
                now = (path == "/" ? "" : path) + "/" + name
                if let bad = badName(name) { return bad }
                guard isFolder(path) else { return "The place you chose is not there any more." }
                guard yours(path, change: false), yours(now, change: true) else { return "Orrelis does not add folders there. Choose somewhere in your own files." }
                if isThere(now) { return "There is already something called “\(name)” there." }
                log.add(now)
                guard mkdir(now, 0o755) == 0 else { return "The Mac did not allow a new folder there." }
                if !log.save() { rmdir(now); return noLog }
                let made = now
                folderBack = ("Undo adding “\(name)”", {
                    guard rmdir(made) == 0 || !isThere(made) else { return "“\(name)” has things in it now, so it was left alone." } // only ever removes an empty one
                    if var log = Log() { log.added.removeAll { $0 == made }; _ = log.save() }
                    return nil
                })
                return nil
            case "show": // one you already have, only listed in the app
                now = path
                guard isFolder(path), path != "/" else { return "That folder is not there." }
                log.add(path)
                return log.save() ? nil : noLog
            case "rename":
                if let bad = badName(name, was: leaf(path)) { return bad }
                now = parent(path) + "/" + name
                if now == path { return "That is already its name." }
                guard isFolder(path) else { return "This folder is not on the Mac any more. Use Relink instead." }
                guard yours(path, change: true) else { return "Your Mac or another app relies on this folder, so Orrelis leaves it alone." }
                if inside(Bundle.main.bundlePath, realPath(path)) { return "Orrelis itself is inside that folder." }
                if let busy = inUse(path) { return busy }
                if let wrong = shift(path, now) { return wrong }
                log.went(path, now)
                if !log.save() { return shift(now, path) == nil ? noLog : "The folder was changed, but Orrelis could not note it. Use Relink." }
                carryMemory(path, now, chats)
                let to = now, at = log.moves.count - 1
                folderBack = ("Undo renaming “\(leaf(path))”", {
                    guard var log = Log(), log.moves.count > at else { return noLog }
                    if let busy = inUse(to) { return busy }
                    if let wrong = shift(to, path) { return wrong }
                    log.moves[at]["undone"] = true
                    log.went(to, path, since: log.moves[at]["at"] as? Double ?? 0)
                    if !log.save() { return shift(path, to) == nil ? noLog : "The folder was put back, but Orrelis could not note it. Use Relink." }
                    return nil
                })
                return nil
            case "relink":
                guard let to = plainPath(m["to"] as? String ?? ""), isFolder(to), to != "/" else { return "Choose the real folder." }
                if to == path { return "That is the folder it already uses." }
                now = to
                log.went(path, to)
                log.add(to)
                guard log.save() else { return noLog }
                carryMemory(path, to, chats)
                let at = log.moves.count - 1
                folderBack = ("Undo relinking “\(leaf(path))”", {
                    guard var log = Log(), log.moves.count > at else { return noLog }
                    log.moves[at]["undone"] = true
                    log.went(to, path, since: Date().timeIntervalSince1970) // chats that began in the real folder stay in it
                    log.added = before
                    return log.save() ? nil : noLog
                })
                return nil
            case "delete":
                guard isFolder(path) else { return "This folder is not on the Mac any more." }
                guard yours(path, change: true) else { return "Your Mac or another app relies on this folder, so Orrelis leaves it alone." }
                if inside(Bundle.main.bundlePath, realPath(path)) { return "Orrelis itself is inside that folder." }
                if let busy = inUse(path) { return busy }
                var bin: NSURL?
                do { try FileManager.default.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: &bin) } catch { return "The Mac would not put it in the Bin. \(error.localizedDescription)" }
                log.added.removeAll { inside($0, path) }
                _ = log.save()
                if let binned = bin?.path {
                    folderBack = ("Undo deleting “\(leaf(path))”", {
                        if let wrong = shift(binned, path) { return wrong + " You can still put it back from the Bin." }
                        if var log = Log() { for f in before { log.add(f) }; _ = log.save() }
                        return nil
                    })
                } else { folderBack = nil }
                return nil
            default: return "Orrelis does not know that one."
            }
        }()
        call("Folders.done(\(js(["do": what, "path": m["path"] as? String ?? "", "now": shownPath(now), "ok": wrong == nil, "why": wrong ?? "", "undo": folderBack?.label ?? ""] as [String: Any])))")
        if wrong == nil { rescan() }
    }

    /// Reads the chats again now; a reading that began before the change is thrown away.
    func rescan() {
        if scanning { scanAgain = true } else { refresh(first: false) }
    }

    /// ⌘1 to ⌘5: the tabs along the top, in order.
    @objc func showTab(_ sender: NSMenuItem) { call("goTab(\(sender.tag))") }
}
