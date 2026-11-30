import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import dns from 'dns';
import dotenv from 'dotenv';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();
dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';


function getGoogleMapsKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// In-memory sliding window rate limiter per IP
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const history = (rateBuckets.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (history.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before retrying.',
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      });
      return;
    }
    history.push(now);
    rateBuckets.set(ip, history);
    next();
  };
}

// SSRF protection for website verification probes
function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  if (net.isIPv4(host)) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }

  if (net.isIPv6(host)) {
    const lower = host.toLowerCase();
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

function validatePublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    if (isPrivateOrBlockedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function startServer() {
  if (!process.env.VITE_GOOGLE_MAPS_API_KEY && process.env.GOOGLE_MAPS_API_KEY) {
    process.env.VITE_GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '1mb'}));

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    next();
  });

  // Health & provider configuration status
  app.get('/api/health', (_req, res) => {
    const hasGemini = Boolean(getGeminiClient());
    const hasGoogleMaps = Boolean(getGoogleMapsKey());
    res.json({
      status: 'ok',
      providers: {
        googleMaps: {available: hasGoogleMaps},
        googleSearch: {available: hasGemini},
        gemini: {available: hasGemini, models: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']},
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Public browser Maps JS API key resolver (used if not inlined at Vite build time)
  app.get('/api/config/maps', (_req, res) => {
    const apiKey = getGoogleMapsKey();
    res.json({
      configured: Boolean(apiKey),
      apiKey,
    });
  });

  // Geocode Indian locations via Google Maps Geocoding REST API (server-side proxy avoids CORS)
  app.post('/api/discovery/geocode', rateLimit(20, 60_000), async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query || query.length < 2 || query.length > 160) {
      res.status(400).json({error: 'Location query must be between 2 and 160 characters.'});
      return;
    }

    const mapsKey = getGoogleMapsKey();
    if (!mapsKey) {
      res.status(503).json({
        error: 'Google Maps API key is not configured on the server.',
        fallbackAvailable: true,
      });
      return;
    }

    const searchParams = new URLSearchParams({
      address: `${query}, India`,
      components: 'country:IN',
      region: 'in',
      language: 'en',
      key: mapsKey,
    });

    try {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?${searchParams.toString()}`,
        {
          headers: {
            Accept: 'application/json',
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          signal: AbortSignal.timeout(10_000),
        }
      );

      if (response.status === 429) {
        res.status(429).json({
          error: 'Google Maps Geocoding quota reached. Please try again later.',
          quotaExceeded: true,
        });
        return;
      }

      const payload = (await response.json()) as {
        status?: string;
        error_message?: string;
        error?: {status?: string; message?: string};
        results?: Array<{
          place_id?: string;
          formatted_address?: string;
          geometry?: {location?: {lat?: number; lng?: number}};
          address_components?: Array<{long_name?: string; types?: string[]}>;
        }>;
      };

      if (
        payload.status === 'OVER_QUERY_LIMIT' ||
        payload.status === 'OVER_DAILY_LIMIT' ||
        payload.error?.status === 'RESOURCE_EXHAUSTED'
      ) {
        res.status(429).json({
          error: payload.error_message || payload.error?.message || 'Google Maps Geocoding quota reached.',
          quotaExceeded: true,
        });
        return;
      }

      if (payload.status === 'ZERO_RESULTS') {
        res.json({results: []});
        return;
      }

      if (!response.ok || (payload.status && payload.status !== 'OK')) {
        res.status(502).json({
          error: payload.error_message || `Google Maps Geocoding returned ${payload.status || response.status}`,
          fallbackAvailable: true,
        });
        return;
      }

      const results = (payload.results ?? [])
        .map((item) => {
          const components = item.address_components ?? [];
          const findComp = (type: string) =>
            components.find((c) => c.types?.includes(type))?.long_name || '';
          const city =
            findComp('locality') ||
            findComp('sublocality_level_1') ||
            findComp('administrative_area_level_2') ||
            '';
          const state = findComp('administrative_area_level_1') || '';
          return {
            placeId: String(item.place_id || `${Date.now()}`),
            displayName: item.formatted_address || query,
            lat: Number(item.geometry?.location?.lat),
            lng: Number(item.geometry?.location?.lng),
            city,
            state,
          };
        })
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
        .slice(0, 5);

      res.json({results});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Geocoding lookup failed';
      res.status(502).json({error: `Unable to reach Google Maps Geocoding API: ${message}`});
    }
  });



  // Safe website reachability probe with SSRF protection
  app.post('/api/verify/website', rateLimit(30, 60_000), async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const safeUrl = validatePublicHttpUrl(rawUrl);
    if (!safeUrl) {
      res.status(400).json({error: 'Invalid or restricted website URL.'});
      return;
    }

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'XMAX-LEADS-Verifier/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(7_000),
      });

      const finalUrl = validatePublicHttpUrl(response.url);
      if (!finalUrl) {
        res.status(400).json({error: 'Redirected to restricted host.'});
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      let pageTitle = '';
      if (contentType.includes('text/html')) {
        const text = (await response.text()).slice(0, 24_000);
        const match = text.match(/<title[^>]*>([^<]{1,180})<\/title>/i);
        if (match) pageTitle = match[1].trim();
      }

      res.json({
        reachable: response.ok,
        statusCode: response.status,
        finalUrl: finalUrl.toString(),
        pageTitle,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.json({
        reachable: false,
        statusCode: 0,
        error: err instanceof Error ? err.message : 'Connection failed',
        checkedAt: new Date().toISOString(),
      });
    }
  });

  // Gemini Search Grounding & Maps Grounding official website verification
  app.post('/api/gemini/verify-website', rateLimit(20, 60_000), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        error: 'Gemini API key is not configured on the server. Use manual verification links instead.',
      });
      return;
    }

    const businessName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const area = typeof req.body?.area === 'string' ? req.body.area.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const lat = typeof req.body?.lat === 'number' ? req.body.lat : undefined;
    const lng = typeof req.body?.lng === 'number' ? req.body.lng : undefined;
    const mode = req.body?.mode === 'maps' ? 'maps' : 'search';

    if (!businessName) {
      res.status(400).json({error: 'Business name is required.'});
      return;
    }

    try {
      if (mode === 'maps') {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Check Google Maps listing details for "${businessName}" near "${area}, Bengaluru, India"${phone ? ` (phone: ${phone})` : ''}. State whether an independent official website URL is listed, or if only social/directory links or no website is listed. Never fabricate URLs.`,
          config: {
            tools: [{googleMaps: {}}],
            ...(typeof lat === 'number' && typeof lng === 'number'
              ? {
                  toolConfig: {
                    retrievalConfig: {
                      latLng: {latitude: lat, longitude: lng},
                    },
                  },
                }
              : {}),
          },
        });

        const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const groundingUrls = chunks
          .map((c: any) => ({
            title: c.maps?.title || c.web?.title || 'Google Maps Reference',
            uri: c.maps?.uri || c.web?.uri || '',
          }))
          .filter((g: {uri: string}) => Boolean(g.uri));

        res.json({
          available: true,
          mode: 'maps',
          summary: response.text ?? 'No summary returned.',
          groundingUrls,
          checkedAt: new Date().toISOString(),
        });
        return;
      }

      // Search Grounding mode
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Verify if the local business "${businessName}" in "${area}, Bengaluru, India"${phone ? ` (phone: ${phone})` : ''} has an independent official website. Distinguish independent business domains from directories (Justdial, Practo, IndiaMART, Google Maps, Zomato, Swiggy) and social profiles (Instagram, Facebook). Report only what you observe in search results. Do not invent URLs.`,
        config: {
          tools: [{googleSearch: {}}],
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundingUrls = chunks
        .map((c: any) => ({
          title: c.web?.title || 'Search Result',
          uri: c.web?.uri || '',
        }))
        .filter((g: {uri: string}) => Boolean(g.uri));

      res.json({
        available: true,
        mode: 'search',
        summary: response.text ?? 'No summary returned.',
        groundingUrls,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini grounding verification failed';
      res.status(502).json({available: false, error: msg});
    }
  });

  // Google Maps & Google Search Grounding discovery for real local leads with mobile phone numbers
  app.post('/api/discovery/google-leads', rateLimit(15, 60_000), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.json({
        available: false,
        leads: [],
        groundingUrls: [],
        notices: ['Gemini Search & Maps Grounding is not configured on the server.'],
      });
      return;
    }

    const locationName = typeof req.body?.locationName === 'string' ? req.body.locationName.trim() : '';
    const city = typeof req.body?.city === 'string' && req.body.city.trim() ? req.body.city.trim() : 'Bengaluru';
    const radiusKm = Number(req.body?.radiusKm) || 2;
    const lat = typeof req.body?.lat === 'number' ? req.body.lat : undefined;
    const lng = typeof req.body?.lng === 'number' ? req.body.lng : undefined;
    const rawCats = Array.isArray(req.body?.categories)
      ? req.body.categories.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 6)
      : [];

    if (!locationName || rawCats.length === 0) {
      res.status(400).json({error: 'Location name and at least one category are required.'});
      return;
    }

    const catList = rawCats.join(', ');
    const notices: string[] = [];
    const groundedChunksAll: Array<{title: string; uri: string; provider: 'Google Maps Places' | 'Google Search Grounding'}> = [];
    const textSections: string[] = [];

    const runWithModelFallback = async (
      fn: (model: string) => Promise<any>
    ): Promise<any> => {
      const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let lastErr: unknown;
      for (const model of models) {
        try {
          return await fn(model);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    };

    // Execute Google Maps Grounding and Google Search Grounding in parallel (separate calls per API constraint)
    const [mapsResult, searchResult] = await Promise.allSettled([
      runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `Find real local businesses in ${locationName}, ${city}, India within ${radiusKm} km matching these categories: ${catList}.
Focus specifically on businesses that have a publicly listed Indian mobile phone number (+91 9/8/7/6...).
For each real business found, include:
1. Exact business name
2. Category
3. Full address in ${locationName}
4. Public phone number(s) (especially mobile numbers)
5. Official website URL if they have an independent website, or note "No independent website" / directory or social profile link.
Strict rule: Report ONLY real businesses and phone numbers present in Google Maps results. Never invent or guess numbers.`,
          config: {
            tools: [{googleMaps: {}}],
            ...(typeof lat === 'number' && typeof lng === 'number'
              ? {
                  toolConfig: {
                    retrievalConfig: {
                      latLng: {latitude: lat, longitude: lng},
                    },
                  },
                }
              : {}),
          },
        })
      ),
      runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `Search the web for real local businesses in "${locationName}" ${city} India (${catList}) that list a public Indian mobile contact number (+91 6/7/8/9...).
Also note whether each business has an independent official website domain or only appears on directories (Justdial, IndiaMART, Practo, Sulekha, Google Maps) or Instagram/Facebook.
List business name, category, address, phone number(s), website status/URL, and source URL. Never invent businesses or phone numbers.`,
          config: {
            tools: [{googleSearch: {}}],
          },
        })
      ),
    ]);

    if (mapsResult.status === 'fulfilled') {
      const text = mapsResult.value?.text?.trim();
      if (text) textSections.push(`=== GOOGLE MAPS GROUNDED RESULTS ===\n${text}`);
      const chunks = mapsResult.value?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const c of chunks) {
        const uri = c?.maps?.uri || c?.web?.uri || '';
        const title = c?.maps?.title || c?.web?.title || 'Google Maps Reference';
        if (uri) groundedChunksAll.push({title, uri, provider: 'Google Maps Places'});
      }
    } else {
      const msg = mapsResult.reason instanceof Error ? mapsResult.reason.message : 'Google Maps Grounding temporarily unavailable.';
      notices.push(`Google Maps Grounding: ${msg}`);
    }

    if (searchResult.status === 'fulfilled') {
      const text = searchResult.value?.text?.trim();
      if (text) textSections.push(`=== GOOGLE SEARCH GROUNDED RESULTS ===\n${text}`);
      const chunks = searchResult.value?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const c of chunks) {
        const uri = c?.web?.uri || '';
        const title = c?.web?.title || 'Google Search Result';
        if (uri) groundedChunksAll.push({title, uri, provider: 'Google Search Grounding'});
      }
    } else {
      const msg = searchResult.reason instanceof Error ? searchResult.reason.message : 'Google Search Grounding temporarily unavailable.';
      notices.push(`Google Search Grounding: ${msg}`);
    }

    if (textSections.length === 0) {
      res.json({
        available: false,
        leads: [],
        groundingUrls: groundedChunksAll.slice(0, 20),
        notices,
      });
      return;
    }

    // Structured extraction pass (no grounding tools combined with responseSchema)
    const combinedEvidence = `${textSections.join('\n\n')}\n\n=== GROUNDING REFERENCE URLS ===\n${groundedChunksAll
      .slice(0, 25)
      .map((g) => `- [${g.provider}] ${g.title}: ${g.uri}`)
      .join('\n')}`;

    try {
      const extraction = await runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `Extract structured business leads ONLY from the grounded findings below. Never invent any business name, address, website, or phone number that does not explicitly appear in the evidence text.\n\n${combinedEvidence}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                leads: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: {type: Type.STRING},
                      categoryName: {type: Type.STRING},
                      address: {type: Type.STRING},
                      phone: {type: Type.STRING},
                      websiteUrl: {type: Type.STRING},
                      sourceUrl: {type: Type.STRING},
                      provider: {type: Type.STRING},
                    },
                    required: ['name', 'phone'],
                  },
                },
              },
              required: ['leads'],
            },
          },
        })
      );

      const parsed = JSON.parse(extraction.text || '{"leads":[]}') as {
        leads?: Array<{
          name?: string;
          categoryName?: string;
          address?: string;
          phone?: string;
          websiteUrl?: string;
          sourceUrl?: string;
          provider?: string;
        }>;
      };

      const leads = (parsed.leads ?? [])
        .filter((l) => typeof l.name === 'string' && l.name.trim().length > 1)
        .map((l) => ({
          name: l.name!.trim(),
          categoryName: (l.categoryName || rawCats[0] || 'Local Business').trim(),
          address: (l.address || `${locationName}, ${city}`).trim(),
          phone: (l.phone || '').trim(),
          websiteUrl: (l.websiteUrl || '').trim(),
          sourceUrl: (l.sourceUrl || groundedChunksAll[0]?.uri || 'https://www.google.com/search').trim(),
          provider: l.provider?.includes('Maps') ? 'Google Maps Places' : 'Google Search Grounding',
        }));

      res.json({
        available: true,
        leads,
        groundingUrls: groundedChunksAll.slice(0, 25),
        notices,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Structured extraction failed';
      notices.push(msg);
      res.json({
        available: false,
        leads: [],
        groundingUrls: groundedChunksAll.slice(0, 25),
        notices,
      });
    }
  });

  // Optional Gemini AI Sales Assistant (Fast Lite vs Deep Thinking Hydrogen)
  app.post('/api/gemini/assist', rateLimit(20, 60_000), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        error: 'Gemini API is not configured. Editable non-AI templates remain available.',
      });
      return;
    }

    const {business, language = 'English', task = 'WhatsApp Draft', deepThinking = false} = req.body ?? {};
    if (!business?.name) {
      res.status(400).json({error: 'Business details are required.'});
      return;
    }

    const selectedModel = deepThinking ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
    const prompt = `Create a ${task} in ${language} for x.max Digital Marketing & Creative Agency (Bengaluru) targeting this real local business:
- Business Name: ${business.name}
- Categories: ${(business.categoryNames || []).join(', ')}
- Area: ${business.primaryArea || 'Bengaluru'}
- Website Status: ${business.websiteStatus}
- Recommended x.max Services: ${(business.recommendedServices || []).join(', ')}

Rules:
- Use ONLY the business information provided above.
- Never invent website flaws, fake audit numbers, or fabricated statistics.
- Keep tone respectful, concise, and agency-professional.`;

    try {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a B2B sales copywriter for x.max Digital Marketing & Creative Agency in Bengaluru. Be factual, concise, and never fabricate business metrics or website problems.',
          ...(deepThinking ? {thinkingConfig: {thinkingLevel: ThinkingLevel.HIGH}} : {}),
        },
      });

      res.json({
        available: true,
        model: selectedModel,
        text: response.text ?? '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini sales assistant request failed';
      res.status(502).json({available: false, error: msg});
    }
  });

  // Google Forms proxy routes (uses client OAuth Bearer token)
  app.post('/api/forms/create', rateLimit(15, 60_000), async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({error: 'Google Workspace sign-in token is required.'});
      return;
    }

    const title = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : 'x.max Digital Marketing — Client Discovery Form';

    try {
      const createRes = await fetch('https://forms.googleapis.com/v1/forms', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          info: {
            title,
            documentTitle: title,
          },
        }),
        signal: AbortSignal.timeout(12_000),
      });

      const formData = (await createRes.json()) as any;
      if (!createRes.ok) {
        res.status(createRes.status).json({error: formData?.error?.message || 'Failed to create Google Form'});
        return;
      }

      const formId = encodeURIComponent(String(formData.formId || '').trim());
      // Populate standard lead discovery questions via batchUpdate
      await fetch(`https://forms.googleapis.com/v1/forms/${formId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              createItem: {
                item: {
                  title: 'Business Name',
                  questionItem: {question: {required: true, textQuestion: {paragraph: false}}},
                },
                location: {index: 0},
              },
            },
            {
              createItem: {
                item: {
                  title: 'Contact Phone / WhatsApp Number',
                  questionItem: {question: {required: true, textQuestion: {paragraph: false}}},
                },
                location: {index: 1},
              },
            },
            {
              createItem: {
                item: {
                  title: 'Business Area / Locality (e.g. Jigani, Electronic City)',
                  questionItem: {question: {required: false, textQuestion: {paragraph: false}}},
                },
                location: {index: 2},
              },
            },
            {
              createItem: {
                item: {
                  title: 'Services Needed (Website, SEO, Social Media, Branding, Video)',
                  questionItem: {question: {required: false, textQuestion: {paragraph: true}}},
                },
                location: {index: 3},
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });

      res.json({
        formId: formData.formId,
        responderUri: formData.responderUri,
        title: formData.info?.title || title,
      });
    } catch (err) {
      res.status(502).json({error: err instanceof Error ? err.message : 'Google Forms API error'});
    }
  });

  app.get('/api/forms/responses', rateLimit(20, 60_000), async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({error: 'Google Workspace sign-in token is required.'});
      return;
    }

    const rawFormId = typeof req.query?.formId === 'string' ? req.query.formId.trim() : '';
    if (!rawFormId || !/^[a-zA-Z0-9_-]{8,128}$/.test(rawFormId)) {
      res.status(400).json({error: 'Valid Google Form ID is required.'});
      return;
    }

    const safeFormId = encodeURIComponent(rawFormId);
    try {
      const [formMetaRes, responsesRes] = await Promise.all([
        fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
          headers: {Authorization: authHeader},
          signal: AbortSignal.timeout(12_000),
        }),
        fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses`, {
          headers: {Authorization: authHeader},
          signal: AbortSignal.timeout(12_000),
        }),
      ]);

      const formMeta = (await formMetaRes.json()) as any;
      const responsesData = (await responsesRes.json()) as any;

      if (!formMetaRes.ok) {
        res.status(formMetaRes.status).json({error: formMeta?.error?.message || 'Unable to load form metadata'});
        return;
      }
      if (!responsesRes.ok) {
        res.status(responsesRes.status).json({error: responsesData?.error?.message || 'Unable to load form responses'});
        return;
      }

      res.json({
        formTitle: formMeta?.info?.title || 'Google Form',
        items: formMeta?.items || [],
        responses: responsesData?.responses || [],
      });
    } catch (err) {
      res.status(502).json({error: err instanceof Error ? err.message : 'Failed to fetch Google Form responses'});
    }
  });

  // Guarantee all unknown or unmatched /api requests return JSON instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({error: 'API endpoint not found.'});
  });

  const httpServer = http.createServer(app);

  // Frontend middleware / static serving
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server: httpServer},
        hmr: process.env.DISABLE_HMR === 'true' ? false : {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`X.MAX LEADS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start X.MAX LEADS server:', err);
  process.exit(1);
});
