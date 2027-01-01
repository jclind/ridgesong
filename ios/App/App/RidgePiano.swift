import Capacitor
import CoreMIDI
import UIKit

// A piano plugged into the phone. iOS gives a web page no MIDI, so the app listens with Core MIDI and hands the
// page each message's three bytes. It hears every piano there is, and ones plugged in later. Cables need no permission.
@objc(RidgePianoPlugin)
public class RidgePianoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgePianoPlugin"
    public let jsName = "RidgePiano"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise)]

    // Everything but the keys themselves runs on the main thread: Core MIDI reports a piano plugged in later
    // through the run loop of the thread that made the client, and a queue's thread has none.
    private var client = MIDIClientRef()
    private var port = MIDIPortRef()
    private var wired = Set<MIDIEndpointRef>()

    override public func load() {
        // A piano plugged in while the app was away.
        NotificationCenter.default.addObserver(self, selector: #selector(look), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    /// Starts listening, once, and answers with the pianos plugged in now.
    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return call.reject("The app is closing") }
            if self.client == 0 {
                let made = MIDIClientCreateWithBlock("Ridgesong" as CFString, &self.client) { [weak self] message in
                    guard message.pointee.messageID == .msgSetupChanged else { return }
                    DispatchQueue.main.async { self?.look() }
                }
                guard made == noErr else {
                    self.client = 0
                    return call.reject("No MIDI client: \(made)")
                }
                let opened = MIDIInputPortCreateWithProtocol(self.client, "Keys" as CFString, ._1_0, &self.port) { [weak self] events, _ in
                    self?.hear(events)
                }
                guard opened == noErr else {
                    MIDIClientDispose(self.client)
                    self.client = 0
                    return call.reject("No MIDI port: \(opened)")
                }
            }
            self.wire()
            call.resolve(["names": self.names()])
        }
    }

    /// Looks for pianos that came or went, and tells the page when any did.
    @objc private func look() {
        guard client != 0 else { return }
        let before = wired
        wire()
        if wired != before { notifyListeners("found", data: ["names": names()]) }
    }

    /// Connects each source not connected yet, and forgets the ones that are gone.
    private func wire() {
        // Some keyboards show a second input, which carries their buttons to music software and no keys.
        let sources = Set((0..<MIDIGetNumberOfSources()).map { MIDIGetSource($0) }.filter { self.name($0).range(of: "InControl|\\bDAW\\b", options: [.regularExpression, .caseInsensitive]) == nil })
        wired.formIntersection(sources)
        for source in sources.subtracting(wired) where MIDIPortConnectSource(port, source, nil) == noErr { wired.insert(source) }
    }

    private func names() -> [String] {
        wired.map(name).sorted()
    }

    private func name(_ source: MIDIEndpointRef) -> String {
        var name: Unmanaged<CFString>?
        guard MIDIObjectGetStringProperty(source, kMIDIPropertyDisplayName, &name) == noErr else { return "Piano" }
        return name?.takeRetainedValue() as String? ?? "Piano"
    }

    /// Runs on Core MIDI's own thread. The port asks for MIDI 1.0, where a key or a pedal is one word of type 2.
    private func hear(_ events: UnsafePointer<MIDIEventList>) {
        for packet in events.unsafeSequence() {
            for word in packet.sequence() where word >> 28 == 0x2 {
                notifyListeners("message", data: ["bytes": [Int(word >> 16 & 0xFF), Int(word >> 8 & 0xFF), Int(word & 0xFF)]])
            }
        }
    }
}
