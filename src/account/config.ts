/**
 * The Firebase web config, read from the build's environment. It is public by design: the
 * rules in `firestore.rules` are what protect the data. A build with none has no accounts.
 */

/** What `initializeApp` takes. */
export interface FirebaseConfig {
  readonly apiKey: string;
  readonly authDomain?: string;
  readonly projectId: string;
  readonly appId?: string;
  readonly [key: string]: string | undefined;
}

/**
 * The config from `VITE_FIREBASE_CONFIG`, which holds it as JSON, or `null` when the build
 * has none or the text is no config.
 */
export function firebaseConfig(text: unknown): FirebaseConfig | null {
  if (typeof text !== 'string' || text.trim() === '') return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const config = value as Record<string, unknown>;
    if (typeof config['apiKey'] !== 'string' || config['apiKey'] === '' || typeof config['projectId'] !== 'string' || config['projectId'] === '') return null;
    if (Object.values(config).some((field) => typeof field !== 'string')) return null;
    return config as FirebaseConfig;
  } catch {
    return null;
  }
}
