import { adminClient, hashCode } from '../_shared/supabase.ts';
import { generateCode, generateAuthPassword, normalizeCode } from '../_shared/access-codes.ts';
import { isUUID, must, preflight, readBody, reply } from '../_shared/http.ts';

Deno.serve(async (request: Request) => {
  const early = preflight(request);
  if (early) return early;
  try {
    const admin = adminClient();
    const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!bearer) return reply(request, { error: 'Authentification requise.' }, 401);
    const identity = await admin.auth.getUser(bearer);
    if (identity.error || !identity.data.user)
      return reply(request, { error: 'Session invalide.' }, 401);
    const userId = identity.data.user.id;
    const gm = await admin
      .from('game_masters')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (gm.error || !gm.data)
      return reply(request, { error: 'Accès réservé au maître du jeu.' }, 403);
    const body = await readBody(request);
    const action = body.action;
    if (!['create', 'update', 'delete', 'regenerate', 'revoke'].includes(String(action)))
      return reply(request, { error: 'Action invalide.' }, 400);
    let participant: { id: string; game_id: string; user_id: string } | null = null;
    let gameId = body.gameId;
    if (action !== 'create') {
      if (!isUUID(body.id)) return reply(request, { error: 'Participant invalide.' }, 400);
      participant = must(
        await admin
          .from('participants')
          .select('id,game_id,user_id')
          .eq('id', body.id)
          .maybeSingle(),
      );
      if (!participant) return reply(request, { error: 'Participant introuvable.' }, 404);
      gameId = participant.game_id;
    }
    if (!isUUID(gameId)) return reply(request, { error: 'Partie invalide.' }, 400);
    const game = must(
      await admin.from('games').select('id').eq('id', gameId).eq('owner_id', userId).maybeSingle(),
    );
    if (!game) return reply(request, { error: 'Accès refusé.' }, 403);
    if (action === 'delete' && participant) {
      // Storage can prevent deleting an Auth user who owns uploaded objects.
      // Retain a disabled identity so shared message images keep working; remove
      // every game permission and the participant/private chat transactionally.
      must(await admin.rpc('revoke_access_code', { p_participant_id: participant.id }));
      must(await admin.auth.admin.updateUserById(participant.user_id, { ban_duration: '876000h' }));
      must(await admin.from('participants').delete().eq('id', participant.id));
      return reply(request, { ok: true });
    }
    if (action === 'revoke' && participant) {
      must(await admin.rpc('revoke_access_code', { p_participant_id: participant.id }));
      return reply(request, { ok: true });
    }
    if (action === 'regenerate' && participant) {
      const code = generateCode();
      must(
        await admin.rpc('set_access_code', {
          p_participant_id: participant.id,
          p_hash: await hashCode(normalizeCode(code)),
        }),
      );
      return reply(request, { code });
    }
    const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
    if (!firstName || firstName.length > 80)
      return reply(request, { error: 'Le prénom doit contenir 1 à 80 caractères.' }, 400);
    const characterId = body.characterId ?? null;
    if (characterId !== null) {
      if (!isUUID(characterId)) return reply(request, { error: 'Personnage invalide.' }, 400);
      const character = must(
        await admin
          .from('characters')
          .select('id')
          .eq('id', characterId)
          .eq('game_id', gameId)
          .maybeSingle(),
      );
      if (!character)
        return reply(request, { error: 'Le personnage doit appartenir à cette partie.' }, 400);
    }
    if (action === 'update' && participant) {
      const updated = must(
        await admin
          .from('participants')
          .update({ first_name: firstName, character_id: characterId })
          .eq('id', participant.id)
          .select()
          .single(),
      );
      return reply(request, { participant: updated });
    }
    const id = crypto.randomUUID();
    const account = must(
      await admin.auth.admin.createUser({
        email: `participant-${id}@entracte.invalid`,
        email_confirm: true,
        // Separate 256-bit credential; remains below Auth's 72-byte bcrypt limit.
        password: generateAuthPassword(),
      }),
    );
    if (!account.user) throw new Error('Création du compte impossible.');
    try {
      const created = must(
        await admin
          .from('participants')
          .insert({
            id,
            game_id: gameId,
            user_id: account.user.id,
            first_name: firstName,
            character_id: characterId,
          })
          .select()
          .single(),
      );
      const code = generateCode();
      must(
        await admin.rpc('set_access_code', {
          p_participant_id: id,
          p_hash: await hashCode(normalizeCode(code)),
        }),
      );
      return reply(request, { participant: created, code });
    } catch (error) {
      await admin.auth.admin.deleteUser(account.user.id);
      throw error;
    }
  } catch {
    return reply(
      request,
      { error: 'Opération impossible. Vérifiez que le personnage est disponible, puis réessayez.' },
      400,
    );
  }
});
