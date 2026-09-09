import type { VisitDetectionCandidate } from "@findeat/types";
import type { RegisteredVisitRegions } from "./storage";

export type VisitNativeRegion = {
  identifier: string;
  latitude: number;
  longitude: number;
  radius: number;
  notifyOnEnter: true;
  notifyOnExit: true;
};

export function toVisitNativeRegions(
  restaurants: VisitDetectionCandidate[],
): VisitNativeRegion[] {
  return restaurants.map((restaurant) => ({
    identifier: restaurant.id,
    latitude: restaurant.latitude,
    longitude: restaurant.longitude,
    radius: restaurant.radius,
    notifyOnEnter: true,
    notifyOnExit: true,
  }));
}

function sortNativeRegions(regions: VisitNativeRegion[]) {
  return [...regions].sort((first, second) =>
    first.identifier.localeCompare(second.identifier),
  );
}

export function sameVisitNativeRegionConfiguration(
  previous: VisitDetectionCandidate[],
  next: VisitDetectionCandidate[],
) {
  const previousRegions = sortNativeRegions(toVisitNativeRegions(previous));
  const nextRegions = sortNativeRegions(toVisitNativeRegions(next));
  if (previousRegions.length !== nextRegions.length) return false;
  return previousRegions.every((region, index) => {
    const candidate = nextRegions[index];
    return (
      region.identifier === candidate.identifier &&
      region.latitude === candidate.latitude &&
      region.longitude === candidate.longitude &&
      region.radius === candidate.radius &&
      region.notifyOnEnter === candidate.notifyOnEnter &&
      region.notifyOnExit === candidate.notifyOnExit
    );
  });
}

export function shouldRegisterVisitGeofences({
  nativeRegistrationStarted,
  previous,
  next,
}: {
  nativeRegistrationStarted: boolean;
  previous: VisitDetectionCandidate[];
  next: VisitDetectionCandidate[];
}) {
  return (
    !nativeRegistrationStarted ||
    !sameVisitNativeRegionConfiguration(previous, next)
  );
}

export async function registerVisitGeofencesIfNeeded({
  taskName,
  nativeRegistrationStarted,
  previous,
  next,
  location,
}: {
  taskName: string;
  nativeRegistrationStarted: boolean;
  previous: VisitDetectionCandidate[];
  next: VisitDetectionCandidate[];
  location: {
    startGeofencingAsync: (
      name: string,
      regions: VisitNativeRegion[],
    ) => Promise<void>;
  };
}) {
  if (
    !shouldRegisterVisitGeofences({
      nativeRegistrationStarted,
      previous,
      next,
    })
  ) {
    return false;
  }
  await location.startGeofencingAsync(taskName, toVisitNativeRegions(next));
  return true;
}

export function isVisitRegionCacheFresh({
  registered,
  force,
  now,
  refreshIntervalMs,
  strategyVersion,
  maxGeofences,
}: {
  registered: RegisteredVisitRegions | null;
  force: boolean;
  now: number;
  refreshIntervalMs: number;
  strategyVersion: number;
  maxGeofences: number;
}) {
  if (force || !registered) return false;
  return (
    registered.strategyVersion === strategyVersion &&
    Number.isFinite(registered.refreshedAt) &&
    Number.isFinite(registered.center?.latitude) &&
    Number.isFinite(registered.center?.longitude) &&
    Array.isArray(registered.restaurants) &&
    registered.restaurants.length <= maxGeofences &&
    now - registered.refreshedAt < refreshIntervalMs
  );
}

export async function stopGeofencingIfStarted(
  taskName: string,
  location: {
    hasStartedGeofencingAsync: (name: string) => Promise<boolean>;
    stopGeofencingAsync: (name: string) => Promise<void>;
  },
) {
  if (!(await location.hasStartedGeofencingAsync(taskName))) return false;
  await location.stopGeofencingAsync(taskName);
  return true;
}
