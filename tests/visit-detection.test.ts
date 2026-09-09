import assert from "node:assert/strict";
import test from "node:test";
import type {
  RestaurantVisitCandidate,
  VisitDetectionCandidate,
} from "../packages/types";
import {
  discardStaleDwelling,
  enterRestaurantVisit,
  exitRestaurantVisit,
  isVisitDetectionPromptEligible,
  isVisitCandidateActionable,
  remindVisitLater,
  resolveVisitDetectionMode,
  updateVisitStatus,
} from "../apps/mobile/lib/visitDetection/visitCandidateLogic";
import {
  visitCreationRoute,
  visitReminderRoute,
} from "../apps/mobile/lib/visitDetection/routing";
import { isVisitDetectionSupported } from "../apps/mobile/lib/visitDetection/platform";
import { createRefreshSingleFlight } from "../apps/mobile/lib/visitDetection/refreshSingleFlight";
import {
  isVisitRegionCacheFresh,
  registerVisitGeofencesIfNeeded,
  sameVisitNativeRegionConfiguration,
  shouldRegisterVisitGeofences,
  stopGeofencingIfStarted,
} from "../apps/mobile/lib/visitDetection/geofenceRegistration";
import { createForegroundLocationCoordinator } from "../apps/mobile/lib/location/foregroundLocationCoordinator";
import {
  retainRecentVisitDetectionDiagnostics,
  sanitizeVisitDetectionDiagnosticDetails,
  type VisitDetectionDiagnosticEntry,
  VISIT_DETECTION_DIAGNOSTIC_LIMIT,
} from "../apps/mobile/lib/visitDetection/diagnosticBuffer";

const userId = "user-1";
const restaurantId = "restaurant-1";
const enteredAt = 1_000;

test("visit diagnostics exclude exact coordinates and bound retained history", () => {
  assert.deepEqual(
    sanitizeVisitDetectionDiagnosticDetails({
      reason: "app-became-active",
      latitude: 32.08,
      longitude: 34.78,
      coordinates: "32.08,34.78",
      regionIds: ["restaurant-1"],
    }),
    {
      reason: "app-became-active",
      regionIds: ["restaurant-1"],
    },
  );

  const entries: VisitDetectionDiagnosticEntry[] = Array.from(
    { length: VISIT_DETECTION_DIAGNOSTIC_LIMIT + 5 },
    (_, index) => ({
      event: `event-${index}`,
      timestamp: new Date(index).toISOString(),
      platform: "ios",
      appVersion: "1.20.0",
      buildVersion: "1",
      details: {},
    }),
  );
  const retained = retainRecentVisitDetectionDiagnostics(entries);
  assert.equal(retained.length, VISIT_DETECTION_DIAGNOSTIC_LIMIT);
  assert.equal(retained[0]?.event, "event-5");
});

function enter(
  candidates: RestaurantVisitCandidate[] = [],
  overrides: Partial<Parameters<typeof enterRestaurantVisit>[0]> = {},
) {
  return enterRestaurantVisit({
    candidates,
    userId,
    restaurantId,
    restaurantName: "FindEat Cafe",
    now: enteredAt,
    enabled: true,
    muted: false,
    ...overrides,
  });
}

test("a long visit becomes a reminder candidate", () => {
  const result = exitRestaurantVisit(
    enter(),
    restaurantId,
    enteredAt + 61 * 60_000,
  );
  assert.equal(result.qualified?.status, "PENDING");
  assert.equal(result.qualified?.durationMs, 61 * 60_000);
});

test("a short visit is discarded", () => {
  const result = exitRestaurantVisit(
    enter(),
    restaurantId,
    enteredAt + 12 * 60_000,
  );
  assert.equal(result.qualified, null);
  assert.equal(result.candidates.length, 0);
});

