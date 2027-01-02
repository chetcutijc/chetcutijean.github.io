import CoreLocation
import XCTest

/// Walks part of the Selmun route on a simulated iPhone, on screen and with the phone locked.
final class WalkTests: XCTestCase {
    @MainActor private var app: XCUIApplication { XCUIApplication() }
    @MainActor private var home: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

    /// Metres between positions, which come about once a second. At twice this, a busy Mac that drops a few leaves
    /// gaps that route.js takes for GPS leaps, so it waits and the alert comes late or not at all.
    private let pace = 6.0

    // MARK: the tests, in the order they run

    @MainActor func testAWalkWithThePhoneLocked() throws {
        continueAfterFailure = false
        let route = try Route("selmun")
        app.resetAuthorizationStatus(for: .location)
        at(route.spot(640))
        let planned = app
        planned.launchEnvironment["PLAN"] = plan("selmun")
        planned.launch()
        let follow = app.webViews.buttons["Follow the route"].firstMatch, question = home.buttons["Allow While Using App"].firstMatch
        check(follow.waitForExistence(timeout: 90), "the plan isn’t on the first screen", in: app)
        sleep(4)
        photo("1 the start")
        for _ in 1...4 where !question.exists && follow.exists { follow.tap(); _ = question.waitForExistence(timeout: 12) }
        check(question.exists, "no question about location", in: app)
        photo("3 location")
        home.buttons["Allow While Using App"].firstMatch.tap()
        // asked only the first time, so not when the test is tried again
        if home.buttons["Allow"].firstMatch.waitForExistence(timeout: 30) { home.buttons["Allow"].firstMatch.tap() }

        // on screen
        for m in stride(from: 640.0, through: 830, by: pace) { at(route.spot(m)) }
        heading("to Blata l-Bajda")
        photo("4 on the route")

        // locked, past the falling-rock area and then off the route
        lock()
        for m in stride(from: 841.0, through: 1061, by: pace) { at(route.spot(m)) }
        notification("Rdum il-Bies")
        for d in stride(from: pace, through: 220, by: pace) { at(route.spot(1061, aside: d)) }
        notification("You’ve left the route")
        photo("5 locked, off the route")

        // opened again, and back to the route
        unlock()
        heading("You’ve left the route")
        photo("6 off the route")
        for d in stride(from: 209.0, through: 0, by: -pace) { at(route.spot(1061, aside: d)) }
        for m in stride(from: 1072.0, through: 1105, by: pace) { at(route.spot(m)) }
        heading("to Blata l-Bajda")
        photo("7 back on the route")

        // closed in the middle of a walk: it says so, and carries on when opened again
        if #available(iOS 27, *) {
            // a simulated iPhone with iOS 27 turns away every notification set for later ("Source is not authorized")
            app.terminate()
        } else {
            let impatient = app
            impatient.launchEnvironment["PATIENCE"] = "20"
            impatient.terminate()
            impatient.launch()
            carryOn()
            for m in stride(from: 1105.0, through: 1138, by: pace) { at(route.spot(m)) }
            app.terminate()
            notification("Not sure where you are", within: 60)
            photo("8 closed")
        }
        app.launch()
        carryOn(photo: "9 opened again")
        for m in stride(from: 1138.0, through: 1160, by: pace) { at(route.spot(m)) }
        heading("to Blata l-Bajda")

