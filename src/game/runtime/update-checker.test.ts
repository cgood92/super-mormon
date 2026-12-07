import assert from "node:assert/strict";
import test from "node:test";
import { UpdateChecker } from "./update-checker";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
}

test("UpdateChecker stays quiet when remote buildId matches current build", async () => {
  let notified = 0;
  let requestedUrl = "";
  let requestedCache: RequestCache | undefined;

  const checker = new UpdateChecker({
    currentBuildId: "abc123",
    versionUrl: "/super-mormon/version.json",
    onUpdateAvailable: () => {
      notified++;
    },
    now: () => 10_000,
    fetchFn: async (input, init) => {
      requestedUrl = String(input);
      requestedCache = init?.cache;
      return jsonResponse({ buildId: "abc123" });
    },
  });

  assert.equal(await checker.checkNow(), false);
  assert.equal(checker.hasUpdate, false);
  assert.equal(notified, 0);
  assert.equal(requestedUrl, "/super-mormon/version.json?t=10000");
  assert.equal(requestedCache, "no-store");
});

test("UpdateChecker notifies once when a newer buildId is deployed", async () => {
  let notified = 0;
  let fetches = 0;
  let clock = 1_000;

  const checker = new UpdateChecker({
    currentBuildId: "build-1",
    versionUrl: "/version.json",
    onUpdateAvailable: () => {
      notified++;
    },
    now: () => clock,
    fetchFn: async () => {
      fetches++;
      return jsonResponse({ buildId: "build-2" });
    },
  });

  assert.equal(await checker.checkNow(), true);
  assert.equal(checker.hasUpdate, true);
  assert.equal(notified, 1);

  clock += 120_000;
  assert.equal(await checker.checkNow(true), true);
  assert.equal(notified, 1);
  assert.equal(fetches, 1);
});

test("UpdateChecker throttles checks unless forced", async () => {
  let fetches = 0;
  let clock = 5_000;

  const checker = new UpdateChecker({
    currentBuildId: "build-1",
    versionUrl: "/version.json",
    minIntervalMs: 60_000,
    onUpdateAvailable: () => {},
    now: () => clock,
    fetchFn: async () => {
      fetches++;
      return jsonResponse({ buildId: "build-1" });
    },
  });

  await checker.checkNow();
  assert.equal(fetches, 1);

  clock += 10_000;
  await checker.checkNow();
  assert.equal(fetches, 1);

  // Forced check bypasses throttle (e.g. bfcache pageshow)
  await checker.checkNow(true);
  assert.equal(fetches, 2);

  clock += 60_000;
  await checker.checkNow();
  assert.equal(fetches, 3);
});

test("UpdateChecker silently ignores offline/network errors and invalid payloads", async () => {
  let notified = 0;
  let clock = 0;
  const responses: Array<() => Promise<Response>> = [
    async () => {
      throw new Error("Network offline");
    },
    async () => jsonResponse({}, false),
    async () => jsonResponse({ buildId: "" }),
    async () => jsonResponse({ buildId: "build-2" }),
  ];

  const checker = new UpdateChecker({
    currentBuildId: "build-1",
    versionUrl: "/version.json",
    minIntervalMs: 1_000,
    onUpdateAvailable: () => {
      notified++;
    },
    now: () => clock,
    fetchFn: async () => responses.shift()!(),
  });

  assert.equal(await checker.checkNow(), false);
  clock += 2_000;
  assert.equal(await checker.checkNow(), false);
  clock += 2_000;
  assert.equal(await checker.checkNow(), false);
  assert.equal(notified, 0);

  clock += 2_000;
  assert.equal(await checker.checkNow(), true);
  assert.equal(notified, 1);
});

test("UpdateChecker reacts to visibilitychange, pageshow, and vite:preloadError", async () => {
  let notified = 0;
  let fetches = 0;
  let clock = 0;
  const winListeners = new Map<string, Set<EventListener>>();
  const docListeners = new Map<string, Set<EventListener>>();
  let hidden = true;

  const mockWin = {
    addEventListener(type: string, fn: EventListener) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      winListeners.get(type)?.delete(fn);
    },
  } as unknown as Window;

  const mockDoc = {
    get hidden() {
      return hidden;
    },
    addEventListener(type: string, fn: EventListener) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      docListeners.get(type)?.delete(fn);
    },
  } as unknown as Document;

  const checker = new UpdateChecker({
    currentBuildId: "build-1",
    versionUrl: "/version.json",
    pollIntervalMs: 0,
    onUpdateAvailable: () => {
      notified++;
    },
    now: () => clock,
    fetchFn: async () => {
      fetches++;
      return jsonResponse({ buildId: "build-1" });
    },
  });

  checker.start(mockWin, mockDoc);

  // Hidden visibilitychange should not fetch
  docListeners
    .get("visibilitychange")
    ?.forEach((fn) => fn(new Event("visibilitychange")));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fetches, 0);

  // Becoming visible triggers a check
  hidden = false;
  clock = 100_000;
  docListeners
    .get("visibilitychange")
    ?.forEach((fn) => fn(new Event("visibilitychange")));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fetches, 1);

  // bfcache pageshow forces a check even within throttle window
  clock = 105_000;
  const pageShowEvent = Object.assign(new Event("pageshow"), {
    persisted: true,
  });
  winListeners.get("pageshow")?.forEach((fn) => fn(pageShowEvent));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fetches, 2);

  // Vite preload error marks update available immediately
  winListeners
    .get("vite:preloadError")
    ?.forEach((fn) => fn(new Event("vite:preloadError")));
  assert.equal(checker.hasUpdate, true);
  assert.equal(notified, 1);

  checker.dispose();
  assert.equal(docListeners.get("visibilitychange")?.size ?? 0, 0);
  assert.equal(winListeners.get("pageshow")?.size ?? 0, 0);
});

test("UpdateChecker does nothing when disabled", async () => {
  let fetches = 0;
  let notified = 0;
  const checker = new UpdateChecker({
    currentBuildId: "dev",
    versionUrl: "/version.json",
    enabled: false,
    onUpdateAvailable: () => {
      notified++;
    },
    fetchFn: async () => {
      fetches++;
      return jsonResponse({ buildId: "prod" });
    },
  });

  assert.equal(await checker.checkNow(true), false);
  checker.markUpdateAvailable();
  assert.equal(fetches, 0);
  assert.equal(notified, 0);
  assert.equal(checker.hasUpdate, false);
});