test("repeated enter events create only one dwelling candidate", () => {
  const first = enter();
  const second = enter(first, { now: enteredAt + 5_000 });
  assert.equal(second.length, 1);
  const exited = exitRestaurantVisit(
    second,
    restaurantId,
    enteredAt + 61 * 60_000,
  );
  assert.equal(
    exitRestaurantVisit(
      exited.candidates,
      restaurantId,
      enteredAt + 62 * 60_000,
    ).qualified,
    null,
  );
});

test("muted, disabled, and cooldown restaurants do not create candidates", () => {
  assert.equal(enter([], { muted: true }).length, 0);
  assert.equal(enter([], { enabled: false }).length, 0);
  const completed = updateVisitStatus(
    enter()[0],
    "COMPLETED",
    enteredAt + 60_000,
  );
  assert.equal(enter([completed], { now: enteredAt + 2 * 60_000 }).length, 1);
});

test("remind later is capped and not now completes the candidate lifecycle", () => {
  const candidate = exitRestaurantVisit(
    enter(),
    restaurantId,
    enteredAt + 61 * 60_000,
  ).qualified!;
  const retry = remindVisitLater(candidate, enteredAt + 62 * 60_000);
  assert.equal(retry.status, "REMIND_LATER");
  assert.equal(retry.reminderCount, 1);
  assert.equal(
    remindVisitLater(retry, enteredAt + 63 * 60_000).status,
    "DISMISSED",
  );
  assert.equal(
    updateVisitStatus(candidate, "DISMISSED", enteredAt + 64 * 60_000).status,
    "DISMISSED",
  );
});

test("stale dwelling candidates are removed", () => {
  assert.equal(
    discardStaleDwelling(enter(), enteredAt + 13 * 60 * 60_000).length,
    0,
  );
});

test("stale reminders cannot reopen an actionable visit", () => {
  const candidate = exitRestaurantVisit(
    enter(),
    restaurantId,
    enteredAt + 61 * 60_000,
  ).qualified!;
  assert.equal(isVisitCandidateActionable(candidate, candidate.updatedAt), true);
  assert.equal(
    isVisitCandidateActionable(candidate, candidate.updatedAt + 8 * 24 * 60 * 60_000),
    false,
  );
});

test("feature introduction respects meaningful usage and dismissal cooldown", () => {
  const now = 20 * 24 * 60 * 60_000;
  const base = {
    enabled: false,
    sessions: 3,
    restaurantViews: 2,
    usedMap: true,
    accountCreatedAt: now - 4 * 24 * 60 * 60_000,
    now,
  };
  assert.equal(isVisitDetectionPromptEligible(base), true);
  assert.equal(
    isVisitDetectionPromptEligible({ ...base, promptSuppressed: true }),
    false,
  );
  assert.equal(
    isVisitDetectionPromptEligible({
      ...base,
      promptDismissedAt: now - 24 * 60 * 60_000,
    }),
    false,
  );
});

test("notification and creation routes preserve candidate and restaurant IDs", () => {
  assert.deepEqual(
    visitReminderRoute({
      type: "RESTAURANT_VISIT_REMINDER",
      restaurantId,
      visitCandidateId: "candidate-1",
    }),
    {
      pathname: "/visit-reminder",
      params: { restaurantId, visitCandidateId: "candidate-1" },
    },
  );
  assert.deepEqual(visitCreationRoute("content", restaurantId), {
    pathname: "/create/content",
    params: { restaurantId },
  });
  assert.deepEqual(visitCreationRoute("review", restaurantId), {
    pathname: "/create/review",
    params: { restaurantId },
  });
});

test("permission mode falls back safely when background access is unavailable", () => {
  assert.equal(
    resolveVisitDetectionMode({
      foregroundGranted: true,
      backgroundGranted: true,
      backgroundAvailable: true,
    }),
    "FULL",
  );
  assert.equal(
    resolveVisitDetectionMode({
      foregroundGranted: true,
      backgroundGranted: false,
      backgroundAvailable: true,
    }),
    "FOREGROUND",
  );
  assert.equal(
    resolveVisitDetectionMode({
      foregroundGranted: false,
      backgroundGranted: false,
      backgroundAvailable: true,
    }),
    "UNAVAILABLE",
  );
});

