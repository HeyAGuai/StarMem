export async function triggerLocalProcess(port: number, request: typeof fetch = fetch) {
  try {
    await request(`http://127.0.0.1:${port}/api/local/process`, {
      method: "POST",
      headers: { Origin: `http://127.0.0.1:${port}` },
      signal: AbortSignal.timeout(500),
    });
  } catch {
    // The hook must succeed even when the local service is not running.
  }
}
