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
public class RidgeApplePlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "RidgeApplePlugin"
    public let jsName = "RidgeApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]

    // One sheet at a time. Touched on the main thread only.
    private var call: CAPPluginCall?
    private var nonce: String?
    private var controller: ASAuthorizationController?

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
            guard self.call == nil else { return call.reject("a sheet is already open", "busy") }
            guard let nonce = Self.makeNonce() else { return call.reject("no nonce", "failed") }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            // No name and no email.
            request.requestedScopes = []
            request.nonce = Self.sha256(nonce)
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.call = call
            self.nonce = nonce
            self.controller = controller
            controller.performRequests()
        }
    }

    // The sheet is over, one way or the other.
    private func end() -> (CAPPluginCall?, String?) {
        let ended = (call, nonce)
        call = nil
        nonce = nil
        controller = nil
        return ended
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        let (call, nonce) = end()
        guard let call, let nonce else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
              let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) })
        else { return call.reject("Apple handed back no token", "failed") }
        call.resolve(["identityToken": token, "nonce": nonce, "authorizationCode": code])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let (call, _) = end()
        // Closing the sheet is not a failure, and the page says nothing about it.
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        NSLog("RidgeApple ended: %@", String(describing: error))
        call?.reject(error.localizedDescription, cancelled ? "cancelled" : "failed", error)
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
