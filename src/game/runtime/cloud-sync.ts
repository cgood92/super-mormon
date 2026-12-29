import type { FirebaseWebConfig } from "./cloud-config";
import { STORY_ORDER, readCompleted, type StoryId } from "./progression";

export const AUTH_HINT_KEY = "super-mormon-auth-hint";

export interface CloudAuthBackend {
  onAuthStateChanged(listener: (uid: string | null) => void): () => void;
  signInWithGoogle(): Promise<string>;
  signInWithEmail(email: string, password: string): Promise<string>;
  createAccountWithEmail(email: string, password: string): Promise<string>;
  sendPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Returns null when the user document does not exist yet. */
  readUserProgress(uid: string): Promise<StoryId[] | null>;
  writeUserProgress(uid: string, completed: readonly StoryId[]): Promise<void>;
}

export interface CloudSyncOptions {
  config: FirebaseWebConfig | null;
  enabled: boolean;
  getCompleted: () => ReadonlySet<StoryId>;
  applyCompleted: (next: readonly StoryId[]) => void;
  onAuthChange?: (signedIn: boolean) => void;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  loadBackend?: (config: FirebaseWebConfig) => Promise<CloudAuthBackend>;
}

/**
 * Conflict-free set union of local and cloud completed stories, returned in
 * canonical STORY_ORDER for deterministic storage and comparison.
 */
export function mergeCompleted(
  local: ReadonlySet<StoryId>,
  cloud: Iterable<StoryId> | null | undefined,
): StoryId[] {
  const combined = new Set<StoryId>(local);
  if (cloud) {
    for (const id of readCompleted([...cloud])) combined.add(id);
  }
  return STORY_ORDER.filter((id) => combined.has(id));
}

function sameStorySet(
  a: ReadonlySet<StoryId> | readonly StoryId[],
  b: readonly StoryId[],
): boolean {
  const setA = a instanceof Set ? a : new Set(a);
  if (setA.size !== b.length) return false;
  for (const id of b) {
    if (!setA.has(id)) return false;
  }
  return true;
}

function isCancelledError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "cancelled" in error &&
    (error as { cancelled?: unknown }).cancelled === true
  );
}

/**
 * Optional, lazy-loaded cloud progress sync.
 *
 * Anonymous players never download Firebase or make cloud requests. When a
 * player chooses to sign in (or returns with a prior session hint), Firebase is
 * dynamically imported and completed stories are merged by set union.
 */
export class CloudSync {
  private readonly config: FirebaseWebConfig | null;
  private readonly enabled: boolean;
  private readonly getCompleted: () => ReadonlySet<StoryId>;
  private readonly applyCompleted: (next: readonly StoryId[]) => void;
  private readonly onAuthChange?: (signedIn: boolean) => void;
  private readonly storage: Pick<
    Storage,
    "getItem" | "setItem" | "removeItem"
  > | null;
  private readonly loadBackendFn: (
    config: FirebaseWebConfig,
  ) => Promise<CloudAuthBackend>;

  private backendPromise: Promise<CloudAuthBackend> | null = null;
  private unsubscribeAuth: (() => void) | null = null;
  private uid: string | null = null;
  private syncInFlight: Promise<void> | null = null;
  private resyncRequested = false;
  private disposed = false;

  constructor(options: CloudSyncOptions) {
    this.config = options.config;
    this.enabled = options.enabled;
    this.getCompleted = options.getCompleted;
    this.applyCompleted = options.applyCompleted;
    this.onAuthChange = options.onAuthChange;
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof localStorage !== "undefined"
          ? localStorage
          : null;
    this.loadBackendFn =
      options.loadBackend ??
      (async (config) => {
        const mod = await import("./cloud-backend");
        return mod.createFirebaseBackend(config);
      });
  }

  get available(): boolean {
    return this.config !== null && this.enabled;
  }

  get signedIn(): boolean {
    return this.uid !== null;
  }

