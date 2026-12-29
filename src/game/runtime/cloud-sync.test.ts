import assert from "node:assert/strict";
import test from "node:test";
import { readFirebaseConfig, type FirebaseWebConfig } from "./cloud-config";
import {
  AUTH_HINT_KEY,
  CloudSync,
  mergeCompleted,
  type CloudAuthBackend,
} from "./cloud-sync";
import type { StoryId } from "./progression";

const SAMPLE_CONFIG: FirebaseWebConfig = {
  apiKey: "test-api-key",
  authDomain: "super-mormon.firebaseapp.com",
  projectId: "super-mormon",
  appId: "1:123:web:abc",
};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
}

function createFakeBackend(
  initialCloud: Record<string, StoryId[] | null> = {},
) {
  let authListener: ((uid: string | null) => void) | null = null;
  const cloud = new Map<string, StoryId[] | null>(Object.entries(initialCloud));
  const writes: Array<{ uid: string; completed: StoryId[] }> = [];
  let failReads = false;
  let googleUid = "user-google";
  let cancelGoogle = false;

  const backend: CloudAuthBackend = {
    onAuthStateChanged(listener) {
      authListener = listener;
      return () => {
        authListener = null;
      };
    },
    async signInWithGoogle() {
      if (cancelGoogle) {
        const err = new Error("cancelled") as Error & { cancelled: boolean };
        err.cancelled = true;
        throw err;
      }
      authListener?.(googleUid);
      return googleUid;
    },
    async signInWithEmail() {
      authListener?.("user-email");
      return "user-email";
    },
    async createAccountWithEmail() {
      authListener?.("user-new");
      return "user-new";
    },
    async sendPasswordReset() {},
    async signOut() {
      authListener?.(null);
    },
    async readUserProgress(uid) {
      if (failReads) throw new Error("offline");
      return cloud.has(uid) ? (cloud.get(uid) ?? null) : null;
    },
    async writeUserProgress(uid, completed) {
      cloud.set(uid, [...completed]);
      writes.push({ uid, completed: [...completed] });
    },
  };

  return {
    backend,
    cloud,
    writes,
    emitAuth: (uid: string | null) => authListener?.(uid),
    setFailReads: (value: boolean) => {
      failReads = value;
    },
    setGoogleUid: (uid: string) => {
      googleUid = uid;
    },
    setCancelGoogle: (value: boolean) => {
      cancelGoogle = value;
    },
  };
}

test("readFirebaseConfig returns null when required fields are missing", () => {
  assert.equal(readFirebaseConfig({}), null);
  assert.equal(
    readFirebaseConfig({
      VITE_FIREBASE_API_KEY: "k",
      VITE_FIREBASE_AUTH_DOMAIN: "d",
      VITE_FIREBASE_PROJECT_ID: "p",
    }),
    null,
  );
  assert.deepEqual(
    readFirebaseConfig({
      VITE_FIREBASE_API_KEY: " k ",
      VITE_FIREBASE_AUTH_DOMAIN: " d ",
      VITE_FIREBASE_PROJECT_ID: " p ",
      VITE_FIREBASE_APP_ID: " a ",
    }),
    {
      apiKey: "k",
      authDomain: "d",
      projectId: "p",
      appId: "a",
    },
  );
});

test("mergeCompleted computes canonical union and ignores invalid IDs", () => {
  const local = new Set<StoryId>(["house", "streets"]);
  const merged = mergeCompleted(local, [
    "palace",
    "streets",
    "not-a-story" as StoryId,
  ]);
  assert.deepEqual(merged, ["streets", "palace", "house"]);
});

test("anonymous player never loads Firebase backend on init", () => {
  let loadCount = 0;
  const storage = createMemoryStorage();
  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => new Set<StoryId>(),
    applyCompleted: () => {},
    storage,
    loadBackend: async () => {
      loadCount += 1;
      return createFakeBackend().backend;
    },
  });

  sync.init();
  assert.equal(sync.available, true);
  assert.equal(sync.signedIn, false);
  assert.equal(loadCount, 0);
  sync.dispose();
});

