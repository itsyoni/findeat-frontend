import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type {
  VisitDetectionMode,
  VisitDetectionPreferences,
} from "@findeat/types";
import { api } from "@/lib/api";
import { getSharedForegroundLocation } from "@/lib/location/foregroundLocation";
import {
  VISIT_DEFAULT_MAX_GEOFENCES,
  VISIT_GEOFENCE_REFRESH_INTERVAL_MS,
  VISIT_GEOFENCE_TASK,
  VISIT_IOS_MAX_GEOFENCES,
  VISIT_REGION_STRATEGY_VERSION,
} from "./config";
import { processVisitGeofenceEvent } from "./geofenceTask";
import { isVisitDetectionSupported } from "./platform";
import { clearVisitNotification } from "./reminders";
import { logVisitDetectionDiagnostic } from "./diagnostics";
import {
  isVisitRegionCacheFresh,
  registerVisitGeofencesIfNeeded,
  sameVisitNativeRegionConfiguration,
  stopGeofencingIfStarted,
} from "./geofenceRegistration";
import { createRefreshSingleFlight } from "./refreshSingleFlight";
import {
  discardStaleDwelling,
  resolveVisitDetectionMode,
} from "./visitCandidateLogic";
import {
  clearActiveVisitDetectionUser,
  getRegisteredVisitRegions,
  getVisitCandidates,
  getVisitDetectionPreferences,
  saveVisitCandidates,
  saveRegisteredVisitRegions,
  saveVisitDetectionPreferences,
  setActiveVisitDetectionUser,
} from "./storage";

function distanceMeters(
  first: { latitude: number; longitude: number },
  second: { latitude: number; longitude: number },
) {
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6_371_000;
  const latitudeDelta = toRadians(second.latitude - first.latitude);
  const longitudeDelta = toRadians(second.longitude - first.longitude);
  const firstLatitude = toRadians(first.latitude);
  const secondLatitude = toRadians(second.latitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(value));
}

export type VisitDetectionRefreshReason =
  | "initial-enable"
  | "provider-mount"
  | "provider-sync"
  | "app-became-active"
  | "mute"
  | "unmute"
  | "manual-refresh"
  | "unspecified";

type VisitDetectionRefreshOptions = {
  force?: boolean;
  reason?: VisitDetectionRefreshReason;
};

type VisitDetectionStopReason =
  | "user-disabled"
  | "account-change"
  | "permission-unavailable"
  | "platform-unsupported"
  | "no-candidates";

const activeRefreshes = new Map<
  string,
  Promise<VisitDetectionPreferences>
>();

async function determineVisitDetectionMode(): Promise<VisitDetectionMode> {
  if (!isVisitDetectionSupported(Platform.OS)) return "UNAVAILABLE";

  const [foreground, background, available] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Location.isBackgroundLocationAvailableAsync(),
  ]);
  return resolveVisitDetectionMode({
    foregroundGranted: foreground.status === "granted",
    backgroundGranted: background.status === "granted",
    backgroundAvailable: available,
  });
}

export async function requestVisitDetectionPermissions() {
  if (!isVisitDetectionSupported(Platform.OS)) {
    return "UNAVAILABLE" as const;
  }

  let foreground = await Location.getForegroundPermissionsAsync();
  if (foreground.status !== "granted") {
    foreground = await Location.requestForegroundPermissionsAsync();
  }
  if (foreground.status !== "granted") return "UNAVAILABLE" as const;

  let notifications = await Notifications.getPermissionsAsync();
  if (notifications.status !== "granted") {
    // Expo selects the current platform's entry from an options object. Passing
    // an iOS-only object on Android produces an undefined native request.
    notifications = await Notifications.requestPermissionsAsync();
  }
  if (notifications.status !== "granted") return "UNAVAILABLE" as const;

  const available = await Location.isBackgroundLocationAvailableAsync();
  if (!available) return "FOREGROUND" as const;
  const background = await Location.requestBackgroundPermissionsAsync();
  return background.status === "granted" ? "FULL" : "FOREGROUND";
}

