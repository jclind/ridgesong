import AVFAudio
import Capacitor
import UIKit

// The app's sound, played from the app's own process.
//
// WebKit plays a page's sound in a process of its own, with its own audio session, and the
// category set here does not reach it (WebKit bug 167788). From the page, sound can either
// play over other apps' audio and be muted by the silent switch, or sound under the switch
// and stop other audio. Played from here it does both: the Playback category with the
// mix-with-others option.
//
// The page keeps every voice. A piano note is made here from the same samples by the same
// rule as `piano` in `src/sound/voices.ts`: the nearest sample, sped up or slowed down, held
// at its level and let go on an exponential fall. Every other sound the page renders itself
// and hands over as a clip, which is kept under its name and played again by name.
@objc(RidgeAudioPlugin)
public class RidgeAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgeAudioPlugin"
    public let jsName = "RidgeAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "note", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clip", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "wake", returnType: CAPPluginReturnPromise)
    ]

    /** Every buffer is this format, so a player is connected once. */
    private static let rate = 44100.0
    private let format = AVAudioFormat(standardFormatWithSampleRate: RidgeAudioPlugin.rate, channels: 2)!
    /** Voices made at the start. A tune queues every note at once, so more are added as they're needed, and a sound waiting to play is never cut for another. */
    private static let firstVoices = 24
    /** The most voices there can be. Past this, the voice that started longest ago is taken. */
    private static let mostVoices = 160
    /** How many clips are kept. The page counts on fewer, so what it thinks is here is. */
    private static let keptClips = 64
    /** How many baked notes are kept, apart from the clips, so a long tune can't push the cues out. */
    private static let keptNotes = 48
    /** How long a hushed sound takes to fall silent, in seconds. */
    private static let hushTime = 0.1

    private let queue = DispatchQueue(label: "ridgesong.audio")
    /** Decoding the piano takes a while, so it runs here, and sounds asked for meanwhile aren't held up. */
    private let decoding = DispatchQueue(label: "ridgesong.audio.decode")
    private let engine = AVAudioEngine()
    private var players: [Voice] = []
    private var samples: [Int: AVAudioPCMBuffer] = [:]
    private var clips = Kept(most: RidgeAudioPlugin.keptClips)
    private var notes = Kept(most: RidgeAudioPlugin.keptNotes)
    private var lastError = ""
    private var played = 0
    /** The loudest sample heard since `info` last asked, for the checks. */
    private var peak: Float = 0

    private final class Voice {
        let node = AVAudioPlayerNode()
        var owner = ""
        /** True from when a sound is queued on it until it has played, or a hush has faded it out. */
        var busy = false
        var started = 0
    }

    /** Buffers by name, oldest out first. */
    private struct Kept {
        let most: Int
        private var buffers: [String: AVAudioPCMBuffer] = [:]
        private var order: [String] = []
        mutating func get(_ key: String) -> AVAudioPCMBuffer? {
            guard let found = buffers[key] else { return nil }
            order.removeAll { $0 == key }
            order.append(key)
            return found
        }
        mutating func put(_ key: String, _ buffer: AVAudioPCMBuffer) {
            buffers[key] = buffer
            order.removeAll { $0 == key }
            order.append(key)
            while order.count > most {
                buffers.removeValue(forKey: order.removeFirst())
            }
        }
    }

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(again), name: UIApplication.didBecomeActiveNotification, object: nil)
        // Headphones going in or out stop the engine, and change how long sound takes to reach the ear.
        center.addObserver(self, selector: #selector(again), name: .AVAudioEngineConfigurationChange, object: engine)
        center.addObserver(self, selector: #selector(routed), name: AVAudioSession.routeChangeNotification, object: nil)
        queue.async {
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
            } catch {
                self.lastError = "category: \(error.localizedDescription)"
            }
        }
    }

    // A phone call or another app stops the engine. Start again when it is over and when the
    // app comes back to the front.
    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
        queue.async { self.start() }
    }

    /** Starts the engine again, if it had been started: the app opening alone doesn't. */
    @objc private func again() {
        queue.async {
            if !self.players.isEmpty { self.start() }
        }
    }

    /** Tells the page the time to the ear has changed. */
    @objc private func routed() {
        queue.async { self.notifyListeners("change", data: ["latency": self.latency()]) }
    }

    /** The host clock in seconds, which `start` times are on. */
    private static func hostSeconds() -> Double {
        AVAudioTime.seconds(forHostTime: mach_absolute_time())
    }

    // The session goes active on the first tap or when a sound is about to play, so opening
    // the app alone never touches what another app is playing.
    private func start() {
        if players.isEmpty {
            for _ in 0..<RidgeAudioPlugin.firstVoices { addVoice() }
            engine.mainMixerNode.installTap(onBus: 0, bufferSize: 2048, format: nil) { [weak self] buffer, _ in
                guard let data = buffer.floatChannelData else { return }
                var loudest: Float = 0
                for channel in 0..<Int(buffer.format.channelCount) {
                    for i in 0..<Int(buffer.frameLength) { loudest = max(loudest, abs(data[channel][i])) }
                }
                self?.queue.async { self?.peak = max(self?.peak ?? 0, loudest) }
            }
        }
        guard !engine.isRunning else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
            try engine.start()
            lastError = ""
        } catch {
            lastError = "start: \(error.localizedDescription)"
        }
    }

    @discardableResult private func addVoice() -> Voice {
        let voice = Voice()
        engine.attach(voice.node)
        engine.connect(voice.node, to: engine.mainMixerNode, format: format)
        players.append(voice)
        return voice
    }

    /** How long a sound takes to reach the ear once it plays, in seconds. */
    private func latency() -> Double {
        let session = AVAudioSession.sharedInstance()
        return session.outputLatency + session.ioBufferDuration
    }

    private func facts() -> [String: Any] {
        let session = AVAudioSession.sharedInstance()
        let heard = peak
        peak = 0
        return [
            "running": engine.isRunning,
            "category": session.category.rawValue.replacingOccurrences(of: "AVAudioSessionCategory", with: ""),
            "mixes": session.categoryOptions.contains(.mixWithOthers),
            "latency": latency(),
            "piano": samples.count,
            "voices": players.count,
            "played": played,
            "peak": Double(heard),
            "lastError": lastError
        ]
    }

    // MARK: The page's calls

    /// Decodes the piano's samples from the app's copy of the site: `samples` is a list of
    /// `{ anchor, path }`, the path from the site's root.
    @objc func load(_ call: CAPPluginCall) {
        let asked = call.getArray("samples", JSObject.self) ?? []
        decoding.async {
            var missing: [String] = []
            var decoded: [Int: AVAudioPCMBuffer] = [:]
            for item in asked {
                guard let anchor = item["anchor"] as? Int, let path = item["path"] as? String else { continue }
                guard let url = Bundle.main.url(forResource: "public/" + path.trimmingCharacters(in: CharacterSet(charactersIn: "/.")), withExtension: nil),
                      let buffer = self.decode(url) else {
                    missing.append(path)
                    continue
                }
                decoded[anchor] = buffer
            }
            self.queue.async {
                self.samples.merge(decoded) { have, _ in have }
                if missing.isEmpty {
                    call.resolve(self.facts())
                } else {
                    self.lastError = "no sample \(missing.joined(separator: ", "))"
                    call.reject(self.lastError)
                }
            }
        }
    }

    /// A piano note. `start` is when, on the host clock in seconds (see `clock`). `length`,
    /// `amp`, `at` and `release` are `piano`'s in `voices.ts`.
    @objc func note(_ call: CAPPluginCall) {
        let midi = call.getInt("midi") ?? 60
        let length = call.getDouble("length") ?? 1.4
        let amp = call.getDouble("amp") ?? 0.22
        let at = call.getDouble("at") ?? 0.8
        let release = call.getDouble("release") ?? 0.16
        let start = call.getDouble("start") ?? 0
        let owner = call.getString("owner") ?? ""
        queue.async {
            let key = "note \(midi) \(length) \(amp) \(at) \(release)"
            guard let buffer = self.notes.get(key) ?? self.bake(midi: midi, length: length, amp: amp, at: at, release: release).map({ made in
                self.notes.put(key, made)
                return made
            }) else {
                call.reject("the piano has not loaded")
                return
            }
            self.schedule(buffer, start: start, owner: owner)
            call.resolve()
        }
    }

    /// Keeps a clip the page rendered, under `key`, and plays it. `pcm` is base64 of 16-bit
    /// little-endian samples, `channels` of them interleaved, at 44100 Hz.
    @objc func clip(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let text = call.getString("pcm"), let bytes = Data(base64Encoded: text) else {
            call.reject("a clip needs a key and its samples")
            return
        }
        let channels = max(1, min(2, call.getInt("channels") ?? 1))
        let start = call.getDouble("start") ?? 0
        let owner = call.getString("owner") ?? ""
        let plays = call.getBool("plays") ?? true
        queue.async {
            guard let buffer = self.unpack(bytes, channels: channels) else {
                call.reject("the clip's samples could not be read")
                return
            }
            self.clips.put(key, buffer)
            if plays { self.schedule(buffer, start: start, owner: owner) }
            call.resolve()
        }
    }

    /// Plays a clip kept under `key`. Answers `missing` when it isn't kept, and the page sends it again.
    @objc func play(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else {
            call.reject("play needs a key")
            return
        }
        let start = call.getDouble("start") ?? 0
        let owner = call.getString("owner") ?? ""
        queue.async {
            guard let buffer = self.clips.get(key) else {
                call.resolve(["missing": true])
                return
            }
            self.schedule(buffer, start: start, owner: owner)
            call.resolve(["missing": false])
        }
    }

    /// Stops what `owner` queued: what is playing falls silent quickly, and what hasn't started never does.
    @objc func hush(_ call: CAPPluginCall) {
        let owner = call.getString("owner") ?? ""
        queue.async {
            let mine = self.players.filter { $0.busy && $0.owner == owner }
            for voice in mine {
                // It stays busy, with no owner, until it has faded, so no new sound takes it mid-fade.
                voice.owner = ""
                let node = voice.node
                let started = voice.started
                let steps = 10
                for step in 1...steps {
                    self.queue.asyncAfter(deadline: .now() + RidgeAudioPlugin.hushTime * Double(step) / Double(steps)) {
                        guard voice.started == started else { return }
                        if step == steps {
                            node.stop()
                            node.volume = 1
                            voice.busy = false
                        } else {
                            node.volume = Float(1 - Double(step) / Double(steps))
                        }
                    }
                }
            }
            call.resolve()
        }
    }

    @objc func info(_ call: CAPPluginCall) {
        queue.async { call.resolve(self.facts()) }
    }

    /// The host clock now, in seconds, so the page can say when a sound starts on it. Answered
    /// straight from the bridge's thread, so the answer is as fresh as it can be.
    @objc func clock(_ call: CAPPluginCall) {
        call.resolve(["now": RidgeAudioPlugin.hostSeconds()])
    }

    /// Starts the engine ahead of the first sound. The page calls it on a tap: starting takes
    /// long enough that a sound which had to wait for it would be heard late.
    @objc func wake(_ call: CAPPluginCall) {
        queue.async {
            self.start()
            call.resolve(["running": self.engine.isRunning])
        }
    }

    // MARK: Making and playing buffers

    private func schedule(_ buffer: AVAudioPCMBuffer, start at: Double, owner: String) {
        start()
        guard engine.isRunning else { return }
        // A free voice, a new one, or past the most, the one that started longest ago.
        guard let voice = players.first(where: { !$0.busy }) ?? (players.count < RidgeAudioPlugin.mostVoices ? addVoice() : players.min(by: { $0.started < $1.started })) else { return }
        played += 1
        voice.started = played
        voice.busy = true
        voice.owner = owner
        let node = voice.node
        node.stop()
        node.volume = 1
        let mine = played
        node.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { [weak self] _ in
            self?.queue.async {
                if voice.started == mine {
                    voice.busy = false
                    voice.owner = ""
                }
            }
        }
        if at > RidgeAudioPlugin.hostSeconds() + 0.002 {
            node.play(at: AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: at)))
        } else {
            node.play()
        }
    }

    /// A sample file, read whole and made the shared format.
    private func decode(_ url: URL) -> AVAudioPCMBuffer? {
        guard let file = try? AVAudioFile(forReading: url),
              let read = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
              (try? file.read(into: read)) != nil else { return nil }
        if read.format == format { return read }
        guard let converter = AVAudioConverter(from: read.format, to: format) else { return nil }
        let frames = AVAudioFrameCount(Double(read.frameLength) * RidgeAudioPlugin.rate / read.format.sampleRate) + 1
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return nil }
        var given = false
        var failed: NSError?
        converter.convert(to: out, error: &failed) { _, status in
            if given {
                status.pointee = .endOfStream
                return nil
            }
            given = true
            status.pointee = .haveData
            return read
        }
        return failed == nil ? out : nil
    }

    /// `piano` in `voices.ts`, as numbers: the nearest sample at `2 ** ((midi - anchor) / 12)`
    /// times its speed, held at `amp * 3` (1.2 at most) until `length * at`, then falling on a
    /// time constant of `release`, and cut off `max(1.2, release * 8)` after the let-go.
    private func bake(midi: Int, length: Double, amp: Double, at: Double, release: Double) -> AVAudioPCMBuffer? {
        guard let anchor = samples.keys.min(by: { abs($0 - midi) < abs($1 - midi) || (abs($0 - midi) == abs($1 - midi) && $0 < $1) }),
              let sample = samples[anchor], let from = sample.floatChannelData else { return nil }
        let speed = pow(2, Double(midi - anchor) / 12)
        let letGo = length * at
        let seconds = letGo + max(1.2, release * 8)
        let frames = Int(seconds * RidgeAudioPlugin.rate)
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)), let to = out.floatChannelData else { return nil }
        out.frameLength = AVAudioFrameCount(frames)
        let have = Int(sample.frameLength)
        let level = Float(min(1.2, amp * 3))
        let channels = Int(format.channelCount)
        let source = Int(sample.format.channelCount)
        for i in 0..<frames {
            let t = Double(i) / RidgeAudioPlugin.rate
            let gain = t < letGo ? level : level * Float(exp(-(t - letGo) / release))
            let place = Double(i) * speed
            let low = Int(place)
            let mixBy = Float(place - Double(low))
            for channel in 0..<channels {
                let line = from[min(channel, source - 1)]
                let a = low < have ? line[low] : 0
                let b = low + 1 < have ? line[low + 1] : 0
                to[channel][i] = (a + (b - a) * mixBy) * gain
            }
        }
        return out
    }

    /// 16-bit samples, interleaved, as a buffer in the shared format. One channel plays in both ears.
    private func unpack(_ bytes: Data, channels: Int) -> AVAudioPCMBuffer? {
        let frames = bytes.count / 2 / channels
        guard frames > 0, let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)), let to = out.floatChannelData else { return nil }
        out.frameLength = AVAudioFrameCount(frames)
        bytes.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            let values = raw.bindMemory(to: Int16.self)
            for i in 0..<frames {
                for channel in 0..<2 {
                    let value = Int16(littleEndian: values[i * channels + min(channel, channels - 1)])
                    to[channel][i] = Float(value) / 32768
                }
            }
        }
        return out
    }
}
