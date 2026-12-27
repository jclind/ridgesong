/**
 * The site's Content-Security-Policy, which the build writes to `_headers` for Netlify to
 * serve. It is made by the build, and not written in `netlify.toml`, because it follows the
 * build: one with no Firebase config lets the page ask only the site itself for anything,
 * and one with a config also lets it reach what signing in and saving to an account ask.
 * So the policy widens in the same build that turns accounts on, and in no other.
 */
import type { FirebaseConfig } from '../src/account/config';

/** What a build with accounts adds, by directive. */
const GOOGLE_SCRIPTS = 'https://apis.google.com';
const FIREBASE_HOSTS = ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com'];

/** A host name and nothing else, so nothing in a config can add a directive. */
const isHost = (text: string | undefined): text is string => typeof text === 'string' && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(text);

/**
 * The policy for a build. Scripts come only from the site. Styles allow inline, because
 * screens set style attributes in their markup. With a Firebase config: the script Firebase
 * loads to talk to the sign-in window, a frame on the project's own sign-in domain that the
 * window answers through, and requests to Firebase Auth and Cloud Firestore.
 */
export function contentPolicy(firebase: FirebaseConfig | null): string {
  const frame = firebase && isHost(firebase.authDomain) ? `https://${firebase.authDomain}` : null;
  return [
    "default-src 'self'",
    firebase ? `script-src 'self' ${GOOGLE_SCRIPTS}` : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "media-src 'self' blob:",
    firebase ? `connect-src 'self' ${FIREBASE_HOSTS.join(' ')}` : "connect-src 'self'",
    ...(frame ? [`frame-src ${frame}`] : []),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The `_headers` file: the policy, on every path. `netlify.toml` holds the headers that are the same in every build. */
export const headersFile = (firebase: FirebaseConfig | null): string => `/*\n  Content-Security-Policy: ${contentPolicy(firebase)}\n`;
