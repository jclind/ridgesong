import SwiftUI
import Capacitor

// The page draws its own background up to the screen's edges and pads itself for the
// safe areas. iOS 26 and later put a blur or tint over whatever sits under the status
// bar, which showed as a gray band on a phone in dark mode. Hide it top and bottom.
final class ShellViewController: CAPBridgeViewController {
    // The app's own plugins, registered by hand because they live in the app and not in a package.
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RidgeHapticsPlugin())
        bridge?.registerPluginInstance(RidgeStorePlugin())
        bridge?.registerPluginInstance(RidgeAudioPlugin())
        bridge?.registerPluginInstance(RidgeRemindersPlugin())
        bridge?.registerPluginInstance(RidgeApplePlugin())
        bridge?.registerPluginInstance(RidgePianoPlugin())
    }

    // An iPad runs an iPhone's app in a window, and since iPadOS 26 draws the window's three dots over its
    // top left corner, where a page has its back button and a lesson its X. The page starts below them there.
    // The system calls the device a phone to such an app, so it is the model that says iPad.
    override func viewDidLoad() {
        super.viewDidLoad()
        if #available(iOS 26.0, *), UIDevice.current.model.hasPrefix("iPad") {
            additionalSafeAreaInsets.top = 28
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if #available(iOS 26.0, *), let scroll = webView?.scrollView {
            scroll.topEdgeEffect.isHidden = true
            scroll.bottomEdgeEffect.isHidden = true
        }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        ShellViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
