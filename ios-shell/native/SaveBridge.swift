import Foundation
#if os(Linux) && SAVE_BRIDGE_TEST
import Crypto
import Glibc
#else
import CryptoKit
import Darwin
#endif
#if !SAVE_BRIDGE_TEST
import Capacitor
#endif

private enum SaveIssue: String, Error {
    case damaged = "DAMAGED", newer = "NEWER", stale = "STALE", unavailable = "UNAVAILABLE"
}

private struct Snapshot: Codable, Equatable {
    let schema: Int
    let revision: Int
    let values: [String: String]
    var checksum: String?
    var isReset: Bool { values == ["mvm-edition:progression:mvm_ios_reset_v1": "1"] }

    private struct Version: Decodable { let schema: Int }

    func encoded() throws -> Data {
        try JSONEncoder().encode(self)
    }

    // Do not checksum the JSON encoder's whitespace, escaping or key order.
    // These can change across system releases even for an identical profile.
    private func digest() -> String {
        var hash = SHA256()
        func append(_ value: String) {
            hash.update(data: Data("\(value.utf8.count):".utf8))
            hash.update(data: Data(value.utf8))
        }
        append(String(schema))
        append(String(revision))
        for (key, value) in values.sorted(by: { $0.key.utf8.lexicographicallyPrecedes($1.key.utf8) }) {
            append(key)
            append(value)
        }
        return Data(hash.finalize()).base64EncodedString()
    }

    static func read(_ bytes: Data, fromDisk: Bool) throws -> Snapshot {
        let decoder = JSONDecoder()
        if let version = try? decoder.decode(Version.self, from: bytes), version.schema > 1 {
            throw SaveIssue.newer
        }
        guard var record = try? decoder.decode(Snapshot.self, from: bytes),
              record.schema == 1, record.revision > 0, record.revision <= 9_007_199_254_740_991,
              !record.values.isEmpty,
              record.values.keys.allSatisfy({ $0.hasPrefix("mvm-edition:progression:") })
        else { throw SaveIssue.damaged }
        let saved = record.checksum
        let digest = record.digest()
        if fromDisk && saved != digest { throw SaveIssue.damaged }
        record.checksum = digest
        return record
    }
}

private struct ProgressStore {
    let directory: URL
    private var current: URL { directory.appendingPathComponent("progress.json") }
    private var previous: URL { directory.appendingPathComponent("previous.json") }

    // Missing is the only condition that can mean a first install.
    // A locked phone or read failure must not appear as an empty wallet.
    private func bytes(_ url: URL) throws -> Data? {
        do { return try Data(contentsOf: url) }
        catch CocoaError.fileReadNoSuchFile { return nil }
    }

    func load() throws -> (record: Snapshot, recovered: Bool) {
        let live = try bytes(current)
        if let live {
            do { return (try Snapshot.read(live, fromDisk: true), false) }
            catch SaveIssue.damaged { /* Only corruption permits the fallback. */ }
        }
        if let backup = try bytes(previous) {
            return (try Snapshot.read(backup, fromDisk: true), true)
        }
        guard live == nil else { throw SaveIssue.damaged }
        return (Snapshot(schema: 1, revision: 0, values: [:]), false)
    }

    // Validate a complete staged file before the single same-directory
    // rename. If we run out of space, leave the old file untouched.
    private func replace(_ record: Snapshot, at destination: URL) throws {
        let stage = directory.appendingPathComponent("staging.tmp")
        defer { try? FileManager.default.removeItem(at: stage) }
        try record.encoded().write(to: stage, options: .completeFileProtectionUntilFirstUserAuthentication)
        let file = try FileHandle(forWritingTo: stage)
        try file.synchronize()
        try file.close()
        guard try Snapshot.read(Data(contentsOf: stage), fromDisk: true) == record else { throw SaveIssue.damaged }
        guard rename(stage.path, destination.path) == 0 else { throw SaveIssue.unavailable }
    }

