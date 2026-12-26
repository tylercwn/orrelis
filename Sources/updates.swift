// Updates: once a night the main window asks GitHub whether there is a newer release. A new version is only accepted if it
// carries this project's own signature, and it only takes the old one's place when the app closes or restarts.
import Cocoa
import CryptoKit

let appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
func isNewer(_ a: String, than b: String) -> Bool { a.compare(b, options: .numeric) == .orderedDescending }

final class Updater {
    #if SELFTEST
    private let feed = URL(string: env["CC_FEED"] ?? "http://127.0.0.1:9/none")!, publicKey = env["CC_UPDATE_KEY"] ?? ""
    private func trusted(_ url: URL) -> Bool { url.host == "127.0.0.1" }
    #else
    private let feed = URL(string: "https://api.github.com/repos/tylercwn/orrelis/releases/latest")!
    private let publicKey = "BP3C3tcnDxq//xVwqpP4tjbKRuCCUe1WAONYnb65sUQ=" // its private half never leaves the maker's Mac; see tools/sign.swift
    private func trusted(_ url: URL) -> Bool { url.scheme == "https" && url.host == "github.com" }
    #endif
    static let page = URL(string: "https://github.com/tylercwn/orrelis/releases/latest")!

    private let folder = support.appendingPathComponent("updates"), files = FileManager.default
    private var staged: URL { folder.appendingPathComponent("ready/Orrelis.app") }
    private var checkedFile: URL { folder.appendingPathComponent("checked") }
    private var failedFile: URL { folder.appendingPathComponent("failed") }
    private var busy = false, note = ""
    var triedTonight = false
    var report: ([String: Any]) -> Void = { _ in }

    private func version(of app: URL) -> String? {
        let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist"))
        return info?["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier ? info?["CFBundleShortVersionString"] as? String : nil
    }
    /// The downloaded version waiting to take over, if there is one.
    var ready: String? { version(of: staged).flatMap { isNewer($0, than: appVersion) ? $0 : nil } }
    /// The version that could not take its place, so it is not tried again and again.
    var failed: String? { (try? String(contentsOf: failedFile, encoding: .utf8)).flatMap { isNewer($0, than: appVersion) ? $0 : nil } }
    private var checked: Date? { (try? files.attributesOfItem(atPath: checkedFile.path))?[.modificationDate] as? Date }

    func start() {
        try? files.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        if ready == nil { try? files.removeItem(at: staged.deletingLastPathComponent()) } // already installed
    }

    func tell() {
        var state: [String: Any] = ["version": appVersion, "busy": busy, "note": note]
        if let ready { state["ready"] = ready }
        if let checked { state["checked"] = ISO8601DateFormatter().string(from: checked) }
        if let failed { state["failed"] = failed }
        report(state)
    }

    /// Due between 2 and 6 at night, or as soon as the app is next running if the Mac slept through that.
    func due(_ now: Date = Date()) -> Bool {
        guard let checked else { return true }
        let gone = now.timeIntervalSince(checked) / 3600
        return gone > 26 || (gone > 12 && Updater.night(now))
    }
    static func night(_ now: Date = Date()) -> Bool { (2..<6).contains(Calendar.current.component(.hour, from: now)) }

    func check() {
        if busy { return }
        busy = true; note = ""; tell()
        try? Data().write(to: checkedFile)
        var ask = URLRequest(url: feed, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        ask.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let net = URLSession(configuration: .ephemeral)
        net.dataTask(with: ask) { data, _, _ in
            guard let data, let release = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let tag = release["tag_name"] as? String else {
                return self.finish("GitHub could not be reached. It will try again tomorrow.") }
            let new = tag.hasPrefix("v") ? String(tag.dropFirst()) : tag
            guard new.range(of: #"^\d+(\.\d+){1,3}$"#, options: .regularExpression) != nil, isNewer(new, than: appVersion) else { return self.finish("") }
            if self.ready == new { return self.finish("") }
            let assets = release["assets"] as? [[String: Any]] ?? []
            func link(_ name: String) -> URL? {
                assets.first { $0["name"] as? String == name && ($0["size"] as? Int ?? .max) < 200_000_000 }.flatMap { $0["browser_download_url"] as? String }.flatMap(URL.init(string:)).flatMap { self.trusted($0) ? $0 : nil }
            }
            guard let zip = link("Orrelis-\(new).zip"), let sig = link("Orrelis-\(new).zip.sig") else { return self.finish("Version \(new) is out, but it has no signed download.") }
            net.dataTask(with: sig) { mark, _, _ in
                net.dataTask(with: zip) { app, _, _ in
                    guard let app, let mark else { return self.finish("Version \(new) did not finish downloading. It will try again tomorrow.") }
                    self.finish(self.stage(app, mark, new) ? "" : "Version \(new) was not installed, because its signature could not be confirmed.")
                }.resume()
            }.resume()
        }.resume()
    }
    private func finish(_ text: String) { DispatchQueue.main.async { self.busy = false; self.note = text; self.tell() } }

    /// Checks who made the download before anything in it is opened, then unpacks it beside the app's own files.
    private func stage(_ zip: Data, _ mark: Data, _ new: String) -> Bool {
        guard let key = Data(base64Encoded: publicKey).flatMap({ try? Curve25519.Signing.PublicKey(rawRepresentation: $0) }),
              let sig = Data(base64Encoded: String(decoding: mark, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)), key.isValidSignature(sig, for: zip) else { return false }
        let work = folder.appendingPathComponent("unpacking"), file = work.appendingPathComponent("new.zip"), out = work.appendingPathComponent("out"), app = out.appendingPathComponent("Orrelis.app")
        try? files.removeItem(at: work)
        defer { try? files.removeItem(at: work) }
        guard (try? files.createDirectory(at: out, withIntermediateDirectories: true)) != nil, (try? zip.write(to: file)) != nil,
              run("/usr/bin/ditto", ["-x", "-k", file.path, out.path]).status == 0, version(of: app) == new, // an old signed release cannot be passed off as a new one
              run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path]).status == 0 else { return false }
        if let least = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist"))?["LSMinimumSystemVersion"] as? String {
            let v = ProcessInfo.processInfo.operatingSystemVersion
            if isNewer(least, than: "\(v.majorVersion).\(v.minorVersion)") { return false }
        }
        let place = staged.deletingLastPathComponent()
        try? files.removeItem(at: place)
        return (try? files.moveItem(at: out, to: place)) != nil
    }

