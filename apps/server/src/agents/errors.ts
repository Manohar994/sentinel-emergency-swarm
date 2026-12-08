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
