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
        var requests: [UNNotificationRequest] = []
        var said: [String] = []
        for item in call.getArray("items", JSObject.self) ?? [] {
            guard let day = item["day"] as? String, let hour = item["hour"] as? Int, let minute = item["minute"] as? Int, let body = item["body"] as? String else { continue }
            let parts = day.split(separator: "-").compactMap { Int($0) }
            guard parts.count == 3 else { continue }
            var when = DateComponents()
            when.year = parts[0]
            when.month = parts[1]
            when.day = parts[2]
            when.hour = hour
            when.minute = minute
            let content = UNMutableNotificationContent()
            content.body = body
            content.sound = .default
            // One a day, so the day is the ID, and an add for a day already set replaces it.
            requests.append(UNNotificationRequest(identifier: Self.prefix + day, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
            said.append("\(day) \(String(format: "%02d:%02d", hour, minute)) \(body)")
        }
        let keep = Set(requests.map(\.identifier))
        center.getPendingNotificationRequests { pending in
            let stale = pending.map(\.identifier).filter { $0.hasPrefix(Self.prefix) && !keep.contains($0) }
            self.center.removePendingNotificationRequests(withIdentifiers: stale)
            let group = DispatchGroup()
            var failed: Error?
            let lock = NSLock()
            for request in requests {
                group.enter()
                self.center.add(request) { error in
                    if let error {
                        lock.lock()
                        failed = error
                        lock.unlock()
                    }
                    group.leave()
                }
            }
            group.notify(queue: .global()) {
                // The simulator check reads this from the log.
                NSLog("RidgeReminders set %d: %@", requests.count, said.joined(separator: " | "))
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
