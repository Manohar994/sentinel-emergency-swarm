/**
 * Minimal structured JSON logger (Cloud Logging parses one JSON object per line).
 * Never pass tokens, credentials or request bodies to it.
 */
export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  audit(fields: AuditEntry): void;
}

export interface AuditEntry {
  action: string;
  actor: string;
  outcome: "committed" | "rejected" | "denied" | "error";
  runId?: string;
  detail?: string;
}

export function createLogger(enabled: boolean): Logger {
  const write = (severity: string, message: string, fields: Record<string, unknown> = {}) => {
    if (!enabled) return;
    process.stdout.write(`${JSON.stringify({ severity, message, time: new Date().toISOString(), ...fields })}\n`);
  };
  return {
    info: (message, fields) => write("INFO", message, fields),
    error: (message, fields) => write("ERROR", message, fields),
    audit: (entry) => write("NOTICE", "audit", { audit: true, ...entry }),
  };
}

export const silentLogger: Logger = createLogger(false);
