/**
 * Optional Cloudflare Workers proxy for X.MAX LEADS
 * Deploy when hosting the frontend on Cloudflare Pages and proxying Google Maps Geocoding.
 */

export interface Env {
  ALLOWED_ORIGIN?: string;
  GOOGLE_MAPS_API_KEY?: string;
}

const GOOGLE_GEOCODE_ENDPOINT = 'https://maps.googleapis.com/maps/api/geocode/json';

function corsHeaders(origin: string | null, allowedOrigin?: string): Record<string, string> {
  const allow = allowedOrigin && origin === allowedOrigin ? allowedOrigin : origin || '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'X-Content-Type-Options': 'nosniff',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const headers = corsHeaders(origin, env.ALLOWED_ORIGIN);

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers});
    }

    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/api/discovery/geocode') {
      const apiKey = env.GOOGLE_MAPS_API_KEY?.trim();
      if (!apiKey) {
        return new Response(JSON.stringify({error: 'Google Maps API key is not configured.'}), {
          status: 503,
          headers: {...headers, 'Content-Type': 'application/json'},
        });
      }

      const body = (await request.json().catch(() => null)) as {query?: string} | null;
      const q = body?.query?.trim();
      if (!q || q.length < 2 || q.length > 160) {
        return new Response(JSON.stringify({error: 'Invalid location query'}), {
          status: 400,
          headers: {...headers, 'Content-Type': 'application/json'},
        });
      }

      const params = new URLSearchParams({
        address: q,
        components: 'country:IN',
        region: 'in',
        language: 'en',
        key: apiKey,
      });

      const upstream = await fetch(`${GOOGLE_GEOCODE_ENDPOINT}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          formatted_address?: string;
          place_id?: string;
          geometry?: {location?: {lat?: number; lng?: number}};
        }>;
      };

      if (
        upstream.status === 429 ||
        data.status === 'OVER_QUERY_LIMIT' ||
        data.status === 'OVER_DAILY_LIMIT' ||
        data.status === 'RESOURCE_EXHAUSTED'
      ) {
        return new Response(
          JSON.stringify({
            error: data.error_message || 'Google Maps Platform quota exceeded',
            quotaExceeded: true,
          }),
          {
            status: 429,
            headers: {...headers, 'Content-Type': 'application/json'},
          }
        );
      }

      if (!upstream.ok || (data.status && data.status !== 'OK' && data.status !== 'ZERO_RESULTS')) {
        return new Response(
          JSON.stringify({error: data.error_message || `Geocoding error (${data.status || upstream.status})`}),
          {
            status: upstream.status >= 400 ? upstream.status : 502,
            headers: {...headers, 'Content-Type': 'application/json'},
          }
        );
      }

      const results = (data.results ?? []).slice(0, 5).map((item) => ({
        displayName: item.formatted_address || q,
        lat: item.geometry?.location?.lat ?? 0,
        lng: item.geometry?.location?.lng ?? 0,
        placeId: item.place_id,
      }));

      return new Response(JSON.stringify({results}), {
        status: 200,
        headers: {...headers, 'Content-Type': 'application/json'},
      });
    }

    return new Response(JSON.stringify({error: 'Not found'}), {
      status: 404,
      headers: {...headers, 'Content-Type': 'application/json'},
    });
  },
};
