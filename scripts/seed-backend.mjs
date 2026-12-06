import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { safeSeedError, validateBackendConfig } from './lib/backend-config.mjs';
import {
  assertProgressScope,
  planSeedResume,
  readSeedProgress,
  retainSeedCredential,
  uniqueSeedGame,
  writeSeedProgress,
} from './lib/seed-progress.mjs';

async function main() {
  const config = validateBackendConfig(process.env);
  const admin = createClient(config.url, config.serverKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const gm = createClient(config.url, config.publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  function ok({ data, error }) {
    if (error) throw new Error(error.message);
    return data;
  }
  let signedIn = false;
  try {
    const firstName = process.env.GM_FIRST_NAME || 'Camille';
    let user;
    for (let page = 1; !user; page++) {
      const { users } = ok(await admin.auth.admin.listUsers({ page, perPage: 100 }));
      user = users.find(
        (value) => value.email?.toLowerCase() === process.env.GM_EMAIL.toLowerCase(),
      );
      if (users.length < 100) break;
    }
    if (!user)
      user = ok(
        await admin.auth.admin.createUser({
          email: process.env.GM_EMAIL,
          password: process.env.GM_PASSWORD,
          email_confirm: true,
        }),
      ).user;
    ok(await admin.from('game_masters').upsert({ user_id: user.id, first_name: firstName }));
    ok(
      await gm.auth.signInWithPassword({
        email: process.env.GM_EMAIL,
        password: process.env.GM_PASSWORD,
      }),
    );
    console.log('Compte maître du jeu configuré.');
    signedIn = true;
    if (process.argv.includes('--gm-only')) return;
    if (process.env.CONFIRM_DEVELOPMENT_SEED !== 'yes')
      throw new Error(
        'Pour créer les données fictives, définissez CONFIRM_DEVELOPMENT_SEED=yes sur un projet de développement uniquement. Le compte MJ est prêt.',
      );

    const gameName = process.env.DEMO_GAME_NAME || '[DÉMO] ENTRACTE';
    const progressPath = '.local/seed-access.json';
    const savedProgress = await readSeedProgress(progressPath);
    const existing = uniqueSeedGame(
      ok(
        await gm
          .from('games')
          .select('id,name,owner_id')
          .eq('name', gameName)
          .eq('owner_id', user.id),
      ),
    );
    assertProgressScope(savedProgress, existing, config.url);
    const createdGame = existing || ok(await gm.rpc('create_game', { p_name: gameName }));
    const game = Array.isArray(createdGame) ? createdGame[0] : createdGame;
    const names = [
      'SEO HAN',
      'YUNA SEO',
      'JAE MIN',
      'MINA PARK',
      'NOA KIM',
      'SORA LEE',
      'JUN SEO',
      'ARIA MOON',
      'TAE RIN',
      'PRESS 01',
      'PRESS 02',
    ];
    const realNames = [
      'Alex',
      'Léa',
      'Hugo',
      'Emma',
      'Noé',
      'Chloé',
      'Louis',
      'Jade',
      'Sam',
      'Presse 1',
      'Presse 2',
    ];
    const accents = [
      '#dce8ae',
      '#e8c8bc',
      '#becddc',
      '#d7c8df',
      '#e3d3af',
      '#c3dace',
      '#c8d0eb',
      '#e9cbd6',
      '#dddfbc',
      '#e8812e',
      '#e8812e',
    ];
    const lorem =
      'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';
    const [characterResult, participantResult] = await Promise.all([
      gm.from('characters').select('id,name').eq('game_id', game.id),
      gm.from('participants').select('id,first_name,character_id,active').eq('game_id', game.id),
    ]);
    const plan = planSeedResume(
      names,
      realNames,
      ok(characterResult),
      ok(participantResult),
      savedProgress,
    );
    let progress = savedProgress || {
      projectUrl: config.url,
      gameId: game.id,
      gameName,
      participants: [],
    };
    // Check that codes can be stored before provisioning more accounts.
    await writeSeedProgress(progressPath, progress);
    let newCharacters = 0;
    let newParticipants = 0;

    async function sampleMessage(conversationId) {
      const messages = ok(
        await gm.from('messages').select('id').eq('conversation_id', conversationId).limit(1),
      );
      if (!messages.length)
        ok(
          await gm.rpc('send_message', {
            p_id: randomUUID(),
            p_conversation_id: conversationId,
            p_body: lorem,
          }),
        );
    }

    async function createParticipant(body) {
      const result = await gm.functions.invoke('manage-participant', { body });
      if (result.error) {
        let detail = '';
        try {
          const response = await result.error.context?.clone().json();
          const message = response?.error || response?.message;
          if (typeof message === 'string') detail = message;
        } catch {
          /* Never display a raw HTML response or complete response payload. */
        }
        const status = result.error.context?.status;
        throw new Error(
          `Création du participant impossible${status ? ` (HTTP ${status})` : ''} : ${detail || result.error.message}`,
        );
      }
      const created = result.data;
      if (!created?.code || !created?.participant?.id)
        throw new Error(
          'La fonction manage-participant n’a pas renvoyé le participant et son code. Vérifiez la partie dans l’administration avant de réessayer.',
        );
      return created;
    }
    const group = ok(
      await gm
        .from('conversations')
        .select('id')
        .eq('game_id', game.id)
        .eq('kind', 'group')
        .single(),
    );
    await sampleMessage(group.id);
    for (let index = 0; index < names.length; index++) {
      const item = plan[index];
      let character = item.character;
      if (!character) {
        character = {
          id: randomUUID(),
          gameId: game.id,
          name: names[index],
          firstName: names[index].split(' ')[0],
          sex: index % 2 ? 'F' : 'M',
          age: 23 + index,
          portrait: `placeholder:${String((index % 9) + 1).padStart(2, '0')}`,
          accent: accents[index],
          isPress: index >= 9,
          context: `${lorem}\n\n${lorem}`,
          dayOf: lorem,
          relations: [1, 2, 3].map((offset) => ({
            id: randomUUID(),
            name: names[(index + offset) % 9],
            description: lorem,
          })),
          secrets: [1, 2, 3].map(() => ({ id: randomUUID(), description: lorem })),
          objectives: [1, 2, 3].map((points) => ({ id: randomUUID(), description: lorem, points })),
        };
        ok(await gm.rpc('save_character', { p_character: character }));
        newCharacters++;
      }
      let participant = item.participant;
      if (!participant) {
        const created = await createParticipant({
          action: 'create',
          gameId: game.id,
          firstName: realNames[index],
          characterId: character.id,
        });
        participant = created.participant;
        progress = retainSeedCredential(progress, {
          participantId: created.participant.id,
          firstName: realNames[index],
          character: names[index],
          code: created.code,
        });
        // Persist immediately: a later message/API failure must not discard this code.
        await writeSeedProgress(progressPath, progress);
        newParticipants++;
      } else {
        const next = retainSeedCredential(progress, {
          participantId: participant.id,
          firstName: realNames[index],
          character: names[index],
          code: null,
          note: 'Participant existant : code non modifié. Si aucun code n’est enregistré, le régénérer depuis l’administration uniquement si nécessaire.',
        });
        if (next !== progress) {
          progress = next;
          await writeSeedProgress(progressPath, progress);
        }
      }
      const privateChat = ok(
        await gm
          .from('conversations')
          .select('id')
          .eq('game_id', game.id)
          .eq('participant_id', participant.id)
          .single(),
      );
      await sampleMessage(privateChat.id);
    }
    console.log(
      `Partie de démonstration prête : onze personnages, onze participants (dont deux membres de la presse) et treize conversations (${newCharacters} personnages et ${newParticipants} participants créés lors de cette exécution).`,
    );
    console.log(
      'Codes personnels : .local/seed-access.json (fichier local ignoré par Git, à garder confidentiel).',
    );
    const missingCodes = progress.participants.filter((entry) => !entry.code).length;
    if (missingCodes)
      console.log(
        `${missingCodes} participant(s) existaient déjà sans code enregistré localement. Leurs codes n’ont pas été modifiés ; utilisez l’administration si une régénération est nécessaire.`,
      );
  } finally {
    if (signedIn) await gm.auth.signOut({ scope: 'local' });
  }
}

await main().catch((error) => {
  console.error(safeSeedError(error, process.env));
  process.exitCode = 1;
});
