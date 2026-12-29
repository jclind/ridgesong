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
