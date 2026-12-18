// Pure logic for the health endpoint, kept separate so it can be unit-tested
// without the Azure Functions runtime.

export function healthResponse() {
  return {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    jsonBody: { ok: true }
  };
}
