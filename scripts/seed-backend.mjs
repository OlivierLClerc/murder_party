import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const required = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'GM_EMAIL',
  'GM_PASSWORD',
];
for (const name of required)
  if (!process.env[name]) throw new Error(`Variable manquante : ${name}`);
const url = process.env.SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const gm = createClient(url, process.env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function ok({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
const firstName = process.env.GM_FIRST_NAME || 'Camille';
if (process.env.GM_PASSWORD.length < 12)
  throw new Error('Choisissez un mot de passe MJ de 12 caractères minimum.');
let user;
for (let page = 1; !user; page++) {
  const { users } = ok(await admin.auth.admin.listUsers({ page, perPage: 100 }));
  user = users.find((value) => value.email?.toLowerCase() === process.env.GM_EMAIL.toLowerCase());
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
if (process.argv.includes('--gm-only')) process.exit(0);
if (process.env.CONFIRM_DEVELOPMENT_SEED !== 'yes')
  throw new Error(
    'Pour créer les données fictives, définissez CONFIRM_DEVELOPMENT_SEED=yes sur un projet de développement uniquement. Le compte MJ est prêt.',
  );

const gameName = process.env.DEMO_GAME_NAME || '[DÉMO] ENTRACTE';
const existing = ok(await gm.from('games').select('id').eq('name', gameName));
if (existing.length)
  throw new Error(
    'Une partie de démonstration portant ce nom existe déjà. Utilisez-la ou choisissez un autre DEMO_GAME_NAME. Aucun contenu existant n’a été modifié.',
  );
const createdGame = ok(await gm.rpc('create_game', { p_name: gameName }));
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
];
const realNames = ['Alex', 'Léa', 'Hugo', 'Emma', 'Noé', 'Chloé', 'Louis', 'Jade', 'Sam'];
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
];
const lorem =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';
const credentials = [];
const group = ok(
  await gm.from('conversations').select('id').eq('game_id', game.id).eq('kind', 'group').single(),
);
ok(
  await gm.rpc('send_message', { p_id: randomUUID(), p_conversation_id: group.id, p_body: lorem }),
);
for (let index = 0; index < names.length; index++) {
  const character = {
    id: randomUUID(),
    gameId: game.id,
    name: names[index],
    firstName: names[index].split(' ')[0],
    sex: index % 2 ? 'F' : 'M',
    age: 23 + index,
    portrait: `placeholder:${String(index + 1).padStart(2, '0')}`,
    accent: accents[index],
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
  const created = ok(
    await gm.functions.invoke('manage-participant', {
      body: {
        action: 'create',
        gameId: game.id,
        firstName: realNames[index],
        characterId: character.id,
      },
    }),
  );
  if (!created.code || !created.participant)
    throw new Error('La fonction manage-participant n’a pas renvoyé le participant.');
  credentials.push({
    participantId: created.participant.id,
    firstName: realNames[index],
    character: names[index],
    code: created.code,
  });
  const privateChat = ok(
    await gm
      .from('conversations')
      .select('id')
      .eq('participant_id', created.participant.id)
      .single(),
  );
  ok(
    await gm.rpc('send_message', {
      p_id: randomUUID(),
      p_conversation_id: privateChat.id,
      p_body: lorem,
    }),
  );
}
await mkdir('.local', { recursive: true });
await writeFile(
  '.local/seed-access.json',
  JSON.stringify({ gameId: game.id, gameName, participants: credentials }, null, 2),
  { mode: 0o600 },
);
console.log(
  'Partie de démonstration créée : neuf personnages, neuf participants et dix conversations.',
);
console.log(
  'Codes personnels : .local/seed-access.json (fichier local ignoré par Git, à garder confidentiel).',
);
await gm.auth.signOut();
