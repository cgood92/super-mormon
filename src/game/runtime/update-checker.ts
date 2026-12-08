export interface UpdateCheckerOptions {
  currentBuildId: string;
  versionUrl: string;
  onUpdateAvailable: () => void;
  enabled?: boolean;
  minIntervalMs?: number;
  pollIntervalMs?: number;
  fetchFn?: typeof fetch;
  now?: () => number;
}

const DEFAULT_MIN_INTERVAL_MS = 60_000;
const DEFAULT_POLL_INTERVAL_MS = 15 * 60_000;

/**
 * Checks a static version.json file for newer deployments without a backend.
 * Runs when a backgrounded tab becomes visible, returns from bfcache, regains
 * connectivity, or encounters a Vite chunk preload error.
 */
export class UpdateChecker {
  private readonly currentBuildId: string;
  private readonly versionUrl: string;
  private readonly onUpdateAvailable: () => void;
  private readonly enabled: boolean;
  private readonly minIntervalMs: number;
  private readonly pollIntervalMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  private updateDetected = false;
  private inFlight = false;
  private lastCheckedAt: number | null = null;
  private cleanup: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: UpdateCheckerOptions) {
    this.currentBuildId = options.currentBuildId;
    this.versionUrl = options.versionUrl;
    this.onUpdateAvailable = options.onUpdateAvailable;
    this.enabled = options.enabled ?? true;
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.now = options.now ?? (() => Date.now());
  }

  get hasUpdate(): boolean {
    return this.updateDetected;
  }

  markUpdateAvailable() {
    if (!this.enabled || this.updateDetected) return;
    this.updateDetected = true;
    this.stopPolling();
    this.onUpdateAvailable();
  }

  async checkNow(force = false): Promise<boolean> {
    if (!this.enabled || !this.currentBuildId) return false;
    if (this.updateDetected) return true;
    if (this.inFlight) return false;

    const currentTime = this.now();
    if (
      !force &&
      this.lastCheckedAt !== null &&
      currentTime - this.lastCheckedAt < this.minIntervalMs
    ) {
      return false;
    }

    this.inFlight = true;
    this.lastCheckedAt = currentTime;

    try {
      const separator = this.versionUrl.includes("?") ? "&" : "?";
      const response = await this.fetchFn(
        `${this.versionUrl}${separator}t=${currentTime}`,
        { cache: "no-store" },
      );
      if (!response.ok) return false;
      const data = (await response.json()) as { buildId?: unknown };
      if (
        typeof data?.buildId === "string" &&
        data.buildId.length > 0 &&
        data.buildId !== this.currentBuildId
      ) {
        this.markUpdateAvailable();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      this.inFlight = false;
    }
  }

  start(
    win: Pick<Window, "addEventListener" | "removeEventListener"> = window,
    doc: Pick<
      Document,
      "hidden" | "addEventListener" | "removeEventListener"
    > = document,
  ) {
    if (!this.enabled || this.cleanup) return;

    const onVisibilityChange = () => {
      if (!doc.hidden) void this.checkNow();
    };
    const onPageShow = (event: Event) => {
      const persisted =
        "persisted" in event &&
        Boolean((event as PageTransitionEvent).persisted);
      if (!doc.hidden) void this.checkNow(persisted);
    };
    const onOnline = () => {
      if (!doc.hidden) void this.checkNow();
    };
    const onPreloadError = () => {
      this.markUpdateAvailable();
    };

    doc.addEventListener("visibilitychange", onVisibilityChange);
    win.addEventListener("pageshow", onPageShow);
    win.addEventListener("online", onOnline);
    win.addEventListener("vite:preloadError", onPreloadError);

    if (this.pollIntervalMs > 0) {
      this.pollTimer = setInterval(() => {
        if (!doc.hidden) void this.checkNow();
      }, this.pollIntervalMs);
    }

    this.cleanup = () => {
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      win.removeEventListener("pageshow", onPageShow);
      win.removeEventListener("online", onOnline);
      win.removeEventListener("vite:preloadError", onPreloadError);
      this.stopPolling();
    };
  }

  private stopPolling() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  dispose() {
    this.cleanup?.();
    this.cleanup = null;
  }
}
