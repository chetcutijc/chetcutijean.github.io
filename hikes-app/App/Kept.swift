import Foundation

/// A copy of what the web app saves, because iOS may clear a web page's storage.
final class Kept {
    private let file: URL
    private var all: [String: String]

    init(file: URL = URL.applicationSupportDirectory.appending(path: "kept.json")) {
        self.file = file
        all = (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: file))) ?? [:]
    }

    /// JSON text, as the web app wrote it
    subscript(key: String) -> String? {
        get { all[key] }
        set {
            guard all[key] != newValue else { return }
            all[key] = newValue
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? JSONEncoder().encode(all).write(to: file, options: .atomic)
        }
    }

    var json: String { String(decoding: (try? JSONEncoder().encode(all)) ?? Data("{}".utf8), as: UTF8.self) }
}
