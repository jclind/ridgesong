import { readFileSync } from 'node:fs';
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
    expect(swift).toContain('request.nonce = Self.sha256(nonce)');
    expect(swift).toContain('call.resolve(["identityToken": token, "nonce": nonce, "authorizationCode": code])');
    // Closing the sheet has its own word, so the page says nothing about it.
    expect(swift).toContain('cancelled ? "cancelled" : "failed"');
  });

  it('ships a privacy manifest that names what the app collects and tracks nobody', () => {
    expect(project).toContain('PrivacyInfo.xcprivacy in Resources */,');
    const manifest = read(APP, 'PrivacyInfo.xcprivacy');
    expect(manifest).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
    // The account's ID and the progress saved to it are tied to the learner. A report about a question is not.
    const types = [...manifest.matchAll(/<string>(NSPrivacyCollectedDataType[A-Z]\w+)<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<(true|false)\/>/g)].map((match) => [match[1], match[2], match[3]]);
    expect(types).toEqual([
      ['NSPrivacyCollectedDataTypeUserID', 'true', 'false'],
      ['NSPrivacyCollectedDataTypeProductInteraction', 'true', 'false'],
      ['NSPrivacyCollectedDataTypeOtherUserContent', 'false', 'false'],
    ]);
    // No name, no email, and nothing else of the kind.
    for (const word of ['Name', 'EmailAddress', 'PhoneNumber', 'DeviceID', 'Location', 'Contacts', 'Advertising']) expect(manifest.includes(`NSPrivacyCollectedDataType${word}`), word).toBe(false);
    for (const purpose of manifest.matchAll(/<string>(NSPrivacyCollectedDataTypePurpose\w+)<\/string>/g)) expect(purpose[1]).toBe('NSPrivacyCollectedDataTypePurposeAppFunctionality');
  });

  it("gives a reason for each of the system's listed calls the app's own code makes", () => {
    const manifest = read(APP, 'PrivacyInfo.xcprivacy');
    const reasons = Object.fromEntries([...manifest.matchAll(/<string>(NSPrivacyAccessedAPICategory\w+)<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>\s*<string>([\w.]+)<\/string>/g)].map((match) => [match[1], match[2]]));
    expect(reasons).toEqual({ NSPrivacyAccessedAPICategoryUserDefaults: 'CA92.1', NSPrivacyAccessedAPICategorySystemBootTime: '35F9.1' });
    // The two calls that need one, and where they are.
    expect(read(APP, 'RidgeReminders.swift')).toContain('UserDefaults.standard');
    expect(read(APP, 'RidgeAudio.swift')).toContain('mach_absolute_time()');
  });
});
