export const VISIT_DETECTION_DIAGNOSTIC_LIMIT = 300;

export type VisitDetectionDiagnosticValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | string[];

export type VisitDetectionDiagnosticEntry = {
  event: string;
  timestamp: string;
  platform: string;
  appVersion: string | null;
  buildVersion: string | number | null;
  details: Record<
    string,
    Exclude<VisitDetectionDiagnosticValue, undefined>
  >;
};

export function sanitizeVisitDetectionDiagnosticDetails(
  details: Record<string, VisitDetectionDiagnosticValue>,
) {
  const sanitized: VisitDetectionDiagnosticEntry["details"] = {};
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined) continue;
    if (/latitude|longitude|coordinates?|coords/i.test(key)) continue;
    if (Array.isArray(value)) sanitized[key] = value.slice(0, 25);
    else if (typeof value === "string") sanitized[key] = value.slice(0, 500);
    else sanitized[key] = value;
  }
  return sanitized;
}

export function retainRecentVisitDetectionDiagnostics(
  entries: VisitDetectionDiagnosticEntry[],
) {
  return entries.slice(-VISIT_DETECTION_DIAGNOSTIC_LIMIT);
}
