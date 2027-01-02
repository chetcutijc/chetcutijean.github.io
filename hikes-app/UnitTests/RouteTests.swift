import CoreLocation
import JavaScriptCore
import XCTest
@testable import MaltaHikes

/// route.js in the iPhone's own JavaScript engine, on made-up walks.
final class RouteTests: XCTestCase {
    private struct Hike { var id: String, json: String, line: [CLLocationCoordinate2D], loop: Bool }

    @MainActor private func hikes() throws -> [Hike] {
        let js = try XCTUnwrap(JSContext())
        for name in ["route", "data"] {
            let file = try XCTUnwrap(Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "web/hikes"))
            js.evaluateScript(try String(contentsOf: file, encoding: .utf8))
        }
        let text = try XCTUnwrap(js.evaluateScript("JSON.stringify(H.map((h) => ({ id: h.id, json: JSON.stringify(h), line: Trail.decode(h.t), loop: !!h.loop })))")?.toString())
        struct Raw: Decodable { var id: String, json: String, line: [[Double]], loop: Bool }
        return try JSONDecoder().decode([Raw].self, from: Data(text.utf8)).map { raw in Hike(id: raw.id, json: raw.json, line: raw.line.map { CLLocationCoordinate2D(latitude: $0[0], longitude: $0[1]) }, loop: raw.loop) }
    }

    /// A point every 14 metres, as ten seconds of walking apart.
    private func paces(_ line: [CLLocationCoordinate2D]) -> [CLLocationCoordinate2D] {
        var out = [line[0]]
        for (a, b) in zip(line, line.dropFirst()) {
            let n = max(1, (CLLocation(latitude: a.latitude, longitude: a.longitude).distance(from: CLLocation(latitude: b.latitude, longitude: b.longitude)) / 14).rounded(.up))
            for i in 1...Int(n) { let f = Double(i) / n; out.append(.init(latitude: a.latitude + (b.latitude - a.latitude) * f, longitude: a.longitude + (b.longitude - a.longitude) * f)) }
        }
        return out
    }

    @MainActor private func walk(_ trail: Trail, _ points: [CLLocationCoordinate2D], from start: Date) -> [Trail.Event] {
        points.enumerated().flatMap { n, p in
            trail.step(CLLocation(coordinate: p, altitude: 0, horizontalAccuracy: 6, verticalAccuracy: -1, timestamp: start.addingTimeInterval(Double(n) * 10)))
        }
    }

    @MainActor func testAllHikesEndWithoutAFalseAlarm() throws {
        let all = try hikes()
        XCTAssertEqual(all.count, 49)
        for hike in all {
            let trail = try Trail(hike: hike.json, state: nil)
            let events = walk(trail, paces(hike.line), from: .now)
            XCTAssertEqual(events.first?.kind, "join", hike.id)
            XCTAssertEqual(events.last?.kind, "done", hike.id)
            XCTAssertFalse(events.contains { $0.kind == "off" }, hike.id)
            XCTAssertEqual(trail.view?.phase, "done", hike.id)
        }
    }

    @MainActor func testStrayingAndComingBack() throws {
        let selmun = try XCTUnwrap(hikes().first { $0.id == "selmun" }), points = paces(selmun.line)
        let trail = try Trail(hike: selmun.json, state: nil), here = points[40]
        let out = (1...9).map { CLLocationCoordinate2D(latitude: here.latitude - Double($0) * 0.000126, longitude: here.longitude) }      // 14 m south each time, inland
        let events = walk(trail, Array(points[...40]) + out + out.reversed() + [here] + Array(points[41...60]), from: .now)
        XCTAssertEqual(events.map(\.kind).filter { $0 == "off" || $0 == "back" }, ["off", "back"])
        let off = try XCTUnwrap(events.first { $0.kind == "off" })
        XCTAssertEqual(try XCTUnwrap(off.metres), 75, accuracy: 35)
        XCTAssertTrue(try XCTUnwrap(off.direction).contains("north"), off.direction ?? "")
    }

    @MainActor func testCarriesOnFromWhatWasSaved() throws {
        let selmun = try XCTUnwrap(hikes().first { $0.id == "selmun" }), points = paces(selmun.line), start = Date.now
        let whole = try Trail(hike: selmun.json, state: nil, now: start), first = try Trail(hike: selmun.json, state: nil, now: start)
        let a = walk(whole, points, from: start)
        var b = walk(first, Array(points[..<200]), from: start)
        let second = try Trail(hike: selmun.json, state: first.state)
        b += walk(second, Array(points[200...]), from: start.addingTimeInterval(2000))
        XCTAssertEqual(a, b)
        XCTAssertEqual(whole.view?.walked, second.view?.walked)
    }

    @MainActor func testRefusesAWalkItCannotRead() {
        XCTAssertThrowsError(try Trail(hike: "{}", state: nil))
        XCTAssertThrowsError(try Trail(hike: "", state: nil))
    }
}
