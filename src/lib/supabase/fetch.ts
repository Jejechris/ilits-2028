const READ_RPC_SUFFIXES = [
  "/rest/v1/rpc/finance_summary",
  "/rest/v1/rpc/finance_detail",
  "/rest/v1/rpc/docs_list",
  "/rest/v1/rpc/feed_list",
  "/rest/v1/rpc/workspace_roster",
  "/rest/v1/rpc/event_hub_detail",
  "/rest/v1/rpc/vip_list",
  "/rest/v1/rpc/ops_overview",
  "/rest/v1/rpc/handoff_snapshot",
  "/rest/v1/rpc/workspace_invites_list",
  "/rest/v1/rpc/workspace_executive_overview",
];

function isRetryableRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (method === "GET" || method === "HEAD") return true;
  if (method !== "POST") return false;
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return READ_RPC_SUFFIXES.some((suffix) => url.includes(suffix));
}

function describeRequestUrl(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw).pathname;
  } catch {
    return raw;
  }
}

/**
 * Pembungkus fetch server-side untuk Supabase agar koneksi keep-alive yang menggantung
 * pada request baca/idempoten segera di-abort dan dicoba ulang sekali.
 */
export async function supabaseServerFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const retryable = isRetryableRequest(input, init);
  const timeoutMs = retryable ? 4_000 : 8_000;
  const maxAttempts = retryable ? 2 : 1;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const started = Date.now();
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    try {
      const response = await fetch(input, { ...init, signal });
      const elapsed = Date.now() - started;
      if (elapsed > 2_500) {
        console.error(`[supabase-fetch-slow] ${response.status} ${describeRequestUrl(input)} (${elapsed}ms, attempt ${attempt})`);
      }
      return response;
    } catch (error) {
      lastError = error;
      console.error(
        `[supabase-fetch-error] ${describeRequestUrl(input)} (attempt ${attempt}/${maxAttempts}):`,
        error instanceof Error ? error.message : String(error),
      );
      if (attempt >= maxAttempts || init?.signal?.aborted) throw error;
    }
  }
  throw lastError;
}
