import Foundation
import os

/// What happened on a walk, for Console on a Mac. It never says where you are.
nonisolated enum Diary {
    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "", category: "walk")

    static func add(_ text: String) {
        log.notice("\(text, privacy: .public)")
        #if DEBUG
        // the tests read it from this file
        let file = URL.documentsDirectory.appending(path: "diary.txt"), line = Data("\(Date.now.formatted(date: .omitted, time: .standard))  \(text)\n".utf8)
        if let open = try? FileHandle(forWritingTo: file) { defer { try? open.close() }; _ = try? open.seekToEnd(); try? open.write(contentsOf: line) } else { try? line.write(to: file) }
        #endif
    }
}
