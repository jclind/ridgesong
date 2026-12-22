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
    @objc func schedule(_ call: CAPPluginCall) {
        let items = call.getArray("items", JSObject.self) ?? []
        center.getPendingNotificationRequests { pending in
            let ours = pending.map(\.identifier).filter { $0.hasPrefix(Self.prefix) }
            self.center.removePendingNotificationRequests(withIdentifiers: ours)
            var set: [String] = []
            for item in items {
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
                let id = Self.prefix + day
                let request = UNNotificationRequest(identifier: id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false))
                self.center.add(request)
                set.append("\(day) \(String(format: "%02d:%02d", hour, minute)) \(body)")
            }
            // The simulator check reads this from the log.
            NSLog("RidgeReminders set %d: %@", set.count, set.joined(separator: " | "))
            call.resolve()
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
