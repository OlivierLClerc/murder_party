// Runs the real migration and PostgreSQL RLS in PGlite. Auth and Storage service
// tables/functions are minimal fixtures; this does NOT simulate GoTrue/Realtime.
import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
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
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner_id text,owner uuid,metadata jsonb,unique(bucket_id,name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $f$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $f$;
  grant usage on schema public,storage to authenticated,anon,service_role;
  grant select,insert,delete on storage.objects to authenticated;
  grant execute on function storage.foldername(text) to authenticated;
`);
const migrationDirectory = new URL('../supabase/migrations/', import.meta.url);
const migrations = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith('.sql'))
  .sort();
for (const name of migrations) {
  const sql = (await readFile(new URL(name, migrationDirectory), 'utf8'))
    .replace(
      /^create extension.*$/gm,
      '-- pgcrypto is not needed: core gen_random_uuid is available.',
    )
    .replace(
      /^alter publication.*$/gm,
      '-- Logical replication requires real Supabase; exercised by test-backend.mjs.',
    );
  await db.exec(sql);
  check(true, `${name} executes in PostgreSQL`);
}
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
ca.age = 37;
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

// New clients write narrative roles without the retired character identity inputs.
// Old clients omit roleDescription and must not erase a role they do not know about.
check(
  (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
    '',
  'Legacy character payload receives an empty role by default',
);
const roleDescription = 'Lorem ipsum.\n\nDeuxième ligne : <texte> & caractères 🌟.';
const roleOnly = { ...ca, roleDescription };
delete roleOnly.firstName;
delete roleOnly.sex;
delete roleOnly.age;
await as(gm, null, () => db.query('select save_character($1)', [roleOnly]));
assert.deepEqual(
  await one('select role_description,first_name,sex,age from characters where id=$1', [ca.id]),
  { role_description: roleDescription, first_name: ca.firstName, sex: ca.sex, age: 37 },
);
assertions++;
await as(a, ga, async () => {
  check(
    (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
      roleDescription,
    'Assigned player reads the complete multiline role as plain text',
  );
  check(
    (await one('select first_name from participants where id=$1', [pa.id])).first_name === 'Alice',
    'Editing character role never changes the real participant first name',
  );
});
await as(b, gb, async () =>
  check(
    (await db.query('select role_description from characters where id=$1', [ca.id])).rows.length ===
      0,
    'Another participant cannot read the private role',
  ),
);
await as(gm2, null, async () =>
  check(
    (await db.query('select role_description from characters where id=$1', [ca.id])).rows.length ===
      0,
    'Another game owner cannot read the private role',
  ),
);
for (const [user, generation, label] of [
  [a, ga, 'Assigned player cannot edit role'],
  [gm2, null, 'Another game owner cannot edit role'],
]) {
  await fails(user, generation, () => db.query('select save_character($1)', [roleOnly]), label);
}
await fails(
  null,
  null,
  () => db.query('select save_character($1)', [roleOnly]),
  'Anonymous cannot edit role',
  'anon',
);
await as(gm, null, () => db.query('select save_character($1)', [ca]));
check(
  (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
    roleDescription,
  'Saving an old client payload preserves the current role',
);
await as(gm, null, () =>
  db.query('select save_character($1)', [{ ...roleOnly, roleDescription: '' }]),
);
check(
  (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
    '',
  'An explicit empty role clears the text',
);
await as(gm, null, () =>
  db.query('select save_character($1)', [{ ...roleOnly, roleDescription: '🌟'.repeat(2000) }]),
);
check(
  (await one('select char_length(role_description) as length from characters where id=$1', [ca.id]))
    .length === 2000,
  'Role length uses Unicode characters, with the 2000-character boundary accepted',
);
await as(gm, null, () => db.query('select save_character($1)', [roleOnly]));
for (const invalidRole of [null, 42, false, {}, [], 'x'.repeat(2001), '🌟'.repeat(2001)]) {
  await assert.rejects(
    () =>
      as(gm, null, () =>
        db.query('select save_character($1)', [{ ...roleOnly, roleDescription: invalidRole }]),
      ),
    { code: '22023' },
    'Role validation rejects null, nonstring and oversized values',
  );
  assertions++;
}
await assert.rejects(
  () =>
    db.query('update characters set role_description=$1 where id=$2', ['x'.repeat(2001), ca.id]),
  { code: '23514' },
  'The role length constraint also protects privileged direct writes',
);
assertions++;
check(
  (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
    roleDescription,
  'Rejected role writes leave the stored value intact',
);
const roleNewCharacter = {
  id: randomUUID(),
  gameId: game,
  name: 'ROLE ONLY',
  roleDescription,
  isPress: true,
};
await as(gm, null, () => db.query('select save_character($1)', [roleNewCharacter]));
assert.deepEqual(
  await one('select first_name,sex,age,role_description,is_press from characters where id=$1', [
    roleNewCharacter.id,
  ]),
  { first_name: '', sex: '', age: 25, role_description: roleDescription, is_press: true },
);
assertions++;
await as(gm, null, () =>
  db.query('select save_character($1)', [
    { id: roleNewCharacter.id, gameId: game, name: 'ROLE RENAMED' },
  ]),
);
check(
  (
    await one('select is_press and role_description=$2 as preserved from characters where id=$1', [
      roleNewCharacter.id,
      roleDescription,
    ])
  ).preserved,
  'Omitted press and role fields retain their existing values together',
);
await as(gm, null, () => db.query('delete from characters where id=$1', [roleNewCharacter.id]));
check(
  (await db.query('select id from characters where id=$1', [roleNewCharacter.id])).rows.length ===
    0,
  'A new role-only character can be deleted without leaving a row',
);

// Shared rules are validated by a table constraint as well as the GM-only RPC.
const defaultRules = [
  { id: 'pitch', title: 'Pitch', content: '' },
  { id: 'corruption', title: 'Corruption', content: '' },
  { id: 'objectifs', title: 'Objectifs', content: '' },
];
check(
  JSON.stringify((await one('select rules from games where id=$1', [game])).rules) ===
    JSON.stringify(defaultRules),
  'New games receive exactly three empty rule headings',
);
await as(gm, null, () =>
  db.query('update games set name=$1 where id=$2', ['Partie renommée', game]),
);
const metadataBeforeRules = await one('select id,owner_id,name,created_at from games where id=$1', [
  game,
]);
const sharedRules = [
  { id: 'objectifs', title: 'Objectifs modifiés', content: 'Lorem ipsum.\n\n**Lorem ipsum.**' },
  { id: 'pitch', title: 'Pitch', content: 'Lorem ipsum.' },
  { id: randomUUID(), title: 'Nouvelle rubrique', content: '' },
];
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2)', [game, JSON.stringify(sharedRules)]),
);
assert.deepEqual(
  await one('select id,owner_id,name,created_at from games where id=$1', [game]),
  metadataBeforeRules,
);
assertions++;
await as(a, ga, async () => {
  assert.deepEqual((await one('select rules from games where id=$1', [game])).rules, sharedRules);
  assertions++;
  check(
    (await db.query('select rules from games where id=$1', [game2])).rows.length === 0,
    'Rules of another game remain hidden',
  );
});
await fails(
  a,
  ga,
  () => db.query('select save_game_rules($1,$2)', [game, '[]']),
  'Player cannot edit shared rules',
);
await fails(
  a,
  ga,
  () => db.query('update games set rules=$1 where id=$2', ['[]', game]),
  'Player cannot bypass rules RPC with direct update',
);
await fails(
  gm2,
  null,
  () => db.query('select save_game_rules($1,$2)', [game, '[]']),
  'Another GM cannot edit these rules',
);
await as(gm2, null, async () =>
  check(
    (await db.query('select rules from games where id=$1', [game])).rows.length === 0,
    'Another GM cannot read these rules',
  ),
);
await fails(
  null,
  null,
  () => db.query('select rules from games'),
  'Anonymous users cannot read rules',
  'anon',
);
await fails(
  null,
  null,
  () => db.query('select save_game_rules($1,$2)', [game, '[]']),
  'Anonymous users cannot invoke rules mutation',
  'anon',
);
await as(gm, null, () => db.query('select save_game_rules($1,$2)', [game, '[]']));
check(
  (await one('select rules from games where id=$1', [game])).rules.length === 0,
  'GM can remove all rule sections',
);
const validRule = { id: 'valid-rule_01', title: 'v', content: '' };
const validBoundaries = [
  validRule,
  { id: 'x'.repeat(100), title: '😀'.repeat(120), content: '😀'.repeat(50000) },
];
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2)', [game, JSON.stringify(validBoundaries)]),
);
check(
  (await one('select rules from games where id=$1', [game])).rules[1].content ===
    validBoundaries[1].content,
  'Rule text limits count Unicode code points and accept the boundary',
);
const maxSections = Array.from({ length: 50 }, (_, index) => ({
  id: `rule-${index}`,
  title: 'Rubrique',
  content: '',
}));
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2)', [game, JSON.stringify(maxSections)]),
);
check(
  (await one('select rules from games where id=$1', [game])).rules.length === 50,
  'Fifty rule sections are accepted',
);
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2)', [game, JSON.stringify(sharedRules)]),
);
const invalidRules = [
  ['non-array', {}],
  ['JSON null', null],
  ['non-object section', [null]],
  ['missing fields', [{ id: 'missing' }]],
  ['numeric ID', [{ ...validRule, id: 12 }]],
  ['empty ID', [{ ...validRule, id: '' }]],
  ['unsafe ID', [{ ...validRule, id: 'a/b' }]],
  ['non-ASCII ID', [{ ...validRule, id: 'règle' }]],
  ['overlong ID', [{ ...validRule, id: 'x'.repeat(101) }]],
  ['duplicate ID', [validRule, { ...validRule }]],
  ['non-string title', [{ ...validRule, title: null }]],
  ['blank title', [{ ...validRule, title: ' \t\n\u000b\u00a0\ufeff' }]],
  ['overlong title', [{ ...validRule, title: 'x'.repeat(121) }]],
  ['non-string content', [{ ...validRule, content: 3 }]],
  ['overlong content', [{ ...validRule, content: 'x'.repeat(50001) }]],
  ['unknown object field', [{ ...validRule, secret: 'Not a rules field' }]],
  ['too many sections', [...maxSections, { ...validRule }]],
  [
    'over total size',
    Array.from({ length: 21 }, (_, index) => ({
      id: `large-${index}`,
      title: 'Rubrique',
      content: 'x'.repeat(50000),
    })),
  ],
];
for (const [label, invalid] of invalidRules) {
  await fails(
    gm,
    null,
    () => db.query('select save_game_rules($1,$2)', [game, JSON.stringify(invalid)]),
    `Rules RPC rejects ${label}`,
  );
}
await fails(
  gm,
  null,
  () => db.query('select save_game_rules($1,null)', [game]),
  'Rules RPC rejects SQL null',
);
for (const invalid of [[validRule, { ...validRule }], [{ ...validRule, content: 0 }], null]) {
  await assert.rejects(() =>
    db.query('update games set rules=$1 where id=$2', [JSON.stringify(invalid), game]),
  );
  assertions++;
}
await assert.rejects(() =>
  db.query('insert into games(owner_id,name,rules) values($1,$2,$3)', [gm, 'Invalid rules', '{}']),
);
assertions++;
assert.deepEqual((await one('select rules from games where id=$1', [game])).rules, sharedRules);
assertions++;
assert.deepEqual(
  await one('select id,owner_id,name,created_at from games where id=$1', [game]),
  metadataBeforeRules,
);
assertions++;

const rulesEditBase = structuredClone(sharedRules);
const newerRules = [{ id: 'newer', title: 'Version récente', content: 'Lorem ipsum.' }];
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2,$3)', [
    game,
    JSON.stringify(newerRules),
    JSON.stringify(rulesEditBase),
  ]),
);
assert.deepEqual((await one('select rules from games where id=$1', [game])).rules, newerRules);
assertions++;
await assert.rejects(
  () =>
    as(gm, null, () =>
      db.query('select save_game_rules($1,$2,$3)', [game, '[]', JSON.stringify(rulesEditBase)]),
    ),
  (error) => error.code === '40001',
  'A stale GM editor receives a conflict instead of overwriting newer rules',
);
assertions++;
assert.deepEqual((await one('select rules from games where id=$1', [game])).rules, newerRules);
assertions++;
await fails(
  gm,
  null,
  () => db.query('select save_game_rules($1,$2,$3)', [game, '[]', '{}']),
  'Malformed expected rules are rejected',
);
await as(gm, null, () =>
  db.query('select save_game_rules($1,$2,$3)', [
    game,
    JSON.stringify(sharedRules),
    JSON.stringify(newerRules),
  ]),
);
assert.deepEqual(
  await one('select id,owner_id,name,created_at from games where id=$1', [game]),
  metadataBeforeRules,
);
assertions++;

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
    (await db.query('select * from conversations')).rows.length === 3,
    'Player sees group, press and own private only',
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
const anonymousMessage = randomUUID();
for (let retry = 0; retry < 2; retry++)
  await as(a, ga, () =>
    db.query('select send_message($1,$2,$3,null,true)', [
      anonymousMessage,
      group,
      'Message sans signature',
    ]),
  );
check(
  Number(
    (await one('select count(*) as count from messages where id=$1', [anonymousMessage])).count,
  ) === 1,
  'Anonymous retry remains idempotent',
);
await as(b, gb, async () => {
  const row = await one('select * from messages where id=$1', [anonymousMessage]);
  check(
    row.sender_id === null && row.sender_name === 'Anonyme' && row.is_anonymous,
    'Raw anonymous message hides identity',
  );
  check(
    !JSON.stringify(row).includes(a) && !JSON.stringify(row).includes('Alice'),
    'No public field contains the anonymous author',
  );
  check(
    (
      await db.query('select id from own_message_ids(array[$1,$2]::uuid[])', [
        msg,
        anonymousMessage,
      ])
    ).rows.length === 0,
    'Own-message lookup cannot reveal another author',
  );
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, group])).unread,
    ) === 1,
    'Incoming anonymous message counts as unread',
  );
  await db.query('select mark_read($1,$2)', [group, row.created_at]);
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, group])).unread,
    ) === 0,
    'Anonymous message can be marked read',
  );
});
await as(a, ga, async () => {
  const owned = (
    await db.query('select id from own_message_ids(array[$1,$2,$3]::uuid[])', [
      msg,
      anonymousMessage,
      randomUUID(),
    ])
  ).rows;
  check(
    owned.length === 2 && owned.some((row) => row.id === anonymousMessage),
    'Author can recognize their own anonymous message',
  );
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, group])).unread,
    ) === 0,
    'Own anonymous message is excluded from unread',
  );
});
await fails(
  b,
  gb,
  () => db.query('select * from app_private.message_authors'),
  'Private author mapping cannot be selected',
);
await fails(
  b,
  gb,
  () => db.query('select send_message($1,$2,$3,null,true)', [anonymousMessage, group, 'Forged']),
  'Another participant cannot retry an anonymous message ID',
);
await fails(
  a,
  ga,
  () => db.query('select send_message($1,$2,$3,null,true)', [randomUUID(), privateA, 'Forbidden']),
  'Anonymous option cannot be used in a private GM conversation',
);
await as(gm2, null, async () =>
  check(
    (await db.query('select id from own_message_ids(array[$1]::uuid[])', [anonymousMessage])).rows
      .length === 0,
    'Own-message lookup does not cross game boundaries',
  ),
);

const anonymousImage = randomUUID();
const anonymousPath = (
  await as(a, ga, () =>
    one('select prepare_anonymous_upload($1,$2) as path', [anonymousImage, group]),
  )
).path;
check(
  anonymousPath === `${group}/anonymous/${anonymousImage}.jpg`,
  'Anonymous image reservation uses an opaque path',
);
await fails(
  b,
  gb,
  () => db.query('select prepare_anonymous_upload($1,$2)', [anonymousImage, group]),
  'Another participant cannot reuse an anonymous upload reservation',
);
await fails(
  a,
  ga,
  () =>
    db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
      'attachments',
      anonymousPath,
    ]),
  'Anonymous image cannot be uploaded through the ordinary user-owned path',
);
await fails(
  a,
  ga,
  () => db.query('select * from app_private.anonymous_uploads'),
  'Anonymous upload author reservation stays private',
);
const anonymousAttachment = {
  id: randomUUID(),
  path: anonymousPath,
  name: 'author-private-name.jpg',
  mime_type: 'image/jpeg',
  size: 1024,
};
await db.query('insert into storage.objects(bucket_id,name,owner_id,owner) values($1,$2,$3,$4)', [
  'attachments',
  anonymousPath,
  a,
  a,
]);
await fails(
  a,
  ga,
  () =>
    db.query('select send_message($1,$2,$3,$4,true)', [
      anonymousImage,
      group,
      '',
      anonymousAttachment,
    ]),
  'Anonymous attachment rejects identity-bearing Storage ownership metadata',
);
await db.query('update storage.objects set owner_id=null,owner=null where name=$1', [
  anonymousPath,
]);
await as(a, ga, () =>
  db.query('select send_message($1,$2,$3,$4,true)', [
    anonymousImage,
    group,
    '',
    anonymousAttachment,
  ]),
);
await as(b, gb, async () => {
  const attachment = await one('select * from message_attachments where message_id=$1', [
    anonymousImage,
  ]);
  check(
    attachment.name === 'image.jpg' && attachment.path === anonymousPath,
    'Anonymous attachment exposes only a generic filename and opaque path',
  );
  const stored = await one('select * from storage.objects where name=$1', [anonymousPath]);
  check(
    stored.owner_id === null && stored.owner === null,
    'Readable Storage metadata does not identify anonymous uploader',
  );
});
// The press inbox is shared, but each ordinary participant sees only their submissions.
const c = randomUUID();
sessions.set(c, randomUUID());
await db.query('insert into auth.users(id) values($1)', [c]);
const cp = character(game, 'C PRESS PEER');
await as(gm, null, () => db.query('select save_character($1)', [cp]));
const pc = await one(
  'insert into participants(game_id,user_id,first_name,character_id) values($1,$2,$3,$4) returning *',
  [game, c, 'Charlie', cp.id],
);
const gc = pc.access_generation;
await db.query('select register_participant_session($1,$2,$3)', [pc.id, gc, sessions.get(c)]);
cb.isPress = true;
await as(gm, null, () => db.query('select save_character($1)', [cb]));
await as(b, gb, async () => {
  assert.deepEqual((await one('select rules from games where id=$1', [game])).rules, sharedRules);
  assertions++;
});
await fails(
  b,
  gb,
  () => db.query('select save_game_rules($1,$2)', [game, '[]']),
  'Press participant can read but cannot edit shared rules',
);
const press = (await one("select id from conversations where game_id=$1 and kind='press'", [game]))
  .id;
const otherPress = (
  await one("select id from conversations where game_id=$1 and kind='press'", [game2])
).id;
check(
  Number(
    (
      await one("select count(*) as count from conversations where game_id=$1 and kind='press'", [
        game,
      ])
    ).count,
  ) === 1,
  'Exactly one press inbox is created per game',
);
const pressA = randomUUID(),
  pressC = randomUUID();
await as(a, ga, () =>
  db.query('select send_message($1,$2,$3,null,false)', [pressA, press, 'Soumission A']),
);
await as(c, gc, () => db.query('select send_message($1,$2,$3)', [pressC, press, 'Soumission C']));
for (const [user, generation, expectedId] of [
  [a, ga, pressA],
  [c, gc, pressC],
]) {
  await as(user, generation, async () => {
    const rows = (await db.query('select * from messages where conversation_id=$1', [press])).rows;
    check(
      rows.length === 1 && rows[0].id === expectedId,
      'Ordinary participant can read only their own press submission',
    );
    check(
      rows[0].is_anonymous && rows[0].sender_id === null && rows[0].sender_name === 'Anonyme',
      'Press forces anonymity even with false or missing flag',
    );
    const summary = await one('select * from conversation_summaries($1) where id=$2', [
      game,
      press,
    ]);
    check(
      summary.last_message === rows[0].body && Number(summary.unread) === 0,
      'Press latest preview and unread count do not disclose another submission',
    );
  });
}
await as(b, gb, async () => {
  const rows = (await db.query('select * from messages where conversation_id=$1', [press])).rows;
  check(
    rows.length === 2 &&
      rows.every((row) => row.sender_id === null && row.sender_name === 'Anonyme'),
    'Assigned press character reads all submissions without sender identity',
  );
  const summary = await one('select * from conversation_summaries($1) where id=$2', [game, press]);
  check(
    summary.last_message === 'Soumission C' && Number(summary.unread) === 2,
    'Press recipient sees latest incoming submission and correct unread count',
  );
  await db.query('select mark_read($1,$2)', [press, summary.last_message_at]);
  check(
    Number(
      (await one('select * from conversation_summaries($1) where id=$2', [game, press])).unread,
    ) === 0,
    'Press recipient can mark incoming submissions read',
  );
  check(
    (await db.query('select id from own_message_ids(array[$1,$2]::uuid[])', [pressA, pressC])).rows
      .length === 0,
    'Press role does not expose ownership mappings',
  );
});
await fails(
  b,
  gb,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), press, 'Forbidden reply']),
  'Press recipient has a read-only inbox and cannot reply',
);
await fails(
  b,
  gb,
  () => db.query('select prepare_anonymous_upload($1,$2)', [randomUUID(), press]),
  'Press recipient cannot prepare an image reply',
);
for (const [user, generation] of [
  [a, ga],
  [b, gb],
])
  await fails(
    user,
    generation,
    () =>
      db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
        'attachments',
        `${press}/${user}/${randomUUID()}.jpg`,
      ]),
    'Press images cannot use a direct user-owned Storage path',
  );
await as(gm, null, async () => {
  check(
    (await db.query('select * from conversations where id=$1', [press])).rows.length === 0,
    'GM cannot read press conversation metadata',
  );
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 0,
    'GM cannot read press submissions',
  );
  check(
    (await db.query('select * from conversation_summaries($1) where id=$2', [game, press])).rows
      .length === 0,
    'GM summaries omit press inbox',
  );
});
await fails(
  gm,
  null,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), press, 'Forbidden']),
  'GM cannot submit to press',
);
await fails(
  gm,
  null,
  () => db.query('select prepare_anonymous_upload($1,$2)', [randomUUID(), press]),
  'GM cannot prepare press image upload',
);
await fails(
  gm,
  null,
  () => db.query('select mark_read($1,now())', [press]),
  'GM cannot mark press submissions read',
);
await fails(
  a,
  ga,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), otherPress, 'Forbidden']),
  'Player cannot submit to another game press',
);
await fails(
  c,
  gc,
  () => db.query('select send_message($1,$2,$3)', [pressA, press, 'Forged']),
  'Ordinary participant cannot retry another anonymous press submission',
);
const pressImage = randomUUID();
const pressPath = (
  await as(a, ga, () => one('select prepare_anonymous_upload($1,$2) as path', [pressImage, press]))
).path;
await db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [
  'attachments',
  pressPath,
]);
await as(a, ga, () =>
  db.query('select send_message($1,$2,$3,$4,false)', [
    pressImage,
    press,
    '',
    {
      id: randomUUID(),
      path: pressPath,
      name: 'private-name.jpg',
      mime_type: 'image/jpeg',
      size: 1024,
    },
  ]),
);
for (const [user, generation, canRead] of [
  [a, ga, true],
  [b, gb, true],
  [c, gc, false],
  [gm, null, false],
]) {
  await as(user, generation, async () => {
    check(
      (await db.query('select * from message_attachments where message_id=$1', [pressImage])).rows
        .length === Number(canRead),
      'Press attachment access follows visible-message access',
    );
    check(
      (await db.query('select * from storage.objects where name=$1', [pressPath])).rows.length ===
        Number(canRead),
      'Press Storage access follows author or assigned press role',
    );
  });
}
cb.isPress = false;
await as(gm, null, () => db.query('select save_character($1)', [cb]));
await as(b, gb, async () => {
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 0,
    'Removing character press flag immediately hides submissions',
  );
  check(
    (await db.query('select * from storage.objects where name=$1', [pressPath])).rows.length === 0,
    'Removing press flag immediately hides press images',
  );
  const summary = await one('select * from conversation_summaries($1) where id=$2', [game, press]);
  check(
    summary.last_message === '' && Number(summary.unread) === 0,
    'Former press recipient no longer sees hidden latest preview',
  );
});
cb.isPress = true;
await as(gm, null, () => db.query('select save_character($1)', [cb]));
await db.query('update participants set character_id=null where id=$1', [pb.id]);
await db.query('update participants set character_id=$1 where id=$2', [cb.id, pc.id]);
await as(b, gb, async () =>
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 0,
    'Unassigning press character removes prior recipient access',
  ),
);
await as(c, gc, async () =>
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 3,
    'Assigning press character grants new recipient access to existing submissions',
  ),
);
await db.query('update participants set character_id=$1 where id=$2', [cp.id, pc.id]);
await db.query('update participants set character_id=$1 where id=$2', [cb.id, pb.id]);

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
  roleDescription: 'MUST ROLLBACK ROLE',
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
check(
  (await one('select role_description from characters where id=$1', [ca.id])).role_description ===
    roleDescription,
  'Invalid child also rolls back the role change in the same character save',
);
await db.query('select revoke_access_code($1)', [pa.id]);
await as(a, ga, async () =>
  check(
    (await db.query('select rules from games where id=$1', [game])).rows.length === 0,
    'Revoked player cannot read shared rules',
  ),
);
await as(a, ga, async () =>
  check((await db.query('select * from characters')).rows.length === 0, 'Revoked JWT cannot read'),
);
await as(a, ga, async () =>
  check(
    (await db.query('select id from own_message_ids(array[$1]::uuid[])', [anonymousMessage])).rows
      .length === 0,
    'Revocation also removes anonymous ownership lookup access',
  ),
);
await as(a, ga, async () =>
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 0,
    'Revoked author cannot read their press submissions',
  ),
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
await db.query('select revoke_access_code($1)', [pb.id]);
await as(b, gb, async () =>
  check(
    (await db.query('select rules from games where id=$1', [game])).rows.length === 0,
    'Revoked press participant cannot read shared rules',
  ),
);
await as(b, gb, async () => {
  check(
    (await db.query('select * from messages where conversation_id=$1', [press])).rows.length === 0,
    'Revoked press recipient cannot read submissions',
  );
  check(
    (await db.query('select * from storage.objects where name=$1', [pressPath])).rows.length === 0,
    'Revoked press recipient cannot read press images',
  );
});
await fails(
  b,
  gb,
  () => db.query('select send_message($1,$2,$3)', [randomUUID(), press, 'Revoked']),
  'Revoked press recipient cannot submit messages',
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
  `PASS : ${assertions} assertions PostgreSQL/RLS, règles partagées, isolation, atomicité, images privées et révocation. Auth HTTP et Realtime nécessitent test:backend.`,
);
await db.close();
