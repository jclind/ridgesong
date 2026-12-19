import Capacitor
import CoreHaptics
import UIKit

// A small Core Haptics player. The page sends a pattern as data: taps and held buzzes,
// each with a time, a strength and a sharpness, and two optional curves for the whole
// pattern: one turns its strength down over time, one shifts its sharpness. This plays it
// on the engine's clock, so the gaps inside a pattern don't depend on JavaScript timers.
//
// The patterns themselves live in the page, in src/native/haptics.ts. Nothing here knows their names.
@objc(RidgeHapticsPlugin)
public class RidgeHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgeHapticsPlugin"
    public let jsName = "RidgeHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "ridgesong.haptics")
    private var engine: CHHapticEngine?
    private var running = false
    private var players: [CHHapticPatternPlayer] = []
    private var lastError = ""
    private var played = 0

    private var supported: Bool { CHHapticEngine.capabilitiesForHardware().supportsHaptics }

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(appActive), name: UIApplication.didBecomeActiveNotification, object: nil)
        queue.async { self.ready() }
    }

    @objc private func appActive() {
        queue.async { self.ready() }
    }

    // Makes the engine once and starts it. The system stops it when the app leaves the
    // screen, so this runs again when the app comes back and before every pattern.
    private func ready() {
        guard supported else { return }
        if engine == nil {
            do {
                // With no audio session given, the engine keeps its own and leaves the web
                // view's sound alone.
                let made = try CHHapticEngine()
                made.playsHapticsOnly = true
                made.isAutoShutdownEnabled = false
                made.stoppedHandler = { [weak self] reason in
                    self?.queue.async {
                        self?.running = false
                        self?.lastError = "engine stopped, reason \(reason.rawValue)"
                    }
                }
                made.resetHandler = { [weak self] in
                    self?.queue.async {
                        self?.running = false
                        self?.players.removeAll()
                        self?.ready()
                    }
                }
                engine = made
            } catch {
                lastError = "engine: \(error.localizedDescription)"
                return
            }
        }
        guard !running, let engine = engine else { return }
        do {
            try engine.start()
            running = true
        } catch {
            lastError = "start: \(error.localizedDescription)"
        }
    }

    private func number(_ value: Any?, _ fallback: Double) -> Double {
        (value as? NSNumber)?.doubleValue ?? fallback
    }

    private func points(_ raw: [[Any]], low: Double, high: Double, fallback: Double) -> [CHHapticParameterCurve.ControlPoint] {
        raw.compactMap { pair -> CHHapticParameterCurve.ControlPoint? in
            guard pair.count == 2 else { return nil }
            return CHHapticParameterCurve.ControlPoint(relativeTime: max(0, self.number(pair[0], 0)), value: Float(min(high, max(low, self.number(pair[1], fallback)))))
        }
    }

    // One long curve becomes several short ones, each starting on the point the one before
    // ended on. A limit of 16 points a curve is often repeated and is not in Apple's
    // documentation. A Mac builds a pattern with a 64-point curve; no phone was tried. Runs
    // of 16 are safe either way.
    private func curves(_ id: CHHapticDynamicParameter.ID, _ all: [CHHapticParameterCurve.ControlPoint]) -> [CHHapticParameterCurve] {
        guard all.count > 1 else { return [] }
        var made: [CHHapticParameterCurve] = []
        var from = 0
        while from < all.count - 1 {
            let to = min(from + 15, all.count - 1)
            let start = all[from].relativeTime
            let run = all[from...to].map { CHHapticParameterCurve.ControlPoint(relativeTime: $0.relativeTime - start, value: $0.value) }
            made.append(CHHapticParameterCurve(parameterID: id, controlPoints: run, relativeTime: start))
            from = to
        }
        return made
    }

    @objc func play(_ call: CAPPluginCall) {
        let raw = call.getArray("events") as? [[String: Any]] ?? []
        let curve = call.getArray("curve") as? [[Any]] ?? []
        let sharp = call.getArray("sharp") as? [[Any]] ?? []
        let delay = call.getDouble("delay") ?? 0
        queue.async {
            var events: [CHHapticEvent] = []
            for item in raw {
                let at = max(0, self.number(item["t"], 0))
                let params = [
                    CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(min(1, max(0, self.number(item["i"], 0.6))))),
                    CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(min(1, max(0, self.number(item["s"], 0.5)))))
                ]
                let held = self.number(item["d"], 0)
                if held > 0 {
                    events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: params, relativeTime: at, duration: held))
                } else {
                    events.append(CHHapticEvent(eventType: .hapticTransient, parameters: params, relativeTime: at))
                }
            }
            // Strength is a multiplier from 0 to 1. Sharpness is added to each event's own, from -1 to 1.
            let points = self.points(curve, low: 0, high: 1, fallback: 1)
            let sharpPoints = self.points(sharp, low: -1, high: 1, fallback: 0)
            // What arrived, for the message when nothing can play: it shows the pattern got here whole.
            let got = "\(events.count) events, \(points.count) curve points, \(sharpPoints.count) sharpness points"
            self.ready()
            guard let engine = self.engine, self.running else {
                call.reject(self.supported ? "\(self.lastError.isEmpty ? "engine not running" : self.lastError) (\(got))" : "this device has no haptics (\(got))")
                return
            }
            guard !events.isEmpty else {
                call.resolve(["played": 0])
                return
            }
            let curves = self.curves(.hapticIntensityControl, points) + self.curves(.hapticSharpnessControl, sharpPoints)
            do {
                let pattern = try CHHapticPattern(events: events, parameterCurves: curves)
                let player = try engine.makePlayer(with: pattern)
                try player.start(atTime: delay > 0 ? engine.currentTime + delay : CHHapticTimeImmediate)
                self.players.append(player)
                if self.players.count > 24 { self.players.removeFirst(self.players.count - 24) }
                self.played += 1
                call.resolve(["played": events.count, "curves": curves.count, "length": pattern.duration])
            } catch {
                // A stopped engine says it is running until a player fails. Start it again
                // and try once more before giving up.
                self.running = false
                self.ready()
                do {
                    guard let again = self.engine, self.running else { throw error }
                    let player = try again.makePlayer(with: try CHHapticPattern(events: events, parameterCurves: curves))
                    try player.start(atTime: delay > 0 ? again.currentTime + delay : CHHapticTimeImmediate)
                    self.players.append(player)
                    self.played += 1
                    call.resolve(["played": events.count, "restarted": true])
                } catch {
                    self.lastError = "play: \(error.localizedDescription)"
                    call.reject(self.lastError)
                }
            }
        }
    }

    // Stops everything still to come, for a page that leaves before its pattern ends.
    @objc func stop(_ call: CAPPluginCall) {
        queue.async {
            for player in self.players { try? player.stop(atTime: CHHapticTimeImmediate) }
            self.players.removeAll()
            call.resolve()
        }
    }

    @objc func info(_ call: CAPPluginCall) {
        queue.async {
            call.resolve([
                "supported": self.supported,
                "engine": self.engine != nil,
                "running": self.running,
                "played": self.played,
                "lastError": self.lastError
            ])
        }
    }
}
