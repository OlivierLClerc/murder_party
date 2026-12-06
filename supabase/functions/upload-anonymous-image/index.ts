import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { adminClient } from '../_shared/supabase.ts';
import { isUUID, preflight, reply } from '../_shared/http.ts';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_IMAGE_BYTES + 65536;

async function boundedForm(request: Request): Promise<FormData> {
  if (!request.body) throw new Error('Empty request');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new Error('Request too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(bytes, {
    headers: { 'Content-Type': request.headers.get('content-type') || '' },
  }).formData();
}

Deno.serve(async (request: Request) => {
  const early = preflight(request, MAX_REQUEST_BYTES);
  if (early) return early;
  try {
    const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!bearer) return reply(request, { error: 'Authentification requise.' }, 401);
    const admin = adminClient();
    const identity = await admin.auth.getUser(bearer);
    if (identity.error || !identity.data.user)
      return reply(request, { error: 'Session invalide.' }, 401);
    const form = await boundedForm(request);
    const messageId = form.get('messageId');
    const conversationId = form.get('conversationId');
    const file = form.get('file');
    if (!isUUID(messageId) || !isUUID(conversationId) || !(file instanceof File))
      return reply(request, { error: 'Image ou conversation invalide.' }, 400);
    if (file.type !== 'image/jpeg' || !file.size || file.size > MAX_IMAGE_BYTES)
      return reply(request, { error: 'Choisissez une image JPEG de 5 Mo maximum.' }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
      return reply(request, { error: 'Image JPEG invalide.' }, 400);
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    // The user's JWT and database policies authorize the opaque reservation.
    // Only the server uploads bytes: no participant UUID enters Storage ownership.
    const reservation = await caller.rpc('prepare_anonymous_upload', {
      p_id: messageId,
      p_conversation_id: conversationId,
    });
    if (reservation.error || typeof reservation.data !== 'string')
      return reply(request, { error: 'Cet envoi n’est pas autorisé.' }, 403);
    const path = reservation.data;
    const uploaded = await admin.storage.from('attachments').upload(path, bytes, {
      contentType: 'image/jpeg',
      cacheControl: '300',
      upsert: false,
    });
    if (
      uploaded.error &&
      String(uploaded.error.statusCode) !== '409' &&
      !/already exists|duplicate/i.test(uploaded.error.message)
    )
      return reply(request, { error: 'L’envoi de l’image a échoué. Réessayez.' }, 400);
    let size = file.size;
    if (uploaded.error) {
      // A retry keeps the original object, even if a different file was supplied.
      const stored = await admin.storage.from('attachments').info(path);
      if (stored.error || !stored.data.size)
        return reply(request, { error: 'Impossible de vérifier l’image. Réessayez.' }, 400);
      size = stored.data.size;
    }
    return reply(request, { path, name: 'image.jpg', mime_type: 'image/jpeg', size });
  } catch {
    // Never log JWTs, uploaded bytes, or identifying request data.
    return reply(request, { error: 'L’envoi de l’image a échoué. Réessayez.' }, 400);
  }
});
