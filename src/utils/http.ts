export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  headers: Headers;
  data: T | null;
  errorText?: string;
}

/**
 * Safely parses JSON responses without throwing `Unexpected token '<'`
 * when an upstream proxy or gateway returns an HTML error page.
 */
export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeJsonResult<T>> {
  const response = await fetch(input, init);
  const rawText = await response.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      data: null,
      errorText: response.ok ? undefined : `Server returned empty response (HTTP ${response.status})`,
    };
  }

  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      status: response.status >= 400 ? response.status : 502,
      headers: response.headers,
      data: null,
      errorText:
        'Upstream server temporarily returned a busy/gateway page instead of JSON. Retrying alternate source.',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      status: response.status >= 400 ? response.status : 502,
      headers: response.headers,
      data: null,
      errorText: 'Received invalid JSON from upstream data service.',
    };
  }
}
