export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

type EnvRecord = Record<string, string | boolean | undefined>;

function trim(value: string | boolean | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads optional Firebase web configuration from Vite environment variables.
 * Returns null when any required field is absent so local dev, forks, and
 * unit tests work cleanly without Firebase configured.
 */
export function readFirebaseConfig(env?: EnvRecord): FirebaseWebConfig | null {
  const source =
    env ??
    ((import.meta as ImportMeta & { env?: EnvRecord }).env as
      EnvRecord | undefined);
  if (!source) return null;

  const apiKey = trim(source.VITE_FIREBASE_API_KEY);
  const authDomain = trim(source.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = trim(source.VITE_FIREBASE_PROJECT_ID);
  const appId = trim(source.VITE_FIREBASE_APP_ID);

  if (!apiKey || !authDomain || !projectId || !appId) return null;

  const storageBucket = trim(source.VITE_FIREBASE_STORAGE_BUCKET);
  const messagingSenderId = trim(source.VITE_FIREBASE_MESSAGING_SENDER_ID);

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
  };
}