  init(): void {
    if (!this.available) return;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
    }
    if (this.readAuthHint()) {
      void this.ensureBackend().catch(() => {
        /* Offline or unavailable; local play continues unaffected. */
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeAuth?.();
    this.unsubscribeAuth = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
    }
  }

  async signInWithGoogle(): Promise<{ cancelled?: boolean }> {
    const backend = await this.ensureBackend();
    try {
      const uid = await backend.signInWithGoogle();
      await this.handleSignedIn(uid);
      return {};
    } catch (error) {
      if (isCancelledError(error)) return { cancelled: true };
      throw error;
    }
  }

  async signInWithEmail(email: string, password: string): Promise<void> {
    const backend = await this.ensureBackend();
    const uid = await backend.signInWithEmail(email, password);
    await this.handleSignedIn(uid);
  }

  async createAccountWithEmail(email: string, password: string): Promise<void> {
    const backend = await this.ensureBackend();
    const uid = await backend.createAccountWithEmail(email, password);
    await this.handleSignedIn(uid);
  }

  async sendPasswordReset(email: string): Promise<void> {
    const backend = await this.ensureBackend();
    await backend.sendPasswordReset(email);
  }

  /**
   * Signs out and clears local completed story progress on this device
   * (shared-device behavior). Cloud progress remains preserved in Firestore.
   */
  async signOut(): Promise<void> {
    const wasSignedIn = this.uid !== null;
    this.uid = null;
    this.clearAuthHint();
    try {
      if (this.backendPromise) {
        const backend = await this.backendPromise;
        await backend.signOut();
      }
    } finally {
      this.applyCompleted([]);
      if (wasSignedIn) this.onAuthChange?.(false);
    }
  }

  /** Triggers a background union sync after local progress changes. */
  pushLocalProgress(): Promise<void> {
    if (!this.available || !this.uid) return Promise.resolve();
    return this.sync();
  }

  /**
   * Merges local and cloud completed story sets by union and writes back if
   * either side was missing completions. Network failures are swallowed so
   * offline play is never interrupted.
   */
  sync(): Promise<void> {
    if (!this.available || !this.uid) return Promise.resolve();
    if (this.syncInFlight) {
      this.resyncRequested = true;
      return this.syncInFlight;
    }
    this.syncInFlight = this.runSyncLoop().finally(() => {
      this.syncInFlight = null;
    });
    return this.syncInFlight;
  }

  private async runSyncLoop(): Promise<void> {
    do {
      this.resyncRequested = false;
      const uid = this.uid;
      if (!uid || !this.available || this.disposed) return;
      try {
        const backend = await this.ensureBackend();
        const cloudCompleted = await backend.readUserProgress(uid);
        if (this.uid !== uid || this.disposed) return;

        const localCompleted = this.getCompleted();
        const merged = mergeCompleted(localCompleted, cloudCompleted);

        if (!sameStorySet(localCompleted, merged)) {
          this.applyCompleted(merged);
        }

        const cloudNeedsWrite =
          cloudCompleted === null || !sameStorySet(cloudCompleted, merged);
        if (cloudNeedsWrite) {
          await backend.writeUserProgress(uid, merged);
        }
      } catch {
        /* Offline or transient Firestore error — retry on next completion or reconnect. */
      }
    } while (this.resyncRequested && this.uid && !this.disposed);
  }

  private async handleSignedIn(uid: string): Promise<void> {
    const changed = this.uid !== uid;
    this.uid = uid;
    this.writeAuthHint();
    if (changed) this.onAuthChange?.(true);
    await this.sync();
  }

  private ensureBackend(): Promise<CloudAuthBackend> {
    if (!this.config || !this.enabled) {
      return Promise.reject(new Error("Cloud sign-in is not configured."));
    }
    if (!this.backendPromise) {
      const config = this.config;
      this.backendPromise = this.loadBackendFn(config)
        .then((backend) => {
          if (!this.disposed) {
            this.unsubscribeAuth = backend.onAuthStateChanged((uid) => {
              if (this.disposed) return;
              if (uid) {
                void this.handleSignedIn(uid);
              } else {
                const wasSignedIn = this.uid !== null;
                this.uid = null;
                this.clearAuthHint();
                if (wasSignedIn) this.onAuthChange?.(false);
              }
            });
          }
          return backend;
        })
        .catch((error) => {
          this.backendPromise = null;
          throw error;
        });
    }
    return this.backendPromise;
  }

  private onOnline = () => {
    if (this.uid) void this.sync();
  };

  private readAuthHint(): boolean {
    try {
      return this.storage?.getItem(AUTH_HINT_KEY) === "1";
    } catch {
      return false;
    }
  }

  private writeAuthHint(): void {
    try {
      this.storage?.setItem(AUTH_HINT_KEY, "1");
    } catch {
      /* optional */
    }
  }

  private clearAuthHint(): void {
    try {
      this.storage?.removeItem(AUTH_HINT_KEY);
    } catch {
      /* optional */
    }
  }
}
