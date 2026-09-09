export type CoordinatedLocation = {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    [key: string]: unknown;
  };
  timestamp: number;
  [key: string]: unknown;
};

export type ForegroundLocationResult<Location extends CoordinatedLocation> = {
  location: Location;
  source: "memory" | "last-known" | "current";
  reusedInFlightCurrentRequest: boolean;
};

type LastKnownOptions = {
  maxAge?: number;
  requiredAccuracy?: number;
};

type ForegroundLocationRequest<CurrentOptions> = {
  maxAge: number;
  requiredAccuracy?: number;
  currentOptions: CurrentOptions;
  timeoutMs?: number;
};

type ForegroundLocationDependencies<Location, CurrentOptions> = {
  getLastKnownPosition: (options: LastKnownOptions) => Promise<Location | null>;
  getCurrentPosition: (options: CurrentOptions) => Promise<Location>;
  now?: () => number;
};

function meetsRequirements<Location extends CoordinatedLocation>(
  location: Location,
  request: Pick<
    ForegroundLocationRequest<unknown>,
    "maxAge" | "requiredAccuracy"
  >,
  now: number,
) {
  if (now - location.timestamp > request.maxAge) return false;
  if (request.requiredAccuracy === undefined) return true;
  return (
    location.coords.accuracy !== null &&
    location.coords.accuracy <= request.requiredAccuracy
  );
}

function waitWithOptionalTimeout<Value>(
  promise: Promise<Value>,
  timeoutMs?: number,
): Promise<Value | null> {
  if (timeoutMs === undefined) return promise;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<null>((resolve) => {
      timeout = setTimeout(() => resolve(null), timeoutMs);
    }),
  ]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}

export function createForegroundLocationCoordinator<
  Location extends CoordinatedLocation,
  CurrentOptions,
>(dependencies: ForegroundLocationDependencies<Location, CurrentOptions>) {
  let cachedLocation: Location | null = null;
  let currentRequest: Promise<Location> | null = null;
  const now = dependencies.now ?? Date.now;

  return {
    async get(
      request: ForegroundLocationRequest<CurrentOptions>,
    ): Promise<ForegroundLocationResult<Location> | null> {
      if (cachedLocation && meetsRequirements(cachedLocation, request, now())) {
        return {
          location: cachedLocation,
          source: "memory",
          reusedInFlightCurrentRequest: false,
        };
      }

      const lastKnown = await dependencies.getLastKnownPosition({
        maxAge: request.maxAge,
        requiredAccuracy: request.requiredAccuracy,
      });
      if (lastKnown) {
        cachedLocation = lastKnown;
        return {
          location: lastKnown,
          source: "last-known",
          reusedInFlightCurrentRequest: false,
        };
      }

      const reusedInFlightCurrentRequest = currentRequest !== null;
      if (!currentRequest) {
        const requestPromise = dependencies
          .getCurrentPosition(request.currentOptions)
          .then((location) => {
            cachedLocation = location;
            return location;
          });
        currentRequest = requestPromise;
        void requestPromise
          .catch(() => undefined)
          .finally(() => {
            if (currentRequest === requestPromise) currentRequest = null;
          });
      }

      const location = await waitWithOptionalTimeout(
        currentRequest,
        request.timeoutMs,
      );
      if (!location) return null;
      return {
        location,
        source: "current",
        reusedInFlightCurrentRequest,
      };
    },

    clear() {
      cachedLocation = null;
    },
  };
}
