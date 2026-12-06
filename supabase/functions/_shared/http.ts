export function headers(request: Request): Headers {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((s) => s.trim());
  const origin = request.headers.get('origin') || '';
  const result = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  });
  if (allowed.includes(origin)) result.set('Access-Control-Allow-Origin', origin);
  return result;
}
export function reply(request: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: headers(request) });
}
export function preflight(request: Request, maxBodyBytes = 8192): Response | null {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Méthode non autorisée.' }, 405);
  const origin = request.headers.get('origin');
  if (origin && !headers(request).has('Access-Control-Allow-Origin'))
    return reply(request, { error: 'Origine non autorisée.' }, 403);
  const length = Number(request.headers.get('content-length') || 0);
  if (length > maxBodyBytes) return reply(request, { error: 'Requête trop longue.' }, 413);
  return null;
}
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > 8192) throw new Error('Requête trop longue.');
  const value = JSON.parse(raw);
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw new Error('Requête invalide.');
  return value;
}
export const isUUID = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function must<T extends { data: unknown; error: unknown }>(result: T): T['data'] {
  if (result.error) throw new Error('Opération impossible. Vérifiez les données et réessayez.');
  return result.data;
}
