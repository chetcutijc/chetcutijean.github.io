import XCTest
@testable import MaltaHikes

/// The files packed into the app, what it saves, and the words in a notification.
final class AppTests: XCTestCase {
    @MainActor func testEveryFileThePageNeedsIsInTheApp() throws {
        let page = try String(contentsOf: XCTUnwrap(Files.file(for: Files.home)), encoding: .utf8)
        let needed = page.matches(of: /(?:src|href)="([^"#:]+)"/).map { String($0.1) }.filter { $0 != "../" && $0 != "manifest.webmanifest" }
        XCTAssertGreaterThan(needed.count, 8)
        for name in needed + ["map.json", "notices.json"] {
            let url = try XCTUnwrap(URL(string: name, relativeTo: Files.home)), file = try XCTUnwrap(Files.file(for: url.absoluteURL), name)
            XCTAssertTrue(FileManager.default.fileExists(atPath: file.path), name)
        }
    }

    @MainActor func testServesNothingFromOutside() throws {
        XCTAssertNil(Files.file(for: try XCTUnwrap(URL(string: "hikes://app/../Info.plist"))))
        XCTAssertNil(Files.file(for: try XCTUnwrap(URL(string: "hikes://app/hikes/%2e%2e/%2e%2e/Info.plist"))))
    }

    @MainActor func testRoutesForGarmin() {
        XCTAssertNotNil(Files.gpx("selmun"))
        for bad in ["", "../selmun", "nowhere", "SELMUN"] { XCTAssertNil(Files.gpx(bad), bad) }
    }

    @MainActor func testKeepsWhatWasSaved() throws {
        let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID())/kept.json")
        let kept = Kept(file: file)
        kept["plan"] = #"{"hike":"selmun"}"#
        kept["walks"] = "[]"
        kept["walks"] = nil
        let again = Kept(file: file)
        XCTAssertEqual(again["plan"], #"{"hike":"selmun"}"#)
        XCTAssertNil(again["walks"])
        XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: Data(again.json.utf8)), ["plan": #"{"hike":"selmun"}"#])
    }

    @MainActor func testWords() {
        let view = Trail.View(phase: "on", left: 4000, next: .init(name: "Blata l-Bajda", metres: 1204), off: 3, walked: 6021)
        XCTAssertEqual(Words(.init(kind: "off", metres: 83, direction: "north-east"), view), Words(.init(kind: "off", metres: 79, direction: "north-east"), nil))
        XCTAssertEqual(Words(.init(kind: "off", metres: 83, direction: "north-east"), view)?.body, "It’s 80 m to the north-east.")
        XCTAssertEqual(Words(.init(kind: "off", metres: 410, direction: "west", again: true), view)?.title, "You’re still off the route")
        XCTAssertEqual(Words(.init(kind: "back"), view)?.body, "1.2 km to Blata l-Bajda.")
        XCTAssertEqual(Words(.init(kind: "done"), view)?.body, "6.0 km. Open the app to save it.")
        XCTAssertTrue(Words(.init(kind: "risk", metres: 80, name: "Rdum il-Bies", length: 229), view)?.body.contains("for the next 230 m") == true)
        XCTAssertNil(Words(.init(kind: "join"), view))
        XCTAssertNil(Words(.init(kind: "stop", name: "Blata l-Bajda", lunch: true), view))
        for tone in ["off", "risk", "back", "quiet"] { XCTAssertNotNil(Bundle.main.url(forResource: tone, withExtension: "wav"), tone) }
    }
}
