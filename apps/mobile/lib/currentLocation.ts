import * as Location from "expo-location";
import { getSharedForegroundLocation } from "@/lib/location/foregroundLocation";

const LAST_KNOWN_MAX_AGE_MS = 5 * 60 * 1000;
const LAST_KNOWN_REQUIRED_ACCURACY_METERS = 10_000;
const CURRENT_LOCATION_TIMEOUT_MS = 8_000;

export async function getFreshDeviceLocation() {
  const currentPermission = await Location.getForegroundPermissionsAsync();
  const permission =
    currentPermission.status === "granted"
      ? currentPermission
      : await Location.requestForegroundPermissionsAsync();

  if (permission.status !== "granted") return null;
  const result = await getSharedForegroundLocation({
    maxAge: LAST_KNOWN_MAX_AGE_MS,
    requiredAccuracy: LAST_KNOWN_REQUIRED_ACCURACY_METERS,
    currentOptions: { accuracy: Location.Accuracy.Balanced },
    timeoutMs: CURRENT_LOCATION_TIMEOUT_MS,
  });
  return result?.location ?? null;
}
