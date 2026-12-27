import Capacitor
import Foundation
import UIKit
import UserNotifications

// The daily reminder. The page works out which days get one and what each says, from the
// log, and hands over the whole week each time; this sets them as single notifications,
// since iOS can't skip one day of a repeating one. The learner's choice is kept here in
// UserDefaults, because it belongs to the device as its notifications do, not to progress.
@objc(RidgeRemindersPlugin)
public class RidgeRemindersPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgeRemindersPlugin"
    public let jsName = "RidgeReminders"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]

    // Every reminder the app sets starts with this, so setting the week again removes only its own.
    private static let prefix = "ridgesong.daily."
    private static let choiceKey = "ridgesong.reminder"
    // When each reminder the app set was due, by ID, so a day whose reminder has fired gets no second one.
    private static let setKey = "ridgesong.reminder.set"
    private let center = UNUserNotificationCenter.current()

    private func answer(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .notDetermined: return "not-asked"
        case .denied: return "denied"
        default: return "granted"
        }
    }

    @objc func permission(_ call: CAPPluginCall) {
        center.getNotificationSettings { settings in
            call.resolve(["permission": self.answer(settings.authorizationStatus)])
        }
    }

    // Shows iOS's prompt the first time. After that iOS answers at once with what was said.
    @objc func request(_ call: CAPPluginCall) {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in
            self.center.getNotificationSettings { settings in
                call.resolve(["permission": self.answer(settings.authorizationStatus)])
            }
        }
    }

    @objc func load(_ call: CAPPluginCall) {
        if let text = UserDefaults.standard.string(forKey: Self.choiceKey) {
            call.resolve(["text": text])
        } else {
            call.resolve(["text": NSNull()])
        }
    }

    @objc func keep(_ call: CAPPluginCall) {
        guard let text = call.getString("text") else { return call.reject("no text") }
        UserDefaults.standard.set(text, forKey: Self.choiceKey)
        call.resolve()
    }

    // Replaces every reminder the app has set with the ones handed over. An empty list clears them.
    // It answers only once every add has landed, so the page never sets the next week over one
    // still being added, and a failed add is an error the page tries again.
    @objc func schedule(_ call: CAPPluginCall) {
        // The page's days are Gregorian, whatever calendar the phone shows.
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = .autoupdatingCurrent
        var requests: [UNNotificationRequest] = []
        for item in call.getArray("items", JSObject.self) ?? [] {
            guard let day = item["day"] as? String, let hour = item["hour"] as? Int, let minute = item["minute"] as? Int, let body = item["body"] as? String else { continue }
            let parts = day.split(separator: "-").compactMap { Int($0) }
            guard parts.count == 3 else { continue }
            var wall = DateComponents()
            wall.year = parts[0]
            wall.month = parts[1]
            wall.day = parts[2]
            wall.hour = hour
            wall.minute = minute
            // The instant from the Gregorian date, then said in the phone's own calendar, era and all,
            // which is the one a trigger matches by.
            guard let instant = gregorian.date(from: wall) else { continue }
            let when = Calendar.current.dateComponents([.era, .year, .month, .day, .hour, .minute], from: instant)
            let content = UNMutableNotificationContent()
            content.body = body
            content.sound = .default
            // One a day, so the day is the ID, and an add for a day already set replaces it.
            requests.append(UNNotificationRequest(identifier: Self.prefix + day, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
        center.getPendingNotificationRequests { pending in
            let waiting = Set(pending.map(\.identifier))
            let now = Date().timeIntervalSince1970
            let set = UserDefaults.standard.dictionary(forKey: Self.setKey) as? [String: Double] ?? [:]
            // A reminder that came due and is no longer waiting has gone out. Its day gets no other,
            // after a new time, or the hour that repeats when the clocks go back.
            let fired = set.filter { $0.value <= now && !waiting.contains($0.key) }
            let wanted = requests.filter { fired[$0.identifier] == nil }
            let keep = Set(wanted.map(\.identifier))
            let stale = waiting.filter { $0.hasPrefix(Self.prefix) && !keep.contains($0) }
            self.center.removePendingNotificationRequests(withIdentifiers: Array(stale))
            // Only a reminder that was added is recorded, so one that failed is never taken for one that went out.
            var due = fired.filter { $0.value > now - 2 * 86_400 }
            let group = DispatchGroup()
            let lock = NSLock()
            var failed: Error?
            for request in wanted {
                group.enter()
                self.center.add(request) { error in
                    lock.lock()
                    if let error {
                        failed = error
                    } else if let date = (request.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() {
                        due[request.identifier] = date.timeIntervalSince1970
                    }
                    lock.unlock()
                    group.leave()
                }
            }
            group.notify(queue: .global()) {
                UserDefaults.standard.set(due, forKey: Self.setKey)
                // The simulator check reads the reminders' days and words. Only a debug simulator build writes them.
                #if targetEnvironment(simulator)
                #if DEBUG
                NSLog("RidgeReminders set %d: %@", wanted.count, wanted.map { "\($0.identifier.dropFirst(Self.prefix.count)) \($0.content.body)" }.joined(separator: " | "))
                #endif
                #endif
                if let failed { return call.reject("add: \(failed.localizedDescription)") }
                call.resolve()
            }
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let address: String
            if #available(iOS 16.0, *) {
                address = UIApplication.openNotificationSettingsURLString
            } else {
                address = UIApplication.openSettingsURLString
            }
            if let url = URL(string: address) {
                UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }
}