        // driven away without stopping
        lock()
        for d in stride(from: 0.0, through: 80, by: 5) { at(route.spot(1160, aside: -3000 - d)) }
        notification("Stopped following")
        photo("10 stopped by itself")
        unlock()
        heading("You’ve left the route")
        stop()
    }

    @MainActor func testBSharesTheRoute() {
        continueAfterFailure = false
        app.launch()
        openSelmun()
        photo("2 the hike")
        press(app.webViews.links["Add to Garmin"].firstMatch, until: app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Save to Files'")).firstMatch, or: "no share sheet")
        photo("11 share")
    }

    @MainActor func testCLocationOff() throws {
        continueAfterFailure = false
        at(try Route("selmun").spot(0))
        app.resetAuthorizationStatus(for: .location)
        app.launch()
        openSelmun()
        press(app.webViews.buttons["Follow the route"].firstMatch, until: home.buttons["Don’t Allow"].firstMatch, or: "no question about location")
        home.buttons["Don’t Allow"].firstMatch.tap()
        heading("Location is off")
        XCTAssertTrue(app.webViews.buttons["Settings"].firstMatch.exists)
        photo("12 location off")
        stop()
    }

    // MARK: steps

    /// A plan for today, as the web app saves it.
    private func plan(_ hike: String) -> String {
        let today = Date.now.formatted(Date.ISO8601FormatStyle(timeZone: TimeZone(identifier: "Europe/Malta")!).year().month().day())
        return #"{"hike":"\#(hike)","day":"\#(today)","start":630,"meal":null,"heat":null}"#
    }

    @MainActor private func openSelmun() {
        let area = app.webViews.buttons["Show hikes in Selmun and Xemxija"].firstMatch
        check(area.waitForExistence(timeout: 90), "the page didn’t load", in: app)
        sleep(4)
        let hike = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'Selmun and Mistra'")).firstMatch
        let opened = app.webViews.links["Add to Garmin"].firstMatch
        // the first tap can come before a slow simulator has drawn the page
        for _ in 1...4 where !hike.exists && area.exists { area.tap(); _ = hike.waitForExistence(timeout: 8) }
        check(hike.exists, "no hikes listed", in: app)
        for _ in 1...3 where !opened.exists && hike.exists { hike.tap(); _ = opened.waitForExistence(timeout: 8) }
        check(opened.exists, "the hike didn’t open", in: app)
        sleep(1)
    }

    /// Scrolls until the button is clear of the map, which stays in the top half, and taps it. A tap on a page that is
    /// still moving only stops it, so it may take two.
    @MainActor private func press(_ button: XCUIElement, until sign: XCUIElement, or problem: String) {
        let height = app.frame.height, clear = height * 0.52 ... height * 0.92
        func margin(_ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: y)) }
        for _ in 1...12 where !(clear.contains(button.frame.minY) && clear.contains(button.frame.maxY)) {
            let down = button.frame.minY > height * 0.52
            margin(down ? 0.88 : 0.62).press(forDuration: 0.05, thenDragTo: margin(down ? 0.62 : 0.75), withVelocity: .default, thenHoldForDuration: 0.2)
        }
        for _ in 1...4 where !sign.exists && button.exists { button.tap(); _ = sign.waitForExistence(timeout: 12) }
        check(sign.waitForExistence(timeout: 20), problem, in: app)
    }

    @MainActor private func carryOn(photo name: String? = nil) {
        let button = app.webViews.buttons["Carry on with the walk"].firstMatch
        check(button.waitForExistence(timeout: 20), "the walk was lost", in: app)
        if let name { photo(name) }
        button.tap()
    }

    @MainActor private func stop() {
        app.webViews.buttons["Stop"].firstMatch.tap()
        let sure = app.webViews.buttons["Keep going"].firstMatch
        if sure.waitForExistence(timeout: 3) { app.webViews.buttons["Stop"].firstMatch.tap() }
        for _ in 1...10 where app.webViews.buttons["Help"].exists { sleep(1) }
        check(!app.webViews.buttons["Help"].exists, "the live map didn’t close", in: app)
    }

    @MainActor private func at(_ place: CLLocationCoordinate2D) {
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(coordinate: place, altitude: 40, horizontalAccuracy: 5, verticalAccuracy: 5, course: 90, speed: 1.3, timestamp: .now))
        usleep(900_000)
    }

    @MainActor private func heading(_ words: String, line: UInt = #line) {
        let text = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        check(text.waitForExistence(timeout: 20), "the screen doesn’t say “\(words)”", in: app, line: line)
    }

    @MainActor private func notification(_ words: String, within seconds: TimeInterval = 20, line: UInt = #line) {
        let text = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        if !text.waitForExistence(timeout: seconds) {
            // a simulated iPhone with iOS 27 doesn't always redraw its sleeping screen, so wake it and look again
            XCUIDevice.shared.press(.home)
            print("WOKE the phone to look for", words)
        }
        check(text.waitForExistence(timeout: 10), "no notification says “\(words)”", in: home, line: line)
    }

    @MainActor private func check(_ fine: Bool, _ problem: String, in place: XCUIApplication, line: UInt = #line) {
        if !fine { photo("problem"); print("SCREEN", place.debugDescription.prefix(9000)) }
        XCTAssertTrue(fine, problem, line: line)
    }

    /// Presses the side button. There is no public way to do it in a test.
    @MainActor private func lock() {
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
        sleep(2)
    }

    /// Wakes the phone, swipes up to unlock it, and goes back to the app.
    @MainActor private func unlock() {
        XCUIDevice.shared.press(.home)
        sleep(3)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.995)).press(forDuration: 0.05, thenDragTo: home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)))
        sleep(2)
        app.activate()
        check(app.wait(for: .runningForeground, timeout: 20), "the app didn’t come back", in: home)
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
