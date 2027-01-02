import CoreLocation
import UIKit

/// Follows one hike by GPS, on screen or in a pocket, and acts on what route.js makes of it.
final class Walk: NSObject, CLLocationManagerDelegate {
    static let key = "live"      // what the web app calls the walk in progress
    enum Refused: Error { case location }

    let alerts = Alerts()
    private let kept: Kept
    private let tell: (String) -> Void      // gives the web app a JSON object
    private let gps = CLLocationManager()

    private var trail: Trail?
    private var hike = "", day = "", begun = Date.now
    private var turn = 0                     // counts follow and stop, so a late answer to a prompt isn't acted on
    private var prompts: [CheckedContinuation<Void, Never>] = []
    private var news: [(at: Date, event: Trail.Event)] = []
    private var heading: Double?, last = Date.distantPast, saved = Date.distantPast
    private var resting = false              // GPS is off to save the battery, until the app is opened
    private var sure = Date.distantPast      // when the alarm for lost GPS was last put off
    private var patience: TimeInterval = 600

    var going: Bool { trail != nil }

    init(kept: Kept, tell: @escaping (String) -> Void) {
        self.kept = kept
        self.tell = tell
        super.init()
        gps.delegate = self
        gps.desiredAccuracy = kCLLocationAccuracyBest
        gps.activityType = .fitness
        gps.pausesLocationUpdatesAutomatically = false
        gps.showsBackgroundLocationIndicator = true
        #if DEBUG
        if let text = ProcessInfo.processInfo.environment["PATIENCE"], let seconds = TimeInterval(text) { patience = seconds }      // for the tests
        #endif
    }

    // MARK: asked for by the web app

    func follow(_ hike: String, from state: String?, sound: Bool) async throws {
        struct Id: Decodable { var id: String }
        let id = try JSONDecoder().decode(Id.self, from: Data(hike.utf8)).id
        alerts.sound = sound
        if trail != nil, id == self.hike { return awake() }      // the page was reloaded, and the walk went on
        halt()
        let mine = turn, next = try Trail(hike: hike, state: state)
        guard await allowed() else { throw Refused.location }
        guard mine == turn else { return }
        (trail, self.hike, begun, resting, news, last, sure) = (next, id, .now, false, [], .distantPast, .distantPast)
        day = Self.calendar.string(from: .now)
        save()
        start()
        await alerts.prepare()
        Diary.add("following, with notifications \(alerts.allowed == true ? "on" : "off")")
        push()
    }

    func stop() {
        halt()
        kept[Self.key] = nil
    }

    private func halt() {
        turn += 1
        trail = nil
        gps.stopUpdatingLocation()
        gps.allowsBackgroundLocationUpdates = false
        alerts.expectNothing()
        alerts.clear()
    }

    /// The walk wasn't over after all.
    func resume() {
        trail?.resume()
        begun = .now
        start()
    }

    /// The app is on screen again.
    func awake() {
        alerts.clear()
        guard trail != nil else { return }
        if resting { begun = .now; resting = false; start() }
        push()
        Task { await alerts.prepare(); push() }      // you may have changed them in Settings
    }

    func save() {
        guard let trail else { return }
        saved = .now
        kept[Self.key] = #"{"hike":"\#(hike)","day":"\#(day)","sound":\#(alerts.sound),"state":\#(trail.state)}"#
    }

    // MARK: GPS

    private var permitted: Bool { [.authorizedWhenInUse, .authorizedAlways].contains(gps.authorizationStatus) }

    private func allowed() async -> Bool {
        if gps.authorizationStatus == .notDetermined {
            await withCheckedContinuation { prompts.append($0); gps.requestWhenInUseAuthorization() }
        }
        return permitted
    }

    private func start() {
        guard let trail, permitted, trail.view?.phase != "done" else { return }
        gps.allowsBackgroundLocationUpdates = true      // started on screen, so it carries on with the phone locked
        gps.startUpdatingLocation()
        if gps.accuracyAuthorization == .reducedAccuracy { gps.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Follow") }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        let waiting = prompts
        prompts = []
        waiting.forEach { $0.resume() }
        guard trail != nil else { return }
        if permitted { start(); push() } else { tell(#"{"refused":true}"#) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {}      // no GPS for now: it keeps trying, and the page says so

    func locationManager(_ manager: CLLocationManager, didUpdateLocations fixes: [CLLocation]) {
        guard let trail else { return }
        var happened = false
        for fix in fixes where fix.horizontalAccuracy >= 0 && fix.timestamp > begun.addingTimeInterval(-10) && fix.timestamp.timeIntervalSince(last) >= 1.5 {
            last = fix.timestamp
            heading = fix.speed > 0.5 && fix.course >= 0 ? fix.course : nil
            for event in trail.step(fix) {
                happened = true
                news.append((.now, event))
                Diary.add("\(event.kind)\(UIApplication.shared.applicationState == .active ? "" : ", not on screen")")
                alert(event, trail.view)
                if event.kind == "done" { gps.stopUpdatingLocation(); alerts.expectNothing() }
            }
            if fix.horizontalAccuracy <= 65 { putOffTheAlarm() }      // route.js doesn't judge worse ones either
        }
        if happened || saved.timeIntervalSinceNow < -10 { save() }
        rest()
        push()
    }

    /// You're told if no good position comes for a while, because then it can't warn you either.
    private func putOffTheAlarm() {
        guard alerts.allowed == true, sure.timeIntervalSinceNow < -min(30, patience / 4), trail?.view?.phase != "done" else { return }
        sure = .now
        alerts.expectMore(within: patience)
    }

    /// Saves the battery if you forgot to stop: you've gone well away from the route, it has been on all day, or you
    /// never got to the route.
    private func rest() {
        guard !resting, UIApplication.shared.applicationState == .background, let v = trail?.view, v.phase != "done" else { return }
        let far = v.phase == "off" && v.off > 2000, hours = ["wait", "before"].contains(v.phase) ? 4.0 : 12
        guard far || begun.timeIntervalSinceNow < -hours * 3600 else { return }
        resting = true
        Diary.add("stopped by itself")
        gps.stopUpdatingLocation()
        alerts.expectNothing()
        alerts.send(.quiet, "Stopped following", (far ? "You’re \(Words.far(v.off)) from the route." : "It has been on for \(Int(hours)) hours.") + " Open the app to carry on or stop.")
    }

    private func alert(_ event: Trail.Event, _ view: Trail.View?) {
        guard let words = Words(event, view) else { return }
        if UIApplication.shared.applicationState == .active { alerts.play(words.tone) } else { alerts.send(words.tone, words.title, words.body) }
    }

    /// Shows the page where you are. What happened while the phone was locked isn't replayed, unless it's fresh.
    private func push() {
        guard let trail, UIApplication.shared.applicationState != .background else { return }
        let fresh = news.filter { $0.at.timeIntervalSinceNow > -60 }.map(\.event)
        news = []
        let events = String(decoding: (try? JSONEncoder().encode(fresh)) ?? Data("[]".utf8), as: UTF8.self)
        tell(#"{"state":\#(trail.state),"events":\#(events),"heading":\#(heading.map { "\($0)" } ?? "null"),"mute":\#(alerts.allowed == false)}"#)
    }

    /// The date in Malta, as the web app writes it
    private static let calendar: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "Europe/Malta")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
}
