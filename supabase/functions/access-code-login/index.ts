import { adminClient, anonymousClient, hashCode } from '../_shared/supabase.ts';
import { isValidAccessCode, normalizeCode } from '../_shared/access-codes.ts';
import { isUUID, preflight, readBody, reply } from '../_shared/http.ts';

Deno.serve(async (request: Request) => {
  const early = preflight(request);
  if (early) return early;
  try {
    const secret = Deno.env.get('LOGIN_RATE_LIMIT_SECRET');
    if (!secret || secret.length < 32)
      return reply(
        request,
        { error: 'Connexion non configurée. Contactez le maître du jeu.' },
        503,
      );
    const admin = adminClient();
    // Supabase's gateway supplies CF-Connecting-IP. Unknown gateways deliberately
    // share one bucket rather than trusting client-provided X-Forwarded-For.
    const ip = request.headers.get('cf-connecting-ip') || 'unknown-gateway';
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const digest = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip)),
    );
    const bucket = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
    const limit = await admin.rpc('consume_login_attempt', { p_key: bucket });
    if (limit.error) return reply(request, { error: 'Connexion momentanément indisponible.' }, 503);
    if (!limit.data)
      return reply(request, { error: 'Trop de tentatives. Réessayez dans dix minutes.' }, 429);
    const body = await readBody(request);
    const code = typeof body.code === 'string' ? normalizeCode(body.code) : '';
    if (!isValidAccessCode(code))
      return reply(request, { error: 'Code invalide ou révoqué.' }, 401);
    const lookup = await admin.rpc('lookup_access_code', { p_hash: await hashCode(code) });
    if (lookup.error || !lookup.data?.[0])
      return reply(request, { error: 'Code invalide ou révoqué.' }, 401);
    const found = lookup.data[0];
    const account = await admin.auth.admin.getUserById(found.user_id);
    if (account.error || !account.data.user?.email)
      return reply(request, { error: 'Code invalide ou révoqué.' }, 401);
    const link = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: account.data.user.email,
    });
    if (link.error || !link.data.properties?.hashed_token || link.data.user?.id !== found.user_id)
      return reply(request, { error: 'Connexion momentanément indisponible.' }, 503);
    const session = await anonymousClient().auth.verifyOtp({
      token_hash: link.data.properties.hashed_token,
      type: 'magiclink',
    });
    if (session.error || !session.data.session)
      return reply(request, { error: 'Connexion momentanément indisponible.' }, 503);
    // A code revoked during token issuance must not be accepted by this endpoint.
    const recheck = await admin.rpc('lookup_access_code', { p_hash: await hashCode(code) });
    if (
      recheck.error ||
      recheck.data?.[0]?.user_id !== found.user_id ||
      recheck.data?.[0]?.access_generation !== found.access_generation
    )
      return reply(request, { error: 'Code invalide ou révoqué.' }, 401);
    // This JWT came directly from GoTrue verifyOtp, never from request input.
    const encoded = session.data.session.access_token
      .split('.')[1]
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
    if (!isUUID(claims.session_id) || claims.sub !== found.user_id)
      return reply(request, { error: 'Session non valide.' }, 503);
    const registered = await admin.rpc('register_participant_session', {
      p_participant_id: found.participant_id,
      p_generation: found.access_generation,
      p_session_id: claims.session_id,
    });
    if (registered.error) return reply(request, { error: 'Code invalide ou révoqué.' }, 401);
    return reply(request, { session: session.data.session });
  } catch {
    // Never log a submitted code, session, generated link, or service credentials.
    return reply(
      request,
      { error: 'Connexion impossible. Vérifiez votre code et réessayez.' },
      400,
    );
  }
});
