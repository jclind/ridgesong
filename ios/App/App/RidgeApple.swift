import AuthenticationServices
import Capacitor
import CryptoKit
import Foundation

// Sign in with Apple, as the system's own sheet. The page asks for it and is handed three
// things: the identity token, the nonce the token was made for, and the authorization
// code. The page signs in to the account's server with the first two, and the code is
// what lets the server tell Apple the app's access is over when an account is deleted.
//
// The request asks for no scopes, so Apple hands over no name and no email, and nothing
// here reads either.
//
// The nonce is made here, fresh for each sheet. Apple is given its SHA-256 and puts that
// in the token, and the server checks the token against the nonce itself, so a token
// taken from one sheet can't be used again.
@objc(RidgeApplePlugin)
public class RidgeApplePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RidgeApplePlugin"
    public let jsName = "RidgeApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]

    // One sheet at a time. Touched on the main thread only.
    private var sheet: AppleSheet?

    // 32 random bytes as hex, or nil when the system has none to give.
    private static func makeNonce() -> String? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    private static func sha256(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.sheet == nil else { return call.reject("a sheet is already open", "busy") }
            // The sheet shows over the app's own window. With none, there is nowhere to show it.
            guard let window = self.bridge?.viewController?.view.window else { return call.reject("no window", "failed") }
            guard let nonce = Self.makeNonce() else { return call.reject("no nonce", "failed") }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            // No name and no email.
            request.requestedScopes = []
            request.nonce = Self.sha256(nonce)
            let sheet = AppleSheet(request: request, over: window) { [weak self] result in
                self?.sheet = nil
                switch result {
                case let .success(credential):
                    guard let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
                          let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) })
                    else { return call.reject("Apple handed back no token", "failed") }
                    call.resolve(["identityToken": token, "nonce": nonce, "authorizationCode": code])
                case let .failure(error):
                    // Closing the sheet is not a failure, and the page says nothing about it.
                    let cancelled = (error as? ASAuthorizationError)?.code == .canceled
                    #if DEBUG
                    NSLog("RidgeApple ended: %@", String(describing: error))
                    #endif
                    call.reject(error.localizedDescription, cancelled ? "cancelled" : "failed", error)
                }
            }
            self.sheet = sheet
            sheet.show()
        }
    }
}

// One showing of the sheet. The system's delegate calls belong to the main thread, so they
// are kept in this object and out of the plugin, which Capacitor calls from a queue of its own.
private final class AppleSheet: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let controller: ASAuthorizationController
    private let window: UIWindow
    private var ended: ((Result<ASAuthorizationAppleIDCredential, Error>) -> Void)?

    init(request: ASAuthorizationAppleIDRequest, over window: UIWindow, ended: @escaping (Result<ASAuthorizationAppleIDCredential, Error>) -> Void) {
        controller = ASAuthorizationController(authorizationRequests: [request])
        self.window = window
        self.ended = ended
        super.init()
        controller.delegate = self
        controller.presentationContextProvider = self
    }

    func show() {
        controller.performRequests()
    }

    // Said once, whichever way the sheet ends.
    private func end(_ result: Result<ASAuthorizationAppleIDCredential, Error>) {
        let tell = ended
        ended = nil
        tell?(result)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else {
            return end(.failure(ASAuthorizationError(.invalidResponse)))
        }
        end(.success(credential))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        end(.failure(error))
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window
    }
}
