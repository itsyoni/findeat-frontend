export type RefreshSingleFlightReuse = {
  requestedForce: boolean;
  activeForce: boolean;
  queuedForcedRefresh: boolean;
};

type RefreshFlight<Result> = {
  force: boolean;
  promise: Promise<Result>;
  queuedForcedRefresh?: Promise<Result>;
};

export function createRefreshSingleFlight<Result, Context>(
  execute: (userId: string, force: boolean, context: Context) => Promise<Result>,
  onReuse?: (userId: string, details: RefreshSingleFlightReuse) => void,
) {
  const flights = new Map<string, RefreshFlight<Result>>();

  const start = (userId: string, force: boolean, context: Context) => {
    let flight: RefreshFlight<Result>;
    const promise = Promise.resolve()
      .then(() => execute(userId, force, context))
      .finally(() => {
        if (flights.get(userId) === flight) flights.delete(userId);
      });
    flight = { force, promise };
    flights.set(userId, flight);
    return promise;
  };

  return (userId: string, force: boolean, context: Context): Promise<Result> => {
    const active = flights.get(userId);
    if (!active) return start(userId, force, context);

    if (!force || active.force) {
      onReuse?.(userId, {
        requestedForce: force,
        activeForce: active.force,
        queuedForcedRefresh: false,
      });
      return active.promise;
    }

    if (!active.queuedForcedRefresh) {
      active.queuedForcedRefresh = active.promise
        .catch(() => undefined)
        .then(() => start(userId, true, context));
    }
    onReuse?.(userId, {
      requestedForce: true,
      activeForce: false,
      queuedForcedRefresh: true,
    });
    return active.queuedForcedRefresh;
  };
}
