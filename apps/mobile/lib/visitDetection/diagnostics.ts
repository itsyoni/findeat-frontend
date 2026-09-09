import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import {
  retainRecentVisitDetectionDiagnostics,
  sanitizeVisitDetectionDiagnosticDetails,
  type VisitDetectionDiagnosticEntry,
  type VisitDetectionDiagnosticValue,
} from "./diagnosticBuffer";

export {
  type VisitDetectionDiagnosticEntry,
  VISIT_DETECTION_DIAGNOSTIC_LIMIT,
} from "./diagnosticBuffer";

const VISIT_DETECTION_DIAGNOSTICS_ENABLED = true;
const PREFIX = "[VisitDetection]";
const STORAGE_KEY = "@findeat/visit-detection-diagnostics/v1";

let storageQueue = Promise.resolve();

function parseEntries(value: string | null): VisitDetectionDiagnosticEntry[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return retainRecentVisitDetectionDiagnostics(
      parsed
        .filter(
          (entry): entry is VisitDetectionDiagnosticEntry =>
            typeof entry === "object" &&
            entry !== null &&
            typeof (entry as VisitDetectionDiagnosticEntry).event === "string" &&
            typeof (entry as VisitDetectionDiagnosticEntry).timestamp === "string",
        ),
    );
  } catch {
    return [];
  }
}

function enqueueStorageOperation(operation: () => Promise<void>) {
  storageQueue = storageQueue
    .catch(() => undefined)
    .then(operation)
    .catch((error) => {
      console.warn(PREFIX, "Could not persist diagnostics", error);
    });
  return storageQueue;
}

function persistEntry(entry: VisitDetectionDiagnosticEntry) {
  return enqueueStorageOperation(async () => {
    const current = parseEntries(await AsyncStorage.getItem(STORAGE_KEY));
    const next = retainRecentVisitDetectionDiagnostics([...current, entry]);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  });
}

export function isVisitDetectionDiagnosticInspectorEnabled() {
  return (
    __DEV__ ||
    Constants.expoConfig?.extra?.visitDetectionDiagnosticsInspectorEnabled ===
      true
  );
}

export async function getVisitDetectionDiagnostics() {
  await storageQueue.catch(() => undefined);
  return parseEntries(await AsyncStorage.getItem(STORAGE_KEY));
}

export function clearVisitDetectionDiagnostics() {
  return enqueueStorageOperation(() => AsyncStorage.removeItem(STORAGE_KEY));
}

export function formatVisitDetectionDiagnostics(
  entries: VisitDetectionDiagnosticEntry[],
) {
  return entries.map((entry) => JSON.stringify(entry)).join("\n");
}

export function logVisitDetectionDiagnostic(
  event: string,
  details: Record<string, VisitDetectionDiagnosticValue> = {},
) {
  if (!VISIT_DETECTION_DIAGNOSTICS_ENABLED) return Promise.resolve();
  const buildVersion =
    Platform.OS === "ios"
      ? Constants.expoConfig?.ios?.buildNumber
      : Constants.expoConfig?.android?.versionCode;
  const entry: VisitDetectionDiagnosticEntry = {
    event,
    timestamp: new Date().toISOString(),
    platform: Platform.OS,
    appVersion: Constants.expoConfig?.version ?? null,
    buildVersion: buildVersion ?? null,
    details: sanitizeVisitDetectionDiagnosticDetails(details),
  };
  console.info(PREFIX, JSON.stringify(entry));
  return persistEntry(entry);
}
