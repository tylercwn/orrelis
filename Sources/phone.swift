import Foundation

/// Approvals on your phone through Home Assistant: each waiting request becomes a notification with
/// Allow and Deny buttons, and the button you press comes back over Home Assistant's event stream.
/// Off unless `homeassistant.json` exists in the settings folder:
///   {"url": "http://homeassistant.local:8123", "tokenFile": "~/.config/ha_token", "notify": "mobile_app_your_phone"}
/// The token is read from its own file and is only ever sent to that Home Assistant.
final class Phone: NSObject, URLSessionWebSocketDelegate {
    private var url: URL?, token = "", notify = ""
    private var sent: [String: String] = [:] // request key -> notification tag
    private var socket: URLSessionWebSocketTask?
    private var session: URLSession!
    private var nextId = 1
    var answer: (_ tab: String, _ request: String, _ verdict: String) -> Void = { _, _, _ in }
    var on: Bool { url != nil && !token.isEmpty && !notify.isEmpty }

    override init() {
        super.init()
        session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: .main)
        load()
        listen()
    }

    private func load() {
        guard let data = try? Data(contentsOf: support.appendingPathComponent("homeassistant.json")),
              let c = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let base = (c["url"] as? String).flatMap(URL.init(string:)), ["http", "https"].contains(base.scheme ?? "") else { return }
        let file = (c["tokenFile"] as? String ?? "").replacingOccurrences(of: "~", with: home, options: .anchored)
        token = ((try? String(contentsOfFile: file, encoding: .utf8)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        notify = (c["notify"] as? String ?? "").replacingOccurrences(of: "notify.", with: "")
        guard notify.range(of: "^[a-z0-9_]+$", options: .regularExpression) != nil else { notify = ""; return }
        url = base
    }

    /// Sends a notification for each new request and clears the ones answered somewhere else.
    func update(_ list: [[String: Any]]) {
        trace("update on=\(on) rows=\(list.count)")
        guard on else { return }
        var now: Set<String> = []
        for row in list {
            guard let tab = row["tab"] as? String, let request = row["request"] as? String, row["quick"] as? Bool != false else { continue }
            let key = tab + "|" + request
            now.insert(key)
            if sent[key] != nil { continue }
            let tag = "orrelis-" + String(key.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.map(Character.init)).suffix(40)
            sent[key] = tag
            let id = Data(key.utf8).base64EncodedString()
            let why = row["why"] as? [String: Any], notes = (why?["notes"] as? [[String: Any]] ?? []).filter { $0["warn"] as? Bool == true }.compactMap { $0["text"] as? String }
            let message = ([why?["says"] as? String].compactMap { $0 } + notes.map { "• " + $0 } + [row["text"] as? String ?? "Approval needed"]).joined(separator: "\n")
            call(["title": row["title"] as? String ?? "Claude is waiting", "message": message,
                  "data": ["tag": tag, "group": "orrelis", "push": ["interruption-level": "time-sensitive"],
                           "actions": [["action": "ORRELIS_ALLOW_" + id, "title": "Allow", "authenticationRequired": true], // the phone has to be unlocked first
                                       ["action": "ORRELIS_DENY_" + id, "title": "Deny", "destructive": true]]]])
        }
        for (key, tag) in sent where !now.contains(key) {
            sent[key] = nil
            call(["message": "clear_notification", "data": ["tag": tag]])
        }
    }

    func trace(_ t: String) {
        #if SELFTEST
        print("PHONE " + t); fflush(stdout)
        #endif
    }

    private func call(_ body: [String: Any]) {
        guard let url else { return }
        var request = URLRequest(url: url.appendingPathComponent("api/services/notify/" + notify), timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        session.dataTask(with: request) { [weak self] _, response, error in self?.trace("notify \((response as? HTTPURLResponse)?.statusCode ?? -1) \(error?.localizedDescription ?? "")") }.resume()
    }

    // MARK: the buttons you press, as Home Assistant events

    private func listen() {
        guard on, let url, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return }
        parts.scheme = url.scheme == "https" ? "wss" : "ws"
        parts.path = "/api/websocket"
        guard let address = parts.url else { return }
        socket = session.webSocketTask(with: address)
        socket?.resume()
        receive()
    }

    private func receive() {
        socket?.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure(let error):
                self.trace("socket failed: \(error.localizedDescription)")
                self.socket = nil
                DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in self?.listen() } // Home Assistant restarts, Wi-Fi drops
            case .success(let message):
                if case .string(let text) = message { self.handle(text) }
                self.receive()
            }
        }
    }

    private func send(_ body: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: body), let text = String(data: data, encoding: .utf8) else { return }
        socket?.send(.string(text)) { _ in }
    }

    private func handle(_ text: String) {
        guard let m = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any], let type = m["type"] as? String else { return }
        trace("socket " + type)
        if type == "auth_required" { send(["type": "auth", "access_token": token]) }
        if type == "auth_ok" { nextId += 1; send(["id": nextId, "type": "subscribe_events", "event_type": "mobile_app_notification_action"]) }
        guard type == "event", let data = (m["event"] as? [String: Any])?["data"] as? [String: Any], let action = data["action"] as? String else { return }
        for (prefix, verdict) in [("ORRELIS_ALLOW_", "allow"), ("ORRELIS_DENY_", "deny")] where action.hasPrefix(prefix) {
            guard let raw = Data(base64Encoded: String(action.dropFirst(prefix.count))), let key = String(data: raw, encoding: .utf8) else { return }
            let parts = key.split(separator: "|", maxSplits: 1).map(String.init)
            guard parts.count == 2, sent[key] != nil else { return } // only requests this Mac actually sent
            answer(parts[0], parts[1], verdict)
        }
    }
}