    func commit(_ data: Data) throws -> Int {
        let proposed = try Snapshot.read(data, fromDisk: false)
        let (saved, recovered) = try load()
        // Replaying an acknowledged write is safe. Never accept a competing
        // WebView's different data with an equal or older revision.
        if proposed == saved { return saved.revision }
        guard proposed.revision == saved.revision + 1 else { throw SaveIssue.stale }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if proposed.isReset {
            // Never leave a pre-reset backup that could revive an erased run.
            // Missing space or read errors hold the confirmation until Retry.
            for name in try FileManager.default.contentsOfDirectory(atPath: directory.path)
                where name.hasPrefix("damaged-") && name.hasSuffix(".json")
                    && UUID(uuidString: String(name.dropFirst(8).dropLast(5))) != nil {
                try FileManager.default.removeItem(at: directory.appendingPathComponent(name))
            }
            try replace(proposed, at: previous)
        } else if recovered {
            if let damaged = try bytes(current) {
                let quarantine = directory.appendingPathComponent("damaged-" + UUID().uuidString + ".json")
                try damaged.write(to: quarantine, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
        } else if saved.revision > 0 {
            try replace(saved, at: previous)
        }
        try replace(proposed, at: current)
        return proposed.revision
    }
}

#if !SAVE_BRIDGE_TEST
@objc(SaveBridge)
public final class SaveBridge: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SaveBridge"
    public let jsName = "SaveBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "commit", returnType: CAPPluginReturnPromise)
    ]
    private static let queue = DispatchQueue(label: "MagicVMachine.SaveBridge")

    private func perform(_ call: CAPPluginCall, _ work: @escaping (ProgressStore) throws -> [String: Any]) {
        Self.queue.async {
            do {
                let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                           appropriateFor: nil, create: true)
                let store = ProgressStore(directory: support.appendingPathComponent("MagicVMachine", isDirectory: true))
                call.resolve(try work(store))
            } catch {
                call.reject("Could not access progress.", (error as? SaveIssue ?? .unavailable).rawValue)
            }
        }
    }

    @objc public func load(_ call: CAPPluginCall) {
        perform(call) { store in
            let (record, recovered) = try store.load()
            return ["schema": record.schema, "revision": record.revision,
                    "values": record.values, "recovered": recovered]
        }
    }

    @objc public func commit(_ call: CAPPluginCall) {
        guard let snapshot = call.getString("snapshot") else {
            call.reject("Missing progress.", SaveIssue.damaged.rawValue)
            return
        }
        perform(call) { store in ["revision": try store.commit(Data(snapshot.utf8))] }
    }
}
#else
// Compiled only by the hosted Mac test step, never included in an app.
@main
private enum SaveBridgeTests {
    static func main() throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: path) }
        let store = ProgressStore(directory: path)
        let live = path.appendingPathComponent("progress.json")
        let first = try store.load()
        precondition(first.record.revision == 0 && !first.recovered)
        func make(_ revision: Int, _ amount: String) throws -> Data {
            try Snapshot(schema: 1, revision: revision, values: ["mvm-edition:progression:mvm_sparks": amount]).encoded()
        }
        let saved = try store.commit(make(1, "40"))
        let retry = try store.commit(make(1, "40"))
        precondition(saved == 1 && retry == saved)
        do { _ = try store.commit(make(1, "50")); fatalError("stale data accepted") }
        catch SaveIssue.stale {}
        do { _ = try store.commit(make(3, "60")); fatalError("skipped revision") }
        catch SaveIssue.stale {}
        _ = try store.commit(make(2, "41"))
        // An interrupted write leaves a staging file but keeps the last commit.
        try Data("partial".utf8).write(to: path.appendingPathComponent("staging.tmp"))
        let update = try ProgressStore(directory: path).load()
        precondition(update.record.revision == 2 && !update.recovered)
        try Data("{\"schema\":2}".utf8).write(to: live)
        do { _ = try store.load(); fatalError("future schema replaced") }
        catch SaveIssue.newer {}
        try make(2, "999").write(to: live)
        let backup = try store.load()
        precondition(backup.record.revision == 1 && backup.recovered)
        _ = try store.commit(make(2, "42"))
        let restored = try store.load()
        let names = try FileManager.default.contentsOfDirectory(atPath: path.path)
        precondition(restored.record.revision == 2 && !restored.recovered)
        precondition(names.contains(where: { $0.hasPrefix("damaged-") }))
        let reset = Snapshot(schema: 1, revision: 3, values: ["mvm-edition:progression:mvm_ios_reset_v1": "1"])
        _ = try store.commit(reset.encoded())
        let cleaned = try FileManager.default.contentsOfDirectory(atPath: path.path)
        precondition(!cleaned.contains(where: { $0.hasPrefix("damaged-") }))
        try Data("invalid".utf8).write(to: live)
        let resetFallback = try store.load()
        precondition(resetFallback.recovered && resetFallback.record.isReset)
        try Data("invalid".utf8).write(to: path.appendingPathComponent("previous.json"))
        do { _ = try store.load(); fatalError("corruption accepted as fresh install") }
        catch SaveIssue.damaged {}
        print("Native progress storage checks passed.")
    }
}
#endif
