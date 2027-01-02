import CoreLocation
import XCTest

/// Walks part of the Selmun route on a simulated iPhone, on screen and with the phone locked.
final class WalkTests: XCTestCase {
    @MainActor private var app: XCUIApplication { XCUIApplication() }
    @MainActor private var home: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

    // MARK: the tests, in the order they run

    @MainActor func testAWalkWithThePhoneLocked() throws {
        continueAfterFailure = false
        let route = try Route("selmun")
        at(route.spot(640))
        app.launch()
        openSelmun()
        photo("2 the hike")
        app.webViews.buttons["Follow the route"].firstMatch.tap()
        XCTAssertTrue(home.alerts.buttons["Allow While Using App"].waitForExistence(timeout: 20), "no question about location")
        photo("3 location")
        home.alerts.buttons["Allow While Using App"].tap()
        XCTAssertTrue(home.alerts.buttons["Allow"].waitForExistence(timeout: 20), "no question about notifications")
        home.alerts.buttons["Allow"].tap()

        // on screen
        for m in stride(from: 640.0, through: 830, by: 11) { at(route.spot(m)) }
        heading("to Blata l-Bajda")
        photo("4 on the route")

        // locked, past the falling-rock area and then off the route
        lock()
        for m in stride(from: 841.0, through: 1061, by: 11) { at(route.spot(m)) }
        notification("Rdum il-Bies")
        for d in stride(from: 11.0, through: 143, by: 11) { at(route.spot(1061, aside: d)) }
        notification("You’ve left the route")
        photo("5 locked, off the route")

        // back on screen, and back to the route
        unlock()
        heading("You’ve left the route")
        photo("6 off the route")
        for d in stride(from: 132.0, through: 0, by: -11) { at(route.spot(1061, aside: d)) }
        for m in stride(from: 1072.0, through: 1105, by: 11) { at(route.spot(m)) }
        heading("to Blata l-Bajda")
        photo("7 back on the route")

        // closed in the middle of a walk, then opened again
        app.terminate()
        app.launch()
        let carryOn = app.webViews.buttons["Carry on with the walk"].firstMatch
        XCTAssertTrue(carryOn.waitForExistence(timeout: 20), "the walk was lost")
        photo("8 opened again")
        carryOn.tap()
        for m in stride(from: 1116.0, through: 1160, by: 11) { at(route.spot(m)) }
        heading("to Blata l-Bajda")

        // driven away without stopping
        lock()
        for d in [0.0, 5, 10, 15, 20, 25] { at(route.spot(1160, aside: -3000 - d)) }
        notification("Stopped following")
        photo("9 stopped by itself")
        unlock()
        heading("You’ve left the route")
        stop()
    }

    @MainActor func testBSharesTheRoute() {
        app.launch()
        openSelmun()
        app.webViews.links["Add to Garmin"].firstMatch.tap()
        let save = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Save to Files'")).firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 20), "no share sheet")
        photo("10 share")
    }

    @MainActor func testCLocationOff() throws {
        at(try Route("selmun").spot(0))
        app.resetAuthorizationStatus(for: .location)
        app.launch()
        openSelmun()
        app.webViews.buttons["Follow the route"].firstMatch.tap()
        XCTAssertTrue(home.alerts.buttons["Don’t Allow"].waitForExistence(timeout: 20), "no question about location")
        home.alerts.buttons["Don’t Allow"].tap()
        heading("Location is off")
        XCTAssertTrue(app.webViews.buttons["Settings"].firstMatch.exists)
        photo("11 location off")
        stop()
    }

    // MARK: steps

    @MainActor private func openSelmun() {
        let area = app.webViews.buttons["Show hikes in Selmun and Xemxija"].firstMatch
        XCTAssertTrue(area.waitForExistence(timeout: 60), "the page didn’t load")
        sleep(2)
        if name.contains("PhoneLocked") { photo("1 the start") }
        area.tap()
        let hike = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Selmun and Mistra'")).firstMatch
        XCTAssertTrue(hike.waitForExistence(timeout: 10), "no hikes listed")
        hike.tap()
        XCTAssertTrue(app.webViews.buttons["Follow the route"].firstMatch.waitForExistence(timeout: 10), "the hike didn’t open")
        sleep(1)
    }

    @MainActor private func stop() {
        app.webViews.buttons["Stop"].firstMatch.tap()
        let sure = app.webViews.buttons["Keep going"].firstMatch
        if sure.waitForExistence(timeout: 3) { app.webViews.buttons["Stop"].firstMatch.tap() }
        XCTAssertTrue(app.webViews.buttons["Follow the route"].firstMatch.waitForExistence(timeout: 10), "the live map didn’t close")
    }

    @MainActor private func at(_ place: CLLocationCoordinate2D) {
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(coordinate: place, altitude: 40, horizontalAccuracy: 5, verticalAccuracy: 5, course: 90, speed: 1.3, timestamp: .now))
        usleep(900_000)
    }

    @MainActor private func heading(_ words: String, line: UInt = #line) {
        let found = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch.waitForExistence(timeout: 20)
        if !found { photo("problem"); print("PAGE", app.webViews.firstMatch.debugDescription.prefix(6000)) }
        XCTAssertTrue(found, "the screen doesn’t say “\(words)”", line: line)
    }

    @MainActor private func notification(_ words: String, line: UInt = #line) {
        let found = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch.waitForExistence(timeout: 20)
        if !found { photo("problem"); print("HOME", home.debugDescription.prefix(6000)) }
        XCTAssertTrue(found, "no notification says “\(words)”", line: line)
    }

    /// Presses the side button. There is no public way to do it in a test.
    @MainActor private func lock() {
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
        sleep(2)
    }

    @MainActor private func unlock() {
        XCUIDevice.shared.press(.home)
        sleep(1)
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), "the app didn’t come back")
    }

    @MainActor private func photo(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
}

/// A route from ../garmin. A simulated iPhone can read the Mac's files.
private struct Route {
    private var line: [CLLocationCoordinate2D] = []
    private let north = 110_950.0, east = 111_320 * cos(35.93 * Double.pi / 180)

    init(_ id: String) throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../garmin/\(id).gpx")
        for m in try String(contentsOf: file, encoding: .utf8).matches(of: /<trkpt lat="([\d.]+)" lon="([\d.]+)"/) {
            line.append(.init(latitude: Double(m.1)!, longitude: Double(m.2)!))
        }
    }

    /// The place some metres along the route, or that far to the right of it.
    func spot(_ metres: Double, aside: Double = 0) -> CLLocationCoordinate2D {
        var left = metres
        for (a, b) in zip(line, line.dropFirst()) {
            let x = (b.longitude - a.longitude) * east, y = (b.latitude - a.latitude) * north, length = hypot(x, y)
            if left <= length, length > 0 {
                return .init(latitude: a.latitude + (y * left - x * aside) / length / north, longitude: a.longitude + (x * left + y * aside) / length / east)
            }
            left -= length
        }
        return line[line.count - 1]
    }
}
