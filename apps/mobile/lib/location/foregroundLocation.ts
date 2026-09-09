import * as Location from "expo-location";
import { createForegroundLocationCoordinator } from "./foregroundLocationCoordinator";

const coordinator = createForegroundLocationCoordinator<
  Location.LocationObject,
  Location.LocationOptions
>({
  getLastKnownPosition: (options) =>
    Location.getLastKnownPositionAsync(options),
  getCurrentPosition: (options) => Location.getCurrentPositionAsync(options),
});

export const getSharedForegroundLocation = coordinator.get;
