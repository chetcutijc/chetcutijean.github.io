import CoreLocation
import JavaScriptCore

/// Runs hikes/route.js, the same file the web page uses, so both always say the same.
final class Trail {
    /// Something that just happened: join, off, back, stop, risk or done. route.js explains each.
    struct Event: Codable, Equatable {
        var kind: String
        var metres: Double?
        var direction: String?
        var again: Bool?
        var name: String?
        var lunch: Bool?
        var length: Double?

        enum CodingKeys: String, CodingKey { case kind, metres, direction = "where", again, name, lunch, length }
    }

    /// Where you are on the route, for the words in a notification.
    struct View: Decodable {
        struct Next: Decodable {
            var name: String?
            var metres: Double
        }
        var phase: String
        var left: Double
        var next: Next
        var off: Double
        var walked: Double
    }

    struct Fault: Error, CustomStringConvertible { var description: String }

    private let js: JSContext
    private var fault: String?

    /// - Parameters:
    ///   - hike: the walk as JSON, as in hikes/data.js
    ///   - state: where an earlier walk got to, or nil to begin
    init(hike: String, state: String?, now: Date = .now) throws {
        guard let js = JSContext(), let file = Bundle.main.url(forResource: "route", withExtension: "js", subdirectory: "web/hikes") else { throw Fault(description: "route.js is missing from the app") }
        self.js = js
        js.exceptionHandler = { [weak self] _, error in self?.fault = error?.toString() ?? "unknown" }
        js.evaluateScript(try String(contentsOf: file, encoding: .utf8))
        js.evaluateScript("""
        var P, S;
        function open(hike, state, now) { P = Trail.lay(JSON.parse(hike)); S = state ? JSON.parse(state) : Trail.begin(now); }
        function step(lat, lon, acc, t) { return JSON.stringify(Trail.step(P, S, { lat: lat, lon: lon, acc: acc, t: t })); }
        function look() { return JSON.stringify(Trail.view(P, S)); }
        function again() { Trail.resume(S); }
        function save() { return JSON.stringify(S); }
        """)
        call("open", hike, state.map { $0 as Any } ?? NSNull(), now.timeIntervalSince1970 * 1000)
        if let fault { throw Fault(description: fault) }
    }

    @discardableResult
    private func call(_ name: String, _ with: Any...) -> String { js.objectForKeyedSubscript(name)?.call(withArguments: with)?.toString() ?? "" }

    func step(_ fix: CLLocation) -> [Event] {
        let events = call("step", fix.coordinate.latitude, fix.coordinate.longitude, fix.horizontalAccuracy, (fix.timestamp.timeIntervalSince1970 * 1000).rounded())
        return (try? JSONDecoder().decode([Event].self, from: Data(events.utf8))) ?? []
    }

    var view: View? { try? JSONDecoder().decode(View.self, from: Data(call("look").utf8)) }
    var state: String { call("save") }
    func resume() { call("again") }
}
