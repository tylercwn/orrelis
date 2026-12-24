// Signs a release so installed copies will accept it. The private key lives outside the project, readable only by you.
//   swift tools/sign.swift key          makes the key the first time and prints its public half
//   swift tools/sign.swift <file.zip>   writes <file.zip>.sig
import CryptoKit
import Foundation

let place = URL(fileURLWithPath: ProcessInfo.processInfo.environment["ORRELIS_KEY"] ?? NSHomeDirectory() + "/.config/orrelis/update-key")
let what = CommandLine.arguments.dropFirst().first ?? ""
let key: Curve25519.Signing.PrivateKey
if let saved = try? String(contentsOf: place, encoding: .utf8) {
    key = try! Curve25519.Signing.PrivateKey(rawRepresentation: Data(base64Encoded: saved)!)
} else if what == "key" {
    key = .init()
    try FileManager.default.createDirectory(at: place.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    guard FileManager.default.createFile(atPath: place.path, contents: Data(key.rawRepresentation.base64EncodedString().utf8), attributes: [.posixPermissions: 0o600]) else { fatalError("The key could not be saved.") }
} else { fatalError("There is no signing key at \(place.path).") }

if what == "key" { print(key.publicKey.rawRepresentation.base64EncodedString()) } else {
    let data = try Data(contentsOf: URL(fileURLWithPath: what))
    try key.signature(for: data).base64EncodedString().write(toFile: what + ".sig", atomically: true, encoding: .utf8)
    print("Signed \(what)")
}
