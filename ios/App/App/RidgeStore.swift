import Capacitor
import Foundation

// Saved progress as files the app owns, one file a key, in Application Support. iOS can
// clear a web view's local storage when the phone runs short of space, and it never
// clears these. The page keeps writing local storage first, because that write is done
// before the call returns, and mirrors every write here.
//
// A write goes to a new file that is renamed over the old one, so a reader never finds
// half a text, even when the system stops the app partway through.
@objc(RidgeStorePlugin)
public class RidgeStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgeStorePlugin"
    public let jsName = "RidgeStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    // One queue, so writes to a key land in the order they were asked for.
    private let queue = DispatchQueue(label: "ridgesong.store")

    private lazy var folder: URL? = {
        guard let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        let made = base.appendingPathComponent("progress", isDirectory: true)
        try? FileManager.default.createDirectory(at: made, withIntermediateDirectories: true)
        return made
    }()

    // A key becomes a file name that holds any text: its UTF-8 bytes in hex.
    private func file(_ key: String) -> URL? {
        folder?.appendingPathComponent(key.utf8.map { String(format: "%02x", $0) }.joined() + ".txt")
    }

    private func key(_ name: String) -> String? {
        guard name.hasSuffix(".txt") else { return nil }
        let hex = Array(name.dropLast(4))
        guard hex.count % 2 == 0 else { return nil }
        var bytes: [UInt8] = []
        for index in stride(from: 0, to: hex.count, by: 2) {
            guard let byte = UInt8(String(hex[index...index + 1]), radix: 16) else { return nil }
            bytes.append(byte)
        }
        return String(bytes: bytes, encoding: .utf8)
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("no key") }
        queue.async {
            guard let url = self.file(key) else { return call.reject("no folder") }
            // No file is no text. A file that is there and can't be read is an error, so the page never writes over it blind.
            guard FileManager.default.fileExists(atPath: url.path) else { return call.resolve(["text": NSNull()]) }
            do {
                call.resolve(["text": String(decoding: try Data(contentsOf: url), as: UTF8.self)])
            } catch {
                call.reject("read: \(error.localizedDescription)")
            }
        }
    }

    @objc func write(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let text = call.getString("text") else { return call.reject("no key or text") }
        queue.async {
            guard let url = self.file(key) else { return call.reject("no folder") }
            do {
                try Data(text.utf8).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                call.resolve()
            } catch {
                call.reject("write: \(error.localizedDescription)")
            }
        }
    }

    @objc func keys(_ call: CAPPluginCall) {
        let prefix = call.getString("prefix") ?? ""
        queue.async {
            guard let folder = self.folder, let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return call.resolve(["keys": []]) }
            call.resolve(["keys": names.compactMap { self.key($0) }.filter { $0.hasPrefix(prefix) }])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("no key") }
        queue.async {
            if let url = self.file(key) { try? FileManager.default.removeItem(at: url) }
            call.resolve()
        }
    }
}
