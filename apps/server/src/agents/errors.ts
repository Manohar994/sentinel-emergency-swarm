/**
 * Domain errors raised by agents. The coordinator catches them, discards the draft state
 * (so no partial allocation is ever committed) and records a failed run.
 */
export type DomainErrorCode =
  | "VALIDATION_FAILED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVARIANT_VIOLATION";

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
    public readonly details: Array<{ path: string; message: string }> = [],
  ) {
    super(message);
    this.name = "DomainError";
  }
}

/**
 * Narrow a value the engine guarantees to exist (an id resolved from its own state). If the
 * guarantee is ever broken, fail the run with an INVARIANT_VIOLATION instead of crashing on
 * `undefined` later; the coordinator rolls the draft back.
 */
export function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new DomainError("INVARIANT_VIOLATION", `Missing ${what}`);
  }
  return value;
}
