import AudioToolbox
import AVFoundation
import UIKit
import UserNotifications

/// Gets your attention: a tone and a buzz with the app on screen, a notification with the phone locked.
final class Alerts {
    /// The sound files in the app. An iPhone only buzzes for a notification that has a sound, so "quiet" is a silent one.
    enum Tone: String { case off, risk, back, quiet }

    var sound = true
    private(set) var allowed: Bool?      // nil until you've been asked
    private var asking: Task<Bool, Never>?
    private var tones = 0

    /// Asks to send notifications, the first time only. The question waits for the one about location to close.
    func prepare() async {
        let question = asking ?? Task {
            while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(250)) }
            return (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
        }
        asking = question
        allowed = await question.value
        asking = nil
    }

    func play(_ tone: Tone) {
        UINotificationFeedbackGenerator().notificationOccurred(tone == .back ? .success : .warning)
        if tone == .off { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
        guard sound, tone != .quiet, let file = Bundle.main.url(forResource: tone.rawValue, withExtension: "wav") else { return }
        tones += 1
        let mine = tones
        Task.detached {      // switching the sound on and off can take a moment, so not on the main thread
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, options: .duckOthers)      // heard with the silent switch on, and over music
            try? session.setActive(true)
            guard let player = try? AVAudioPlayer(contentsOf: file) else { return }
            player.play()
            try? await Task.sleep(for: .seconds(player.duration + 0.3))
            if await self.tones == mine { try? session.setActive(false, options: .notifyOthersOnDeactivation) }      // unless another tone has started
        }
    }

    func send(_ tone: Tone, _ title: String, _ body: String) { add(tone, title, body) }

    /// Set again at every good position, so it only goes off when they stop coming: there's no GPS, or iOS closed the app.
    func expectMore(within seconds: TimeInterval) {
        add(.risk, "Not sure where you are", "No good position for \(Int((seconds / 60).rounded(.up))) minutes, so it can’t warn you if you leave the route. Open the app to check.", after: seconds)
    }

    func expectNothing() { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.lost]) }

    // Each replaces the one before with the same name, because what that said is out of date.
    private static let latest = "latest", lost = "lost"

    private func add(_ tone: Tone, _ title: String, _ body: String, after seconds: TimeInterval? = nil) {
        guard allowed == true else { return }      // if one comes before the answer, iOS 27 goes on turning them away
        let note = UNMutableNotificationContent()
        note.title = title
        note.body = body
        note.sound = UNNotificationSound(named: UNNotificationSoundName((sound ? tone : .quiet).rawValue + ".wav"))
        note.interruptionLevel = tone == .off || tone == .risk ? .timeSensitive : .active
        let later = seconds != nil, trigger = seconds.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: later ? Self.lost : Self.latest, content: note, trigger: trigger)) { error in
            if let error { Diary.add("couldn’t notify, \(title): \(error.localizedDescription)") } else if !later { Diary.add("notified: \(title)") }
        }
    }

    func clear() { UNUserNotificationCenter.current().removeAllDeliveredNotifications() }
}

/// What a notification says. The web page words the same things for the screen in hikes/live.js.
struct Words: Equatable {
    var tone: Alerts.Tone
    var title: String
    var body: String

    /// Nil for what isn't worth a buzz.
    init?(_ event: Trail.Event, _ view: Trail.View?) {
        let ahead = view.map { "\(Self.far($0.next.metres)) to \($0.next.name ?? "the end")." } ?? ""
        switch event.kind {
        case "off":
            self.init(tone: .off, title: event.again == true ? "You’re still off the route" : "You’ve left the route", body: "It’s \(Self.far(event.metres ?? 0)) to the \(event.direction ?? "side").")
        case "back":
            self.init(tone: .back, title: "Back on the route", body: ahead)
        case "risk":
            let length = event.length ?? 0
            self.init(tone: .risk, title: event.name ?? "Falling rocks", body: "This is an official falling-rock area\(length > 150 ? ", beside the route for the next \(Self.far(length))" : ""). Stay on the route and back from the edge.")
        case "done":
            self.init(tone: .back, title: "That’s the walk done", body: "\(Self.far(view?.walked ?? 0)). Open the app to save it.")
        default:
            return nil
        }
    }

    private init(tone: Alerts.Tone, title: String, body: String) { (self.tone, self.title, self.body) = (tone, title, body) }

    static func far(_ metres: Double) -> String {
        if metres >= 950 { return String(format: "%.1f km", metres / 1000) }
        let step = metres < 300 ? 10.0 : 50.0
        return "\(max(10, Int((metres / step).rounded() * step))) m"
    }
}
