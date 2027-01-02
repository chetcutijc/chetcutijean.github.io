import AudioToolbox
import AVFoundation
import UIKit
import UserNotifications

/// Gets your attention: a tone and a buzz with the app on screen, a notification with the phone locked.
final class Alerts {
    /// The sound files in the app. An iPhone only buzzes for a notification that has a sound, so "quiet" is a silent one.
    enum Tone: String { case off, risk, back, quiet }

    var sound = true
    private(set) var allowed = true
    private var player: AVAudioPlayer?

    /// Asks to send notifications, the first time only.
    func prepare() async {
        allowed = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    func play(_ tone: Tone) {
        UINotificationFeedbackGenerator().notificationOccurred(tone == .back ? .success : .warning)
        if tone == .off { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
        guard sound, tone != .quiet, let file = Bundle.main.url(forResource: tone.rawValue, withExtension: "wav") else { return }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, options: .duckOthers)      // heard with the silent switch on, and over music
        try? session.setActive(true)
        player = try? AVAudioPlayer(contentsOf: file)
        player?.play()
        Task { [player] in
            try? await Task.sleep(for: .seconds((player?.duration ?? 0) + 0.3))
            if player === self.player { self.player = nil; try? session.setActive(false, options: .notifyOthersOnDeactivation) }
        }
    }

    func send(_ tone: Tone, _ title: String, _ body: String) {
        let note = UNMutableNotificationContent()
        note.title = title
        note.body = body
        note.sound = UNNotificationSound(named: UNNotificationSoundName((sound ? tone : .quiet).rawValue + ".wav"))
        note.interruptionLevel = tone == .off || tone == .risk ? .timeSensitive : .active
        clear()      // what it said before is out of date
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: note, trigger: nil))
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
