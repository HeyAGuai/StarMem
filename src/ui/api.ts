export class ApiError extends Error {
  constructor(public code: string, public status: number) { super(code); }
}

export const appUrl = (path: string, base = document.baseURI) => new URL(`.${path}`, base).href;

export async function api(path: string, body?: unknown, method?: string, extra?: Record<string, string>, signal?: AbortSignal, timeoutMs = 20000) {
  let response: Response;
  try {
    response = await fetch(appUrl(path), {
      method: method || (body === undefined ? "GET" : "POST"), credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept-Language": localStorage.getItem("starmem.locale") || "zh-CN", ...extra },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new ApiError(signal?.aborted ? "requestCancelled" : error instanceof DOMException && error.name === "TimeoutError" ? "requestTimeout" : "connectionFailed", 0);
  }
  let value: any;
  try { value = await response.json(); } catch { throw new ApiError("internal_error", response.status); }
  if (signal?.aborted) throw new ApiError("requestCancelled", 0);
  if (!response.ok) throw new ApiError(value.error?.code || "error", response.status);
  return value;
}
export const errorCode = (error: unknown) => error instanceof ApiError ? error.code : "error";
