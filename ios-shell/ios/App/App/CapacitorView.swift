import SwiftUI
import Capacitor
import WebKit

final class GameViewController: CAPBridgeViewController {
    #if DEBUG && targetEnvironment(simulator)
    private var probe: SimulatorStatus?

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if let probe { view.window?.addSubview(probe) }
    }
    #endif

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SaveBridge())
        webView?.allowsBackForwardNavigationGestures = false
        #if DEBUG && targetEnvironment(simulator)
        // Simulator UI tests supply their own observation script. It is a
        // resource of the UI test runner only, never the game application.
        if let script = ProcessInfo.processInfo.environment["MVM_SIMULATOR_PROBE"],
           let webView {
            let status = SimulatorStatus(frame: CGRect(x: 8, y: 70, width: 12, height: 12))
            probe = status
            status.accessibilityIdentifier = "mvm-state"
            status.accessibilityLabel = "{}"
            status.isAccessibilityElement = true
            status.isUserInteractionEnabled = false
            // The coordinate-driven test only reads this one label. Skip
            // rebuilding the entire WebKit accessibility tree on each poll.
            webView.accessibilityElementsHidden = true
            let controller = webView.configuration.userContentController
            controller.add(status, name: "mvmStatus")
            controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
    }
}

#if DEBUG && targetEnvironment(simulator)
private final class SimulatorStatus: UILabel, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let label = message.body as? String else { return }
        accessibilityLabel = label
    }
}
#endif

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        GameViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