test("visit detection is disabled only on Android", () => {
  assert.equal(isVisitDetectionSupported("android"), false);
  assert.equal(isVisitDetectionSupported("ios"), true);
  assert.equal(isVisitDetectionSupported("web"), true);
});

function visitRegion(
  id: string,
  overrides: Partial<VisitDetectionCandidate> = {},
): VisitDetectionCandidate {
  return {
    id,
    name: `Restaurant ${id}`,
    latitude: 32.08,
    longitude: 34.78,
    radius: 65,
    distanceMeters: 100,
    ...overrides,
  };
}

test("simultaneous normal refreshes share one refresh flow", async () => {
  let resolveRefresh!: (value: string) => void;
  let refreshCount = 0;
  const runRefresh = createRefreshSingleFlight<string, string>(async () => {
    refreshCount += 1;
    return new Promise<string>((resolve) => {
      resolveRefresh = resolve;
    });
  });

  const first = runRefresh(userId, false, "provider-mount");
  const second = runRefresh(userId, false, "app-became-active");
  await Promise.resolve();
  assert.equal(refreshCount, 1);
  resolveRefresh("done");
  assert.deepEqual(await Promise.all([first, second]), ["done", "done"]);
});

test("a forced refresh waits for an active normal refresh", async () => {
  const resolvers: Array<(value: number) => void> = [];
  let activeCount = 0;
  let maximumActiveCount = 0;
  let refreshCount = 0;
  const runRefresh = createRefreshSingleFlight<number, string>(async () => {
    refreshCount += 1;
    activeCount += 1;
    maximumActiveCount = Math.max(maximumActiveCount, activeCount);
    const value = await new Promise<number>((resolve) => resolvers.push(resolve));
    activeCount -= 1;
    return value;
  });

  const normal = runRefresh(userId, false, "provider-mount");
  const forced = runRefresh(userId, true, "mute");
  await Promise.resolve();
  assert.equal(refreshCount, 1);
  resolvers[0](1);
  assert.equal(await normal, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(refreshCount, 2);
  assert.equal(maximumActiveCount, 1);
  resolvers[1](2);
  assert.equal(await forced, 2);
});

test("identical native region sets do not require re-registration", () => {
  const previous = [visitRegion("one"), visitRegion("two")];
  const next = [
    visitRegion("one", { name: "Updated display name", distanceMeters: 5 }),
    visitRegion("two", { logoUrl: "https://example.com/logo.png" }),
  ];
  assert.equal(sameVisitNativeRegionConfiguration(previous, next), true);
  assert.equal(
    shouldRegisterVisitGeofences({
      nativeRegistrationStarted: true,
      previous,
      next,
    }),
    false,
  );
});

test("unchanged active geofences do not call startGeofencingAsync", async () => {
  const regions = [visitRegion("one"), visitRegion("two")];
  let startCount = 0;
  const registered = await registerVisitGeofencesIfNeeded({
    taskName: "visit-task",
    nativeRegistrationStarted: true,
    previous: regions,
    next: [...regions].reverse(),
    location: {
      startGeofencingAsync: async () => {
        startCount += 1;
      },
    },
  });
  assert.equal(registered, false);
  assert.equal(startCount, 0);
});

test("changed active geofences call startGeofencingAsync once", async () => {
  const previous = [visitRegion("one")];
  const next = [visitRegion("one", { longitude: 34.79 })];
  let startCount = 0;
  const registered = await registerVisitGeofencesIfNeeded({
    taskName: "visit-task",
    nativeRegistrationStarted: true,
    previous,
    next,
    location: {
      startGeofencingAsync: async (taskName, nativeRegions) => {
        assert.equal(taskName, "visit-task");
        assert.equal(nativeRegions[0].longitude, 34.79);
        startCount += 1;
      },
    },
  });
  assert.equal(registered, true);
  assert.equal(startCount, 1);
});

test("region ordering differences do not require re-registration", () => {
  const first = visitRegion("one");
  const second = visitRegion("two", { latitude: 32.09 });
  assert.equal(
    sameVisitNativeRegionConfiguration([first, second], [second, first]),
    true,
  );
});

test("a genuine native region change requires re-registration", () => {
  const previous = [visitRegion("one")];
  const next = [visitRegion("one", { radius: 80 })];
  assert.equal(
    shouldRegisterVisitGeofences({
      nativeRegistrationStarted: true,
      previous,
      next,
    }),
    true,
  );
});

test("a normal refresh inside the cache window remains eligible to skip", () => {
  const now = 10 * 60 * 60_000;
  assert.equal(
    isVisitRegionCacheFresh({
      registered: {
        strategyVersion: 2,
        refreshedAt: now - 60_000,
        center: { latitude: 32.08, longitude: 34.78 },
        restaurants: [visitRegion("one")],
      },
      force: false,
      now,
      refreshIntervalMs: 6 * 60 * 60_000,
      strategyVersion: 2,
      maxGeofences: 4,
    }),
    true,
  );
});

test("forced refresh bypasses cache but unchanged active regions stay registered", () => {
  const regions = [visitRegion("one")];
  assert.equal(
    isVisitRegionCacheFresh({
      registered: {
        strategyVersion: 2,
        refreshedAt: Date.now(),
        center: { latitude: 32.08, longitude: 34.78 },
        restaurants: regions,
      },
      force: true,
      now: Date.now(),
      refreshIntervalMs: 6 * 60 * 60_000,
      strategyVersion: 2,
      maxGeofences: 4,
    }),
    false,
  );
  assert.equal(
    shouldRegisterVisitGeofences({
      nativeRegistrationStarted: true,
      previous: regions,
      next: [...regions],
    }),
    false,
  );
});

test("shared foreground location deduplicates current-position requests", async () => {
  type TestLocation = {
    coords: { latitude: number; longitude: number; accuracy: number | null };
    timestamp: number;
  };
  let currentRequests = 0;
  let resolveCurrent!: (location: TestLocation) => void;
  const coordinator = createForegroundLocationCoordinator<TestLocation, object>({
    getLastKnownPosition: async () => null,
    getCurrentPosition: async () => {
      currentRequests += 1;
      return new Promise<TestLocation>((resolve) => {
        resolveCurrent = resolve;
      });
    },
    now: () => 1_000,
  });

  const first = coordinator.get({ maxAge: 60_000, currentOptions: {} });
  const second = coordinator.get({ maxAge: 60_000, currentOptions: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(currentRequests, 1);
  resolveCurrent({
    coords: { latitude: 32.08, longitude: 34.78, accuracy: 25 },
    timestamp: 1_000,
  });
  const results = await Promise.all([first, second]);
  assert.equal(results[0]?.source, "current");
  assert.equal(results[1]?.source, "current");
  assert.equal(
    results.filter((result) => result?.reusedInFlightCurrentRequest).length,
    1,
  );
});

test("disable and account cleanup stop an active geofence task", async () => {
  let stopCount = 0;
  const stopped = await stopGeofencingIfStarted("visit-task", {
    hasStartedGeofencingAsync: async () => true,
    stopGeofencingAsync: async () => {
      stopCount += 1;
    },
  });
  assert.equal(stopped, true);
  assert.equal(stopCount, 1);

  const alreadyStopped = await stopGeofencingIfStarted("visit-task", {
    hasStartedGeofencingAsync: async () => false,
    stopGeofencingAsync: async () => {
      stopCount += 1;
    },
  });
  assert.equal(alreadyStopped, false);
  assert.equal(stopCount, 1);
});