    /// No second window of this same installed app is open.
    var alone: Bool { NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "").filter { !$0.isTerminated && $0.bundleURL?.resolvingSymlinksInPath() == Bundle.main.bundleURL.resolvingSymlinksInPath() }.count <= 1 }

    /// Runs as the app closes. The old version is moved aside, not deleted, and goes back if the new one cannot take its place.
    func swap() {
        guard let new = ready, alone else { return }
        let here = Bundle.main.bundleURL, old = folder.appendingPathComponent("previous-version")
        do {
            try? files.removeItem(at: old)
            try files.moveItem(at: here, to: old)
            do { try files.moveItem(at: staged, to: here) } catch { try? files.moveItem(at: old, to: here); throw error }
            try? files.removeItem(at: failedFile)
        } catch { try? Data(new.utf8).write(to: failedFile) }
    }
}

extension Controller {
    func startUpdates() {
        updater.report = { [weak self] state in self?.call("Settings.updates(\(js(state)))") }
        guard windowNumber.isEmpty else { return } // one window does the checking for all of them
        updater.start()
        Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in self?.nightly() }
    }
    var autoUpdate: Bool { ((readJSON("state.json") as? [String: Any])?["prefs"] as? [String: Any])?["autoUpdate"] as? Bool != false }

    func nightly() {
        guard ready, autoUpdate else { return }
        if updater.due() { return updater.check() }
        // restart by itself only at night, with nobody at the Mac and nothing running
        let phone = (try? FileManager.default.attributesOfItem(atPath: support.appendingPathComponent("phone-seen").path))?[.modificationDate] as? Date
        if let phone, Date().timeIntervalSince(phone) < 900 { return } // someone is using the phone page
        let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
        guard updater.ready != nil, updater.failed == nil, !updater.triedTonight, Updater.night(), idle > 900, updater.alone, !terminals.values.contains(where: { $0.running }) else { return }
        web.callAsyncJavaScript("return App.resting()", arguments: [:], in: nil, in: .page) { [weak self] result in
            guard (try? result.get()) as? Bool == true else { return }
            self?.updater.triedTonight = true
            self?.relaunch()
        }
    }
    func applicationWillTerminate(_ notification: Notification) {
        updater.swap()
        try? FileManager.default.removeItem(at: windowsFolder.appendingPathComponent("\(getpid()).json")) // this window's chats are free again
    }
}