test("returning signed-in player auto-loads backend from auth hint and merges cloud progress", async () => {
  let completed = new Set<StoryId>(["streets"]);
  const storage = createMemoryStorage({ [AUTH_HINT_KEY]: "1" });
  const fake = createFakeBackend({
    "user-returning": ["streets", "palace", "house"],
  });

  let resolveLoaded!: () => void;
  const loaded = new Promise<void>((r) => {
    resolveLoaded = r;
  });

  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => completed,
    applyCompleted: (next) => {
      completed = new Set(next);
    },
    storage,
    loadBackend: async () => {
      resolveLoaded();
      return fake.backend;
    },
  });

  sync.init();
  await loaded;
  fake.emitAuth("user-returning");
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(sync.signedIn, true);
  assert.deepEqual([...completed], ["streets", "palace", "house"]);
  // Cloud already had the full union, so no redundant write is needed.
  assert.equal(fake.writes.length, 0);
  sync.dispose();
});

test("signInWithGoogle merges local and cloud progress and writes union to cloud", async () => {
  let completed = new Set<StoryId>(["streets", "palace"]);
  const storage = createMemoryStorage();
  const fake = createFakeBackend({
    "user-google": ["streets", "house"],
  });
  const authEvents: boolean[] = [];

  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => completed,
    applyCompleted: (next) => {
      completed = new Set(next);
    },
    onAuthChange: (signedIn) => authEvents.push(signedIn),
    storage,
    loadBackend: async () => fake.backend,
  });

  const result = await sync.signInWithGoogle();
  assert.equal(result.cancelled, undefined);
  assert.equal(sync.signedIn, true);
  assert.equal(storage.getItem(AUTH_HINT_KEY), "1");
  assert.deepEqual([...completed], ["streets", "palace", "house"]);
  assert.deepEqual(fake.cloud.get("user-google"), [
    "streets",
    "palace",
    "house",
  ]);
  assert.deepEqual(authEvents, [true]);
  sync.dispose();
});

test("signInWithGoogle returns cancelled cleanly when popup is closed", async () => {
  const storage = createMemoryStorage();
  const fake = createFakeBackend();
  fake.setCancelGoogle(true);

  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => new Set<StoryId>(),
    applyCompleted: () => {},
    storage,
    loadBackend: async () => fake.backend,
  });

  const result = await sync.signInWithGoogle();
  assert.equal(result.cancelled, true);
  assert.equal(sync.signedIn, false);
  assert.equal(storage.getItem(AUTH_HINT_KEY), null);
  sync.dispose();
});

test("signOut clears local completed progress (shared-device) while preserving cloud data", async () => {
  let completed = new Set<StoryId>(["streets", "palace"]);
  const storage = createMemoryStorage();
  const fake = createFakeBackend();

  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => completed,
    applyCompleted: (next) => {
      completed = new Set(next);
    },
    storage,
    loadBackend: async () => fake.backend,
  });

  await sync.signInWithEmail("player@example.com", "secret123");
  assert.deepEqual(fake.cloud.get("user-email"), ["streets", "palace"]);

  await sync.signOut();
  assert.equal(sync.signedIn, false);
  assert.equal(storage.getItem(AUTH_HINT_KEY), null);
  assert.deepEqual([...completed], []);
  // Cloud progress stays intact for next sign-in.
  assert.deepEqual(fake.cloud.get("user-email"), ["streets", "palace"]);
  sync.dispose();
});

test("testScene / disabled mode never loads backend or syncs", async () => {
  let loaded = false;
  const storage = createMemoryStorage({ [AUTH_HINT_KEY]: "1" });
  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: false,
    getCompleted: () => new Set<StoryId>(["streets"]),
    applyCompleted: () => {},
    storage,
    loadBackend: async () => {
      loaded = true;
      return createFakeBackend().backend;
    },
  });

  sync.init();
  await sync.pushLocalProgress();
  assert.equal(sync.available, false);
  assert.equal(loaded, false);
  sync.dispose();
});

test("offline errors during sync are swallowed without losing local progress", async () => {
  let completed = new Set<StoryId>(["streets"]);
  const storage = createMemoryStorage();
  const fake = createFakeBackend();
  fake.setFailReads(true);

  const sync = new CloudSync({
    config: SAMPLE_CONFIG,
    enabled: true,
    getCompleted: () => completed,
    applyCompleted: (next) => {
      completed = new Set(next);
    },
    storage,
    loadBackend: async () => fake.backend,
  });

  await sync.signInWithGoogle();
  assert.equal(sync.signedIn, true);
  assert.deepEqual([...completed], ["streets"]);

  // Reconnect and sync again
  fake.setFailReads(false);
  await sync.pushLocalProgress();
  assert.deepEqual(fake.cloud.get("user-google"), ["streets"]);
  sync.dispose();
});
