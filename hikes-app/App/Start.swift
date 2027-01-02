import UIKit

/*
  Malta Hikes for iPhone. The screens are the web app in ../hikes, packed into the app. What a web
  page can't do is done here: following a walk with the phone locked, lock-screen alerts, and handing
  a route to Garmin Connect.

    Page.swift     shows the web app and answers what it asks for
    bridge.js      the web app's side of that
    Walk.swift     GPS, and what to do about what happens on the way
    Trail.swift    runs hikes/route.js, which decides whether you've left the route
    Alerts.swift   sounds, buzzes and notifications
    Kept.swift     saves the plan, the walks and the walk in progress
    Diary.swift    notes what happened, for finding faults
*/
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let scene = UISceneConfiguration(name: nil, sessionRole: session.role)
        scene.delegateClass = SceneDelegate.self
        return scene
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let page = Page()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = page
        window.makeKeyAndVisible()
        self.window = window
    }

    func sceneDidBecomeActive(_ scene: UIScene) { page.awake() }
    func sceneDidEnterBackground(_ scene: UIScene) { page.asleep() }
}
