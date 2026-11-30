/**
 * Optional Cloudflare Workers Free proxy for X.MAX LEADS
 * Deploy when hosting the frontend on Cloudflare Pages Free and needing CORS/rate-limit control.
 */

export interface Env {
  ALLOWED_ORIGIN?: string;
}

const APPROVED_OVERPASS_URLS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const APPROVED_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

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

    if (request.method === 'POST' && url.pathname === '/api/discovery/overpass') {
      const body = (await request.json().catch(() => null)) as {query?: string} | null;
      if (!body?.query || !body.query.includes('[out:json]') || body.query.length > 15_000) {
        return new Response(JSON.stringify({error: 'Invalid Overpass QL payload'}), {
          status: 400,
          headers: {...headers, 'Content-Type': 'application/json'},
        });
      }

      let lastStatus = 502;
      let lastText = JSON.stringify({error: 'Overpass mirrors unavailable'});
      let retryAfter: string | null = null;

      for (const endpoint of APPROVED_OVERPASS_URLS) {
        try {
          const upstream = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              Accept: '*/*',
              'User-Agent': 'XMAX-LEADS-CF-Worker/1.0',
            },
            body: new URLSearchParams({data: body.query}).toString(),
          });

          if (upstream.ok) {
            const data = await upstream.json();
            return new Response(JSON.stringify({endpoint, data}), {
              status: 200,
              headers: {...headers, 'Content-Type': 'application/json'},
            });
          }

          lastStatus = upstream.status;
          retryAfter = upstream.headers.get('Retry-After');
          lastText = await upstream.text();
        } catch {
          // Try next Overpass mirror
        }
      }

      return new Response(lastText, {
        status: lastStatus,
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          ...(retryAfter ? {'Retry-After': retryAfter} : {}),
        },
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/discovery/geocode') {
      const body = (await request.json().catch(() => null)) as {query?: string} | null;
      const q = body?.query?.trim();
      if (!q || q.length < 2 || q.length > 160) {
        return new Response(JSON.stringify({error: 'Invalid location query'}), {
          status: 400,
          headers: {...headers, 'Content-Type': 'application/json'},
        });
      }

      const params = new URLSearchParams({
        q: `${q}, India`,
        format: 'jsonv2',
        addressdetails: '1',
        limit: '5',
        countrycodes: 'in',
      });

      const upstream = await fetch(`${APPROVED_NOMINATIM_URL}?${params.toString()}`, {
        headers: {
          'User-Agent': 'XMAX-LEADS-CF-Worker/1.0',
          Accept: 'application/json',
        },
      });

      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: {...headers, 'Content-Type': 'application/json'},
      });
    }

    return new Response(JSON.stringify({error: 'Not found'}), {
      status: 404,
      headers: {...headers, 'Content-Type': 'application/json'},
    });
  },
};
