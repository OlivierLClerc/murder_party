// Runs the real migration and PostgreSQL RLS in PGlite. Auth and Storage service
// tables/functions are minimal fixtures; this does NOT simulate GoTrue/Realtime.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const db = new PGlite();
let assertions = 0;
const check = (condition, message) => {
  assert.ok(condition, message);
  assertions++;
};
const gm = randomUUID(),
  gm2 = randomUUID(),
  a = randomUUID(),
  b = randomUUID();
const sessions = new Map([
  [a, randomUUID()],
  [b, randomUUID()],
]);
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $f$;
  create function auth.uid() returns uuid language sql stable as $f$ select (auth.jwt()->>'sub')::uuid $f$;
  grant usage on schema auth to authenticated,anon,service_role;
  grant execute on all functions in schema auth to authenticated,anon,service_role;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $f$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $f$;
  grant usage on schema public,storage to authenticated,anon,service_role;
  grant select,insert,delete on storage.objects to authenticated;
  grant execute on function storage.foldername(text) to authenticated;
`);
let sql = await readFile(
  new URL('../supabase/migrations/202612060001_initial.sql', import.meta.url),
  'utf8',
);
sql = sql
  .replace(/^create extension.*$/m, '-- pgcrypto is not needed: core gen_random_uuid is available.')
  .replace(
    /^alter publication.*$/m,
    '-- Logical replication requires real Supabase; exercised by test-backend.mjs.',
  );
await db.exec(sql);
check(true, 'Migration executes in PostgreSQL');
await db.query('insert into auth.users(id) values($1),($2),($3),($4)', [gm, gm2, a, b]);
await db.query('insert into game_masters(user_id,first_name) values($1,$2),($3,$4)', [
  gm,
  'Camille',
  gm2,
  'Morgan',
]);
async function as(user, generation, callback, role = 'authenticated') {
  await db.exec('begin');
  await db.query("select set_config('request.jwt.claims',$1,true)", [
    JSON.stringify({
      sub: user,
      session_id: sessions.get(user),
      app_metadata: { access_generation: generation },
    }),
  ]);
  await db.exec(`set local role ${role}`);
  try {
    const result = await callback();
    await db.exec('commit');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}
async function fails(user, generation, callback, label, role = 'authenticated') {
  await assert.rejects(() => as(user, generation, callback, role), undefined, label);
  assertions++;
}
const one = async (query, args = []) => (await db.query(query, args)).rows[0];
const game = (
  await as(gm, null, () => one('select * from public.create_game($1)', ['Partie test']))
).id;
const game2 = (
  await as(gm2, null, () => one('select * from public.create_game($1)', ['Autre partie']))
).id;
function character(gameId, name) {
  return {
    id: randomUUID(),
    gameId,
    name,
    firstName: name,
    sex: 'X',
    age: 25,
    portrait: 'placeholder:01',
    accent: '#ddeebb',
    context: 'Lorem ipsum.',
    dayOf: 'Lorem ipsum.',
    relations: [{ id: randomUUID(), name: 'Lorem', description: 'Ipsum' }],
    secrets: [{ id: randomUUID(), description: 'Secret' }],
    objectives: [{ id: randomUUID(), description: 'Lorem', points: 2 }],
  };
}
const ca = character(game, 'A'),
  cb = character(game, 'B'),
  cc = character(game2, 'C');
for (const [user, c] of [
  [gm, ca],
  [gm, cb],
  [gm2, cc],
])
  await as(user, null, () => db.query('select public.save_character($1)', [c]));
const pa = await one(
  'insert into participants(game_id,user_id,first_name,character_id) values($1,$2,$3,$4) returning *',
  [game, a, 'Alice', ca.id],
);
const pb = await one(
  'insert into participants(game_id,user_id,first_name,character_id) values($1,$2,$3,$4) returning *',
  [game, b, 'Bob', cb.id],
);
const ga = pa.access_generation,
  gb = pb.access_generation;
await db.query('select register_participant_session($1,$2,$3)', [pa.id, ga, sessions.get(a)]);
await db.query('select register_participant_session($1,$2,$3)', [pb.id, gb, sessions.get(b)]);
const group = (await one("select id from conversations where game_id=$1 and kind='group'", [game]))
  .id;
const privateA = (await one('select id from conversations where participant_id=$1', [pa.id])).id;
const privateB = (await one('select id from conversations where participant_id=$1', [pb.id])).id;
await as(a, ga, async () => {
  check(
    (await db.query('select * from characters')).rows.length === 1,
    'Player sees only assigned character',
  );
  check(
    (await db.query('select * from character_secrets')).rows.length === 1,
    'Player sees only own secrets',
  );
  check(
    (await db.query('select * from character_relations')).rows.length === 1,
    'Player sees only own relations',
  );
  check(
    (await db.query('select * from character_objectives')).rows.length === 1,
    'Player sees only own objectives',
  );
  check((await db.query('select * from games')).rows.length === 1, 'Player sees only own game');
  check(
    (await db.query('select * from participants')).rows.length === 1,
    'Player sees only own participant record',
  );
  check(
    (await db.query('select * from game_masters')).rows.length === 0,
    'Player cannot read GM identity table',
  );
  check(
    (await db.query('select * from conversations')).rows.length === 2,
    'Player sees group and own private only',
  );
  check(
    (await db.query('select * from conversation_members')).rows.length === 2,
    'Player sees only own memberships',
  );
  check(
    (await db.query('select * from conversation_summaries($1)', [game2])).rows.length === 0,
    'Summaries cannot cross games',
  );
});
await as(gm, null, async () => {
  check(
    (await db.query('select * from characters')).rows.length === 2,
    'GM only sees own game characters',
  );
  check(
    (await db.query('select * from participants')).rows.length === 2,
    'GM sees game participants',
  );
  check(
    (await db.query('select * from conversations')).rows.length === 3,
    'GM sees all game conversations',
  );
  check(
    (await db.query('select * from conversation_members')).rows.length === 7,
    'GM sees own game memberships',
  );
});
await fails(
  null,
  null,
  () => db.query('select * from characters'),
  'Anonymous cannot select character table',
  'anon',
);
await fails(
  a,
  ga,
  () => db.query('update participants set character_id=$1 where id=$2', [cb.id, pa.id]),
  'Player cannot reassign character',
);
await fails(
  a,
  ga,
  () => db.query('insert into game_masters(user_id,first_name) values($1,$2)', [a, 'Admin']),
  'Player cannot elevate role',
);
await fails(
  a,
  ga,
  () => db.query('select create_game($1)', ['Forbidden']),
  'Player cannot create games',
);
await fails(
  a,
  ga,
  () => db.query('select save_character($1)', [ca]),
  'Player cannot edit characters',
);
await fails(
  gm,
  null,
  () => db.query('select save_character($1)', [cc]),
  'GM cannot edit another owner game',
);
await fails(
  a,
  ga,
  () => db.query('select set_access_code($1,$2)', [pa.id, 'a'.repeat(64)]),
  'Access code helpers service-only',
);
await fails(
  a,
  ga,
  () => db.query('select register_participant_session($1,$2,$3)', [pa.id, ga, randomUUID()]),
  'Session registration service-only',
);
await fails(a, ga, () => db.query('select * from app_private.access_codes'), 'Hash table denied');
await assert.rejects(() =>
  db.query('update participants set character_id=$1 where id=$2', [cc.id, pa.id]),
);
assertions++;

const msg = randomUUID();
await as(a, ga, () => db.query('select send_message($1,$2,$3)', [msg, group, 'Bonjour']));
await as(a, ga, () => db.query('select send_message($1,$2,$3)', [msg, group, 'Bonjour']));
check(
  Number((await one('select count(*) as count from messages')).count) === 1,
  'Message retry idempotent',
);
check(
  (await one('select sender_name from messages where id=$1', [msg])).sender_name === 'Alice',
  'Sender name derived from real identity',
);
await fails(
  b,
  gb,
  () => db.query('select send_message($1,$2,$3)', [msg, group, 'Forged']),
  'Cannot reuse another sender ID',
);
await fails(
  a,
  ga,
  () =>
    db.query(
      'insert into messages(id,conversation_id,sender_id,sender_name,body) values($1,$2,$3,$4,$5)',
      [randomUUID(), group, b, 'Bob', 'Forged'],
    ),
  'Direct sender spoof denied',
);
await fails(
  a,
  ga,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), privateB, 'Forbidden']),
  'Cannot message another private conversation',
);
await fails(
  a,
  ga,
  () => db.query('select mark_read($1,now())', [privateB]),
  'Cannot mark another private conversation read',
);
await as(b, gb, async () => {
  const before = await one('select * from conversation_summaries($1) where id=$2', [game, group]);
  check(Number(before.unread) === 1, 'Unread counts incoming only');
  const { created_at } = await one('select created_at from messages where id=$1', [msg]);
  await db.query('select mark_read($1,$2)', [group, created_at]);
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, group])).unread,
    ) === 0,
    'Read receipt updates unread',
  );
  await db.query("select mark_read($1,now()-interval '1 day')", [group]);
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, group])).unread,
    ) === 0,
    'Read watermark never moves backwards',
  );
});
const secretMessage = randomUUID();
await as(gm, null, () =>
  db.query('select send_message($1,$2,$3)', [secretMessage, privateB, 'Secret Bob']),
);
await as(a, ga, async () =>
  check(
    (await db.query('select * from messages where id=$1', [secretMessage])).rows.length === 0,
    'Other private message hidden',
  ),
);

const image = randomUUID(),
  path = `${privateA}/${a}/${image}.jpg`;
await as(a, ga, () =>
  db.query('insert into storage.objects(bucket_id,name) values($1,$2)', ['attachments', path]),
);
await as(a, ga, () =>
  db.query('select send_message($1,$2,$3,$4)', [
    image,
    privateA,
    '',
    { id: randomUUID(), path, name: 'image.jpg', mime_type: 'image/jpeg', size: 1024 },
  ]),
);
await as(gm, null, async () =>
  check(
    (await db.query('select * from storage.objects where name=$1', [path])).rows.length === 1,
    'GM can read private attached image',
  ),
);
await as(b, gb, async () =>
  check(
    (await db.query('select * from storage.objects where name=$1', [path])).rows.length === 0,
    'Other player cannot read private attached image',
  ),
);
await as(a, ga, async () => {
  await db.query('delete from storage.objects where name=$1', [path]);
  check(
    (await db.query('select * from storage.objects where name=$1', [path])).rows.length === 1,
    'Committed attachment cannot be deleted by uploader',
  );
});
await fails(
  b,
  gb,
  () =>
    db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
      'attachments',
      `${privateA}/${b}/${randomUUID()}.jpg`,
    ]),
  'Cannot upload to another private conversation',
);
await fails(
  b,
  gb,
  () =>
    db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
      'attachments',
      `${group}/${a}/${randomUUID()}.jpg`,
    ]),
  'Cannot upload as another sender',
);
await fails(
  a,
  ga,
  () =>
    db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
      'portraits',
      `${game}/${ca.id}/test.jpg`,
    ]),
  'Player cannot upload portrait',
);
const portraitPath = `${game}/${ca.id}/test.jpg`;
await as(gm, null, () =>
  db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
    'portraits',
    portraitPath,
  ]),
);
ca.portrait = portraitPath;
await as(gm, null, () => db.query('select save_character($1)', [ca]));
await as(a, ga, async () =>
  check(
    (await db.query('select * from storage.objects where name=$1', [portraitPath])).rows.length ===
      1,
    'Own private portrait readable',
  ),
);
await as(b, gb, async () =>
  check(
    (await db.query('select * from storage.objects where name=$1', [portraitPath])).rows.length ===
      0,
    'Other private portrait hidden',
  ),
);

// Whole character replacement rolls back if any child entry violates constraints.
const invalid = {
  ...ca,
  name: 'MUST ROLLBACK',
  objectives: [{ id: randomUUID(), description: 'Invalid', points: -1 }],
};
await fails(
  gm,
  null,
  () => db.query('select save_character($1)', [invalid]),
  'Invalid child rolls back character save',
);
check(
  (await one('select name from characters where id=$1', [ca.id])).name === 'A',
  'Atomic save preserved original character',
);
await db.query('select revoke_access_code($1)', [pa.id]);
await as(a, ga, async () =>
  check((await db.query('select * from characters')).rows.length === 0, 'Revoked JWT cannot read'),
);
await fails(
  a,
  ga,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), group, 'Revoked']),
  'Revoked JWT cannot send',
);
await db.query('select set_access_code($1,$2)', [pa.id, 'b'.repeat(64)]);
await as(a, ga, async () =>
  check(
    (await db.query('select * from characters')).rows.length === 0,
    'Regeneration does not re-enable old JWT',
  ),
);
const generation = (await one('select access_generation from participants where id=$1', [pa.id]))
  .access_generation;
await as(a, generation, async () =>
  check(
    (await db.query('select * from characters')).rows.length === 0,
    'Refreshed old session with latest user metadata stays denied',
  ),
);
await assert.rejects(() =>
  db.query('select register_participant_session($1,$2,$3)', [pa.id, ga, randomUUID()]),
);
assertions++;
sessions.set(a, randomUUID());
await db.query('select register_participant_session($1,$2,$3)', [
  pa.id,
  generation,
  sessions.get(a),
]);
await as(a, generation, async () =>
  check(
    (await db.query('select * from characters')).rows.length === 1,
    'New generation JWT can read',
  ),
);
for (let i = 0; i < 20; i++)
  check(
    (await one('select consume_login_attempt($1) as allowed', ['test-ip'])).allowed,
    'First 20 login attempts allowed',
  );
check(
  !(await one('select consume_login_attempt($1) as allowed', ['test-ip'])).allowed,
  'Attempt 21 rate limited atomically',
);
await as(gm, null, () => db.query('delete from characters where id=$1', [ca.id]));
check(
  (await one('select character_id from participants where id=$1', [pa.id])).character_id === null,
  'Character removal unassigns participant',
);
await db.query('delete from participants where id=$1', [pb.id]);
check(
  !(await one('select id from conversations where id=$1', [privateB])),
  'Participant deletion removes private conversation',
);
check(
  Number(
    (await one('select count(*) as count from conversation_members where user_id=$1', [b])).count,
  ) === 0,
  'Participant deletion removes all game memberships',
);
await as(b, gb, async () =>
  check(
    (await db.query('select * from messages')).rows.length === 0,
    'Removed identity cannot read historical messages',
  ),
);
console.log(
  `PASS : ${assertions} assertions PostgreSQL/RLS, isolation, atomicité, images privées et révocation. Auth HTTP et Realtime nécessitent test:backend.`,
);
await db.close();
