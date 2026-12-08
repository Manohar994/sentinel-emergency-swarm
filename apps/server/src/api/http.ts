import type { Response } from "express";
import type { ApiErrorBody } from "@sentinel/shared";

export function sendOk<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ ok: true, data });
}

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  extra: Partial<Pick<ApiErrorBody["error"], "details" | "runId">> = {},
): void {
  const body: ApiErrorBody = { ok: false, error: { code, message, ...extra } };
  res.status(status).json(body);
}