export async function enableVisitDetection(userId: string, language: string) {
  const mode = await requestVisitDetectionPermissions();
  const current = await getVisitDetectionPreferences(userId);
  const preferences: VisitDetectionPreferences = {
    ...current,
    enabled: mode !== "UNAVAILABLE",
    promptSeen: true,
    promptSuppressed: mode === "UNAVAILABLE",
    mode,
  };
  await saveVisitDetectionPreferences(userId, preferences);
  if (!preferences.enabled) return preferences;
  await setActiveVisitDetectionUser(userId, language);
  return refreshVisitGeofences(userId, {
    force: true,
    reason: "initial-enable",
  });
}

export async function disableVisitDetection(userId: string) {
  const current = await getVisitDetectionPreferences(userId);
  const preferences = {
    ...current,
    enabled: false,
    promptSeen: true,
    promptSuppressed: true,
  };
  await saveVisitDetectionPreferences(userId, preferences);
  const candidates = await getVisitCandidates(userId);
  await Promise.all(
    candidates.map((candidate) => clearVisitNotification(candidate.notificationId)),
  );
  await stopVisitGeofencing(userId, "user-disabled");
  // A refresh that was already past its preference check may have persisted its
  // previous mode while disable waited for it. Make the user's final choice win.
  await saveVisitDetectionPreferences(userId, preferences);
  return preferences;
}

export async function disableUnsupportedVisitDetection(userId: string) {
  const current = await getVisitDetectionPreferences(userId);
  const preferences: VisitDetectionPreferences = {
    ...current,
    enabled: false,
    promptSeen: true,
    promptSuppressed: true,
    mode: "UNAVAILABLE",
  };
  await saveVisitDetectionPreferences(userId, preferences);
  const candidates = await getVisitCandidates(userId);
  await Promise.all(
    candidates.map((candidate) => clearVisitNotification(candidate.notificationId)),
  );
  await stopVisitGeofencing(userId, "platform-unsupported", false);
  return preferences;
}

