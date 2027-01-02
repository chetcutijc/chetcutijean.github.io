# Malta Hikes for iPhone

The web app in [`../hikes`](../hikes), packed into an iPhone app, plus what a web page can't do:

- **Follows the walk with the phone locked.** It uses GPS in the background, with Apple's blue location sign showing. It asks for location only while you use the app, never "always".
- **Warns you when you leave the route.** A notification with a loud tone and a buzz, and another when you're back. It also warns before an official falling-rock area and tells you when the walk is done.
- **Hands the route to Garmin Connect.** Add to Garmin opens the share sheet with the GPX file.

It isn't in the App Store, and nobody has run it on a real iPhone yet.

## How it fits together

| File | What it does |
| --- | --- |
| `App/Page.swift` | shows the web app, and answers what it asks for |
| `App/bridge.js` | the web app's side of that: `window.Phone` |
| `App/Walk.swift` | GPS, and what to do about what happens on the way |
| `App/Trail.swift` | runs `../hikes/route.js`, which decides whether you've left the route |
| `App/Alerts.swift` | sounds, buzzes, notifications and their words |
| `App/Kept.swift` | saves the plan, the walks and the walk in progress |
| `App/Diary.swift` | notes what happened, never where, for finding faults |
| `web.sh` | packs the web app into the iPhone app on every build |

There is one copy of the routes, the map, the screens and the route logic, in `../hikes`. Change them there, and the next build of the iPhone app has them. Unlike the web app, an installed iPhone app only changes when it's updated.

If no good position comes for 10 minutes, a notification says so, because without one it can't warn you. That also covers iOS closing the app in your pocket. If you go home without stopping, the GPS switches itself off once you're more than 2 km from the route, after 12 hours, or after 4 if you never got to the route. If iOS closes the app in the middle of a walk, it offers to carry on when you open it.

## What leaves the phone

Nothing about you. The app fetches the forecast from open-meteo.com and the notices from this website, and asks for the same three spots whoever you are. Your position, plan and walks stay on the phone.

## Testing

[`hikes-app.yml`](../.github/workflows/hikes-app.yml) builds the app on GitHub's Mac and tries it on a simulated iPhone: all 49 routes, a walk with the phone locked, leaving the route, closing the app half way, going home without stopping, and sharing a route. Start it from the Actions tab: Hikes app, Run workflow. It takes about 25 minutes, GitHub may not have a Mac free at busy times, and the screenshots stay for a week.

Pick `macos-26` for iOS 26, which tests everything. With `xcode-27` for iOS 27 it skips the alert for missing positions, because a simulated iPhone with iOS 27 refuses notifications set for later.

A simulated iPhone can't show how much battery a walk takes, how good the GPS is under a cliff, whether a buzz is felt through a pocket, or how Garmin Connect takes the file.

## Putting it on a phone

With a Mac: open `MaltaHikes.xcodeproj` in Xcode 27, pick your team under Signing & Capabilities, and press Run with the iPhone plugged in. A free Apple Account is enough to try it, but the app stops opening after 7 days until you run it again. If Xcode says your account can't use Time Sensitive Notifications, remove that capability. The alerts still come, except while a Focus such as Do Not Disturb is on.

Without a Mac, or for the App Store, you need Apple's paid developer programme.
