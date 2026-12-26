// "Connect your phone" in Settings: starts and stops the phone page, makes its link and QR code, and says what is still missing.
import Cocoa
import CoreImage.CIFilterBuiltins
import Darwin

extension Controller {
    private var pageFolder: URL { support.appendingPathComponent("remote") }
    private var switchFile: URL { support.appendingPathComponent("phone.json") }
    private var phoneOn: Bool? { (readJSON("phone.json") as? [String: Any])?["on"] as? Bool }
    private var settings: [String: Any] { readJSON("remote.json") as? [String: Any] ?? [:] }
    private var hasPassword: Bool { FileManager.default.fileExists(atPath: support.appendingPathComponent("lock.json").path) }

    /// This Mac's own Tailscale address, or nothing when Tailscale is off.
    private func tailscaleAddress() -> String? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return nil }
        defer { freeifaddrs(list) }
        for item in sequence(first: list, next: { $0?.pointee.ifa_next }) {
            guard let address = item?.pointee.ifa_addr, address.pointee.sa_family == UInt8(AF_INET) else { continue }
            let raw = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
            if raw >> 22 == 0x6440_0000 >> 22 { return [24, 16, 8, 0].map { String(raw >> $0 & 255) }.joined(separator: ".") } // 100.64 to 100.127
        }
        return nil
    }
    /// The page's server, if it is running. Its note is only believed when that program really is the phone page.
    private func pageServer() -> pid_t? {
        guard let pid = (readJSON("remote-server.json") as? [String: Any])?["pid"] as? Int, pid > 1, kill(pid_t(pid), 0) == 0 else { return nil }
        let found = String(decoding: run("/bin/ps", ["-o", "command=", "-p", String(pid)]).out, as: UTF8.self)
        return found.contains(pageFolder.path + "/remote.py") ? pid_t(pid) : nil
    }
    private func setPhone(on: Bool) { try? Data(js(["on": on]).utf8).write(to: switchFile, options: .atomic) }

    private func startPage() {
        updatePhonePage(create: true)
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        task.arguments = [pageFolder.appendingPathComponent("remote.py").path]
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        task.standardInput = FileHandle.nullDevice
        try? task.run()
    }

    /// While the switch is on the page is started again whenever it is not running: after a restart of the Mac, or once Tailscale is back.
    func keepPhonePageOn() {
        let check = { [weak self] in
            guard let self else { return }
            if self.phoneOn == nil, self.pageServer() != nil { self.setPhone(on: true) } // started by hand before there was a switch
            guard self.phoneOn == true, let here = self.address() else { return }
            if let pid = self.pageServer() {
                if self.settings["bind"] as? String != here { kill(pid, SIGTERM) } // Tailscale gave this Mac another address: started again there next time round
                return
            }
            self.startPage()
        }
        check()
        Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { _ in check() }
    }
    /// Where the page answers. An address you wrote into remote.json yourself is kept.
    private func address() -> String? {
        if let own = settings["bind"] as? String, !own.isEmpty, !own.hasPrefix("100.") { return own }
        return tailscaleAddress()
    }

    /// With a password the link holds no secret. Without one it carries the long key, so it is only made when you ask for it.
    private func phoneLink() -> String? {
        guard let host = address(), let token = settings["token"] as? String, !token.isEmpty else { return nil }
        let base = "http://\(host):\(settings["port"] as? Int ?? 8765)"
        return hasPassword ? base + "/work" : base + "/?t=" + token
    }
    private func picture(of text: String) -> String? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        guard let small = filter.outputImage else { return nil }
        let big = small.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let image = CIContext().createCGImage(big, from: big.extent), let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { return nil }
        return "data:image/png;base64," + png.base64EncodedString()
    }

    func connectPhone(_ what: String) {
        switch what {
        case "on":
            setPhone(on: true)
            if pageServer() == nil, address() != nil { startPage() }
            for wait in [0.7, 1.5, 3.0] { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.tellPhone() } }
        case "off":
            setPhone(on: false)
            if let pid = pageServer() { kill(pid, SIGTERM) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in self?.tellPhone() }
        case "password":
            let script = pageFolder.appendingPathComponent("lock.py").path
            guard FileManager.default.fileExists(atPath: script) else { return complain("Turn the phone page on first.") }
            DispatchQueue.global(qos: .userInitiated).async { // two pop-ups of its own; the password never passes through this app
                let done = run("/usr/bin/python3", [script]).status == 0
                DispatchQueue.main.async { if done { self.complain("The password is set. Your phone now asks for it.") }; self.tellPhone() }
            }
        case "qr":
            guard let link = phoneLink(), let image = picture(of: link) else { return complain("There is no link yet. Turn the phone page on first.") }
            call("Phone.code(\(js(image)))")
        case "copy":
            guard let link = phoneLink() else { return complain("There is no link yet. Turn the phone page on first.") }
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(link, forType: .string)
            NSPasteboard.general.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")) // clipboard histories leave it out
            complain("Link copied.")
        case "renew":
            var all = settings, bytes = [UInt8](repeating: 0, count: 24)
            guard !all.isEmpty, SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return complain("A new link could not be made.") }
            all["token"] = Data(bytes).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            let file = support.appendingPathComponent("remote.json")
            guard (try? Data(js(all).utf8).write(to: file, options: .atomic)) != nil else { return complain("A new link could not be made.") }
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
            if let pid = pageServer() { kill(pid, SIGTERM) } // the old link dies with it
            try? FileManager.default.removeItem(at: support.appendingPathComponent("phone-used.json"))
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self else { return }
                if self.phoneOn == true, self.pageServer() == nil, self.address() != nil { self.startPage() }
                self.complain("Every phone is disconnected. Scan the new code to connect again.")
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.tellPhone() }
            }
        case "tailscale":
            if let app = tailscaleApp() { NSWorkspace.shared.openApplication(at: app, configuration: NSWorkspace.OpenConfiguration()) } else { openOutside(URL(string: "https://tailscale.com/download/mac")!) }
        case "login": if let url = URL(string: "x-apple.systempreferences:com.apple.LoginItems-Settings.extension") { NSWorkspace.shared.open(url) }
        default: tellPhone()
        }
    }
    private func tailscaleApp() -> URL? { ["io.tailscale.ipn.macos", "io.tailscale.ipn.macsys"].lazy.compactMap { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) }.first }

    /// Everything the Settings page shows. The link itself is never part of it.
    private func tellPhone() {
        let running = pageServer() != nil, here = address()
        let used = readJSON("phone-used.json") as? [String: Any]
        let state: [String: Any] = ["tailscale": here != nil ? "on" : tailscaleApp() != nil ? "off" : "missing", "on": phoneOn == true, "running": running,
                                    "password": hasPassword, "who": used?["who"] as? String ?? "", "at": used?["at"] as? Double ?? 0]
        call("Phone.state(\(js(state)))")
    }
}