export async function stopVisitGeofencing(
  userId: string,
  reason: VisitDetectionStopReason = "user-disabled",
  waitForRefresh = true,
) {
  if (waitForRefresh) {
    await activeRefreshes.get(userId)?.catch(() => undefined);
  }
  try {
    const stopped = await stopGeofencingIfStarted(VISIT_GEOFENCE_TASK, Location);
    logVisitDetectionDiagnostic("geofencing-stop", { reason, stopped });
  } catch (error) {
    console.warn("Could not stop visit geofencing", error);
    logVisitDetectionDiagnostic("geofencing-stop-error", {
      reason,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  await clearActiveVisitDetectionUser(userId);
}

export async function suspendVisitDetection(
  userId: string,
  reason: VisitDetectionStopReason = "account-change",
) {
  const candidates = await getVisitCandidates(userId);
  await Promise.all(
    candidates.map((candidate) => clearVisitNotification(candidate.notificationId)),
  );
  await stopVisitGeofencing(userId, reason);
}

async function performVisitGeofenceRefresh(
  userId: string,
  force: boolean,
  reason: VisitDetectionRefreshReason,
) {
  logVisitDetectionDiagnostic("refresh-start", { force, reason });
  if (!isVisitDetectionSupported(Platform.OS)) {
    logVisitDetectionDiagnostic("refresh-skipped", {
      force,
      reason,
      skippedBecause: "platform-unsupported",
    });
    return disableUnsupportedVisitDetection(userId);
  }

  const storedCandidates = await getVisitCandidates(userId);
  const retainedCandidates = discardStaleDwelling(storedCandidates, Date.now());
  if (retainedCandidates.length !== storedCandidates.length) {
    await saveVisitCandidates(userId, retainedCandidates);
  }
  const preferences = await getVisitDetectionPreferences(userId);
  if (!preferences.enabled) {
    logVisitDetectionDiagnostic("refresh-skipped", {
      force,
      reason,
      skippedBecause: "feature-disabled",
    });
    return preferences;
  }
  const mode = await determineVisitDetectionMode();
  logVisitDetectionDiagnostic("mode-resolved", { force, reason, mode });
  const nextPreferences = {
    ...preferences,
    enabled: mode !== "UNAVAILABLE",
    promptSuppressed:
      mode === "UNAVAILABLE" ? true : preferences.promptSuppressed,
    mode,
  };
  await saveVisitDetectionPreferences(userId, nextPreferences);
  if (mode === "UNAVAILABLE") {
    const candidates = await getVisitCandidates(userId);
    await Promise.all(
      candidates.map((candidate) =>
        clearVisitNotification(candidate.notificationId),
      ),
    );
    await stopVisitGeofencing(userId, "permission-unavailable", false);
    return nextPreferences;
  }

  const maxGeofences =
    Platform.OS === "ios"
      ? VISIT_IOS_MAX_GEOFENCES
      : VISIT_DEFAULT_MAX_GEOFENCES;
  const registered = await getRegisteredVisitRegions(userId);
  const cacheIsFresh = isVisitRegionCacheFresh({
    registered,
    force,
    now: Date.now(),
    refreshIntervalMs: VISIT_GEOFENCE_REFRESH_INTERVAL_MS,
    strategyVersion: VISIT_REGION_STRATEGY_VERSION,
    maxGeofences,
  });

  if (cacheIsFresh && registered) {
    if (mode !== "FULL") {
      logVisitDetectionDiagnostic("refresh-skipped", {
        force,
        reason,
        mode,
        skippedBecause: "cache-valid",
        locationLookupNeeded: false,
        candidateRegionCount: registered.restaurants.length,
      });
      return nextPreferences;
    }
    const nativeRegistrationStarted =
      await Location.hasStartedGeofencingAsync(VISIT_GEOFENCE_TASK);
    if (nativeRegistrationStarted) {
      logVisitDetectionDiagnostic("refresh-skipped", {
        force,
        reason,
        mode,
        skippedBecause: "cache-valid",
        locationLookupNeeded: false,
        candidateRegionCount: registered.restaurants.length,
        nativeGeofencingRegistered: false,
      });
      return nextPreferences;
    }

    if (registered.restaurants.length > 0) {
      await registerVisitGeofencesIfNeeded({
        taskName: VISIT_GEOFENCE_TASK,
        nativeRegistrationStarted: false,
        previous: registered.restaurants,
        next: registered.restaurants,
        location: Location,
      });
      logVisitDetectionDiagnostic("native-geofencing-registration", {
        force,
        reason,
        mode,
        registrationReason: "native-task-missing-with-valid-cache",
        locationLookupNeeded: false,
        candidateRegionCount: registered.restaurants.length,
        regionSetChanged: false,
        nativeGeofencingRegistered: true,
        regionIds: registered.restaurants.map((restaurant) => restaurant.id),
      });
    }
    return nextPreferences;
  }

  logVisitDetectionDiagnostic("location-lookup-requested", {
    force,
    reason,
    mode,
    locationLookupNeeded: true,
  });
  const locationResult = await getSharedForegroundLocation({
    maxAge: 10 * 60 * 1_000,
    currentOptions: { accuracy: Location.Accuracy.Balanced },
  });
  if (!locationResult) {
    throw new Error("Visit Detection could not obtain a foreground location");
  }
  const currentLocation = locationResult.location;
  logVisitDetectionDiagnostic("location-lookup-completed", {
    force,
    reason,
    mode,
    locationSource: locationResult.source,
    reusedInFlightCurrentRequest:
      locationResult.reusedInFlightCurrentRequest,
  });
  const center = {
    latitude: currentLocation.coords.latitude,
    longitude: currentLocation.coords.longitude,
  };
  const candidates = await api.restaurants.visitDetectionCandidates({
    ...center,
    limit: maxGeofences,
  });
  const regions = {
    strategyVersion: VISIT_REGION_STRATEGY_VERSION,
    refreshedAt: Date.now(),
    center,
    restaurants: Array.isArray(candidates) ? candidates : [],
  };
  const regionSetChanged = !sameVisitNativeRegionConfiguration(
    registered?.restaurants ?? [],
    regions.restaurants,
  );
  await saveRegisteredVisitRegions(userId, regions);
  logVisitDetectionDiagnostic("candidate-regions-refreshed", {
    force,
    reason,
    mode,
    candidateRegionCount: regions.restaurants.length,
    regionSetChanged,
    regionIds: regions.restaurants.map((restaurant) => restaurant.id),
  });

  if (mode === "FULL") {
    const nativeRegistrationStarted = await Location.hasStartedGeofencingAsync(
      VISIT_GEOFENCE_TASK,
    );
    if (regions.restaurants.length === 0) {
      if (nativeRegistrationStarted) {
        await stopGeofencingIfStarted(VISIT_GEOFENCE_TASK, Location);
      }
      logVisitDetectionDiagnostic("native-geofencing-registration", {
        force,
        reason,
        mode,
        candidateRegionCount: 0,
        regionSetChanged,
        nativeGeofencingRegistered: false,
        nativeGeofencingStopped: nativeRegistrationStarted,
      });
      return nextPreferences;
    }
    const nativeGeofencingRegistered = await registerVisitGeofencesIfNeeded({
      taskName: VISIT_GEOFENCE_TASK,
      nativeRegistrationStarted,
      previous: registered?.restaurants ?? [],
      next: regions.restaurants,
      location: Location,
    });
    if (!nativeGeofencingRegistered) {
      logVisitDetectionDiagnostic("native-geofencing-registration", {
        force,
        reason,
        mode,
        candidateRegionCount: regions.restaurants.length,
        regionSetChanged: false,
        nativeGeofencingRegistered: false,
        skippedBecause: "native-region-set-unchanged",
        regionIds: regions.restaurants.map((restaurant) => restaurant.id),
      });
      return nextPreferences;
    }
    logVisitDetectionDiagnostic("native-geofencing-registration", {
      force,
      reason,
      mode,
      candidateRegionCount: regions.restaurants.length,
      regionSetChanged,
      nativeGeofencingRegistered: true,
      regionIds: regions.restaurants.map((restaurant) => restaurant.id),
    });
  } else if (await Location.hasStartedGeofencingAsync(VISIT_GEOFENCE_TASK)) {
    await stopGeofencingIfStarted(VISIT_GEOFENCE_TASK, Location);
    logVisitDetectionDiagnostic("native-geofencing-registration", {
      force,
      reason,
      mode,
      candidateRegionCount: regions.restaurants.length,
      regionSetChanged,
      nativeGeofencingRegistered: false,
      nativeGeofencingStopped: true,
    });
  }
  return nextPreferences;
}

const coordinatedRefresh = createRefreshSingleFlight(
  performVisitGeofenceRefresh,
  (_userId, details) => {
    logVisitDetectionDiagnostic("refresh-in-flight-reused", {
      requestedForce: details.requestedForce,
      activeForce: details.activeForce,
      queuedForcedRefresh: details.queuedForcedRefresh,
    });
  },
);

export function refreshVisitGeofences(
  userId: string,
  options: boolean | VisitDetectionRefreshOptions = {},
) {
  const normalized =
    typeof options === "boolean" ? { force: options } : options;
  const force = normalized.force ?? false;
  const reason = normalized.reason ?? "unspecified";
  const refresh = coordinatedRefresh(userId, force, reason);
  activeRefreshes.set(userId, refresh);
  void refresh
    .catch(() => undefined)
    .finally(() => {
      if (activeRefreshes.get(userId) === refresh) activeRefreshes.delete(userId);
    });
  return refresh;
}

export async function processForegroundVisitLocation(
  userId: string,
  location: { latitude: number; longitude: number },
) {
  if (!isVisitDetectionSupported(Platform.OS)) return;

  const [regions, candidates] = await Promise.all([
    getRegisteredVisitRegions(userId),
    getVisitCandidates(userId),
  ]);
  if (!regions) return;
  const dwellingIds = new Set(
    candidates
      .filter((candidate) => candidate.status === "DWELLING")
      .map((candidate) => candidate.restaurantId),
  );
  for (const restaurant of regions.restaurants) {
    const inside = distanceMeters(location, restaurant) <= restaurant.radius;
    if (inside && !dwellingIds.has(restaurant.id)) {
      await processVisitGeofenceEvent(
        userId,
        restaurant.id,
        Location.GeofencingEventType.Enter,
      );
    } else if (!inside && dwellingIds.has(restaurant.id)) {
      await processVisitGeofenceEvent(
        userId,
        restaurant.id,
        Location.GeofencingEventType.Exit,
      );
    }
  }
}
