import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = join('ios', 'App', 'App');
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8');
const project = read('ios', 'App', 'App.xcodeproj', 'project.pbxproj');

describe('the iOS app, for Sign in with Apple', () => {
  it('has the entitlement, and both of its builds are signed with it', () => {
    expect(read(APP, 'App.entitlements')).toMatch(/<key>com\.apple\.developer\.applesignin<\/key>\s*<array>\s*<string>Default<\/string>\s*<\/array>/);
    expect(project.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g)).toHaveLength(2);
  });

  it('reads the team that signs it from a file git ignores, so the team is never in the repo', () => {
    // Xcode writes the team into the project when it is picked there. It belongs in the file beside Signing.xcconfig.
    expect(project).not.toMatch(/DEVELOPMENT_TEAM|DevelopmentTeam/);
    expect(project.match(/baseConfigurationReference = \w+ \/\* Signing\.xcconfig \*\/;/g)).toHaveLength(2);
    expect(read(APP, 'Signing.xcconfig')).toMatch(/^#include\? "Signing\.local\.xcconfig"$/m);
    expect(read(APP, 'Signing.xcconfig')).not.toMatch(/^\s*DEVELOPMENT_TEAM/m);
    expect(read('ios', '.gitignore').split('\n')).toContain('App/App/Signing.local.xcconfig');
  });

  it('builds the plugin and registers it beside the other four', () => {
    expect(project).toContain('RidgeApple.swift in Sources */,');
    const view = read(APP, 'CapacitorView.swift');
    for (const plugin of ['RidgeHapticsPlugin', 'RidgeStorePlugin', 'RidgeAudioPlugin', 'RidgeRemindersPlugin', 'RidgeApplePlugin']) expect(view, plugin).toContain(`bridge?.registerPluginInstance(${plugin}())`);
    const swift = read(APP, 'RidgeApple.swift');
    expect(swift).toContain('public let jsName = "RidgeApple"');
    expect(swift).toContain('CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)');
  });

  it("gives Apple the nonce's SHA-256 and the page the nonce itself, made fresh for each sheet", () => {
    const swift = read(APP, 'RidgeApple.swift');
    expect(swift).toContain('SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess');
    // One sheet at a time, shown over the app's own window or not at all.
    expect(swift).toContain('guard self.sheet == nil else { return call.reject("a sheet is already open", "busy") }');
    expect(swift).toContain('guard let window = self.bridge?.viewController?.view.window else { return call.reject("no window", "failed") }');
    expect(swift).not.toContain('ASPresentationAnchor()');
    // The plugin itself takes on none of the system's main-thread protocols, as the other four take on none.
    expect(swift).toMatch(/public class RidgeApplePlugin: CAPPlugin, CAPBridgedPlugin \{/);
    expect(swift).toContain('request.nonce = Self.sha256(nonce)');
    expect(swift).toContain('call.resolve(["identityToken": token, "nonce": nonce, "authorizationCode": code])');
    // Closing the sheet has its own word, so the page says nothing about it.
    expect(swift).toContain('cancelled ? "cancelled" : "failed"');
  });

  it("opens on the page's paper: a plain color, since iOS drops a launch picture over 25 MB and shows black in its place", () => {
    const paper = /--paper: #([0-9a-f]{6});/.exec(read('src', 'app.css'))?.[1] ?? '';
    const launch = read(APP, 'Base.lproj', 'LaunchScreen.storyboard');
    expect(launch).not.toContain('<imageView');
    const [red = 0, green = 0, blue = 0] = ['red', 'green', 'blue'].map((name) => Math.round(255 * Number(new RegExp(` ${name}="([\\d.]+)"`).exec(launch)?.[1])));
    expect([red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')).toBe(paper);
    // The web view is that color too, until the page has drawn. Left alone it is white, or black in dark mode.
    expect((JSON.parse(read('capacitor.config.json')) as { backgroundColor?: string }).backgroundColor?.toLowerCase()).toBe(`#${paper}`);
  });

  it("keeps Capacitor's own log to a debug build, since it prints what a plugin hands back, the sign-in's token and code among it", () => {
    // `debug` logs only in a build made for debugging, and `none` never. `production` would log in the app a learner runs.
    const config = JSON.parse(read('capacitor.config.json')) as { loggingBehavior?: string; ios?: { loggingBehavior?: string } };
    expect(['debug', 'none']).toContain(config.loggingBehavior);
    expect(config.ios?.loggingBehavior ?? config.loggingBehavior).not.toBe('production');
  });

  it('writes to the system log only in a debug build: a release build logs no reminder, no streak, and nothing of a sign-in', () => {
    for (const file of ['RidgeApple.swift', 'RidgeAudio.swift', 'RidgeHaptics.swift', 'RidgeReminders.swift', 'RidgeStore.swift', 'CapacitorView.swift', 'App.swift', 'AppDelegate.swift', 'SceneDelegate.swift']) {
      const lines = read(APP, file).split('\n');
      for (const [index, line] of lines.entries()) {
        if (!/\b(NSLog|print|os_log|debugPrint|dump)\(|Logger\(/.test(line) || /^\s*\/\//.test(line)) continue;
        expect(lines[index - 1]?.trim(), `${file}:${index + 1}`).toBe('#if DEBUG');
        expect(lines[index + 1]?.trim(), `${file}:${index + 1}`).toBe('#endif');
      }
    }
    // The condition is set for the debug build alone.
    expect(project).toContain('SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;');
    expect(project).toContain('SWIFT_ACTIVE_COMPILATION_CONDITIONS = "";');
  });

  it("starts its pages below the dots iPadOS draws over a window's top left corner, on an iPad alone", () => {
    expect(read(APP, 'CapacitorView.swift')).toMatch(/if #available\(iOS 26\.0, \*\), UIDevice\.current\.model\.hasPrefix\("iPad"\) \{\s*additionalSafeAreaInsets\.top = 28\s*\}/);
  });

  it('ships a privacy manifest that names what the app collects and tracks nobody', () => {
    expect(project).toContain('PrivacyInfo.xcprivacy in Resources */,');
    const manifest = read(APP, 'PrivacyInfo.xcprivacy');
    expect(manifest).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
    // The account's ID, the name a learner types, and the progress saved to the account are tied to the learner. A report about a question is not.
    // The name is the one the learner gives on the You page, which goes to the account with their progress. Apple hands over none.
    const types = [...manifest.matchAll(/<string>(NSPrivacyCollectedDataType[A-Z]\w+)<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<(true|false)\/>/g)].map((match) => [match[1], match[2], match[3]]);
    expect(types).toEqual([
      ['NSPrivacyCollectedDataTypeUserID', 'true', 'false'],
      ['NSPrivacyCollectedDataTypeName', 'true', 'false'],
      ['NSPrivacyCollectedDataTypeProductInteraction', 'true', 'false'],
      ['NSPrivacyCollectedDataTypeOtherUserContent', 'false', 'false'],
    ]);
    // No email, and nothing else of the kind.
    for (const word of ['EmailAddress', 'PhoneNumber', 'DeviceID', 'Location', 'Contacts', 'Advertising']) expect(manifest.includes(`NSPrivacyCollectedDataType${word}`), word).toBe(false);
    for (const purpose of manifest.matchAll(/<string>(NSPrivacyCollectedDataTypePurpose\w+)<\/string>/g)) expect(purpose[1]).toBe('NSPrivacyCollectedDataTypePurposeAppFunctionality');
  });

  it('says it uses no encryption of its own, which stays true while its only cryptography is a SHA-256 and the system\'s HTTPS', () => {
    expect(read(APP, 'Info.plist')).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
    // The pages are light only. Without this an older iOS in dark mode draws the clock white on paper.
    expect(read(APP, 'Info.plist')).toMatch(/<key>UIUserInterfaceStyle<\/key>\s*<string>Light<\/string>/);
    // A hash is not encryption. A cipher, a key, or a crypto package of the app's own would make the answer a new question.
    const swift = readdirSync(APP).filter((name) => name.endsWith('.swift')).map((name) => read(APP, name)).join('\n');
    expect(swift).not.toMatch(/AES|ChaChaPoly|SecKey|CCCrypt|Curve25519|P256|SymmetricKey|HMAC/);
    expect(swift.match(/import CryptoKit/g)).toHaveLength(1);
    expect(swift).toContain('SHA256.hash');
  });

  it("gives a reason for each of the system's listed calls the app's own code makes", () => {
    const manifest = read(APP, 'PrivacyInfo.xcprivacy');
    const reasons = Object.fromEntries([...manifest.matchAll(/<string>(NSPrivacyAccessedAPICategory\w+)<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>\s*<string>([\w.]+)<\/string>/g)].map((match) => [match[1], match[2]]));
    expect(reasons).toEqual({ NSPrivacyAccessedAPICategoryUserDefaults: 'CA92.1', NSPrivacyAccessedAPICategorySystemBootTime: '35F9.1' });
    // The two calls that need one, and where they are.
    expect(read(APP, 'RidgeReminders.swift')).toContain('UserDefaults.standard');
    expect(read(APP, 'RidgeAudio.swift')).toContain('mach_absolute_time()');
    // The page starts the player on a tap, ahead of the first sound.
    expect(read(APP, 'RidgeAudio.swift')).toContain('CAPPluginMethod(name: "wake", returnType: CAPPluginReturnPromise)');
    expect(read(APP, 'RidgeAudio.swift')).toMatch(/@objc func wake\(_ call: CAPPluginCall\) \{\s+queue\.async \{\s+self\.start\(\)/);
    // And no other of the listed kinds, anywhere in the app's own Swift: file times, free space, the keyboards, or the time since boot by another name.
    for (const file of ['RidgeApple.swift', 'RidgeAudio.swift', 'RidgeHaptics.swift', 'RidgeReminders.swift', 'RidgeStore.swift', 'CapacitorView.swift', 'App.swift', 'AppDelegate.swift', 'SceneDelegate.swift']) {
      expect(read(APP, file), file).not.toMatch(/creationDate|modificationDate|attributesOfItem|ModificationDateKey|CreationDateKey|\b[fl]?stat\(|statfs|getattrlist|volumeAvailableCapacity|systemFreeSize|systemSize|activeInputModes|systemUptime/);
      if (file !== 'RidgeReminders.swift') expect(read(APP, file), file).not.toContain('UserDefaults');
      if (file !== 'RidgeAudio.swift') expect(read(APP, file), file).not.toContain('mach_absolute_time');
    }
  });
});
