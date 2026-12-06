import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { validateBackendConfig } from './lib/backend-config.mjs';

const config = validateBackendConfig(process.env);
if (process.env.CONFIRM_BACKEND_TEST !== 'yes')
  throw new Error('Définissez CONFIRM_BACKEND_TEST=yes uniquement pour un projet de test isolé.');
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const clients = [];
const make = (key = config.publicKey) => {
  const client = createClient(config.url, key, opts);
  clients.push(client);
  return client;
};
const admin = make(config.serverKey);
const gm = make(),
  alice = make(),
  bob = make(),
  anonymous = make();
const games = [],
  users = [],
  objects = [];
const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const first = (value) => (Array.isArray(value) ? value[0] : value);
const empty = (result) => {
  if (!result.error) assert.equal(result.data.length, 0);
};
async function assertEmbeddedAttachment(client, messageId, hasAttachment) {
  // Match the production repository's exact embedding, not a separate table
  // lookup. UNIQUE(message_id) makes this PostgREST relationship one-to-one.
  const row = ok(
    await client.from('messages').select('*, message_attachments(*)').eq('id', messageId).single(),
  );
  const attachment = row.message_attachments;
  if (!hasAttachment) {
    assert.ok(attachment === null, 'A text message embeds a null attachment');
    return;
  }
  assert.ok(
    attachment !== null && typeof attachment === 'object' && !Array.isArray(attachment),
    'An image message embeds one attachment object rather than an array',
  );
  assert.ok(attachment.message_id === messageId, 'The embedded attachment belongs to its message');
  assert.ok(
    typeof attachment.path === 'string',
    'The embedded attachment contains its Storage path',
  );
}
const character = (gameId, name) => ({
  id: randomUUID(),
  gameId,
  name,
  firstName: name,
  sex: 'X',
  age: 25,
  portrait: 'placeholder:01',
  accent: '#dce8ae',
  context: 'Lorem ipsum.',
  dayOf: 'Lorem ipsum.',
  relations: [{ id: randomUUID(), name: 'Lorem', description: 'Lorem ipsum.' }],
  secrets: [{ id: randomUUID(), description: 'Confidentiel.' }],
  objectives: [{ id: randomUUID(), description: 'Lorem ipsum.', points: 2 }],
});
const fn = async (client, body) =>
  ok(await client.functions.invoke('manage-participant', { body }));
async function login(client, code) {
  const value = ok(await client.functions.invoke('access-code-login', { body: { code } }));
  assert.ok(value.session?.access_token);
  ok(await client.auth.setSession(value.session));
}
// A real 1×1 white JPEG, generated locally without EXIF or user metadata.
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKAP/2Q==',
  'base64',
);
function imageForm(conversationId, messageId) {
  const form = new FormData();
  form.set('messageId', messageId);
  form.set('conversationId', conversationId);
  form.set('file', new Blob([jpeg], { type: 'image/jpeg' }), 'private-uploader-name.jpg');
  return form;
}
async function uploadAnonymous(client, conversationId, messageId) {
  const metadata = ok(
    await client.functions.invoke('upload-anonymous-image', {
      body: imageForm(conversationId, messageId),
    }),
  );
  objects.push(metadata.path);
  assert.equal(metadata.path, `${conversationId}/anonymous/${messageId}.jpg`);
  assert.equal(metadata.name, 'image.jpg');
  return { id: randomUUID(), ...metadata };
}
async function noRealtime(events, label) {
  // Observe after an allowed receiver confirms delivery of the same committed event.
  // PostgreSQL/RLS tests independently prove denial; this catches transport leaks.
  await Promise.race([
    events.received.then(() => {
      throw new Error(label);
    }),
    delay(1200),
  ]);
}
function listen(client, conversationId, expectedId, change = {}) {
  let resolveReceived, rejectReceived;
  const received = new Promise((resolve, reject) => {
    resolveReceived = resolve;
    rejectReceived = reject;
  });
  // Preserve the awaited rejection without an unhandled promise if setup fails.
  void received.catch(() => {});
  let timer;
  const subscribed = new Promise((resolve, reject) => {
    client
      .channel(`test-${randomUUID()}`, {
        // A normal SUBSCRIBED acknowledges the socket join before Postgres Changes
        // is necessarily ready. Wait for replication before sending the test message.
        config: { postgres_changes_options: { wait: true, timeout: 15000 } },
      })
      .on(
        'postgres_changes',
        {
          event: change.event || 'INSERT',
          schema: 'public',
          table: change.table || 'messages',
          filter: change.filter || `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          if (payload.new.id === expectedId) {
            clearTimeout(timer);
            resolveReceived(payload.new);
          }
        },
      )
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') {
          timer ??= setTimeout(
            () => rejectReceived(new Error('Realtime non reçu après 15 s de souscription active')),
            15000,
          );
          timer.unref();
          resolve();
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer);
          const failure = new Error(
            `Realtime ${status}${error?.message ? ` : ${error.message}` : ''}`,
          );
          reject(failure);
          rejectReceived(failure);
        }
      });
  });
  return { subscribed, received };
}

try {
  ok(
    await gm.auth.signInWithPassword({
      email: process.env.GM_EMAIL,
      password: process.env.GM_PASSWORD,
    }),
  );
  const game = first(ok(await gm.rpc('create_game', { p_name: `TEST ${randomUUID()}` })));
  games.push(game.id);
  const second = first(ok(await gm.rpc('create_game', { p_name: `TEST AUTRE ${randomUUID()}` })));
  games.push(second.id);
  const a = character(game.id, 'TEST A'),
    b = character(game.id, 'TEST B'),
    other = character(second.id, 'TEST AUTRE');
  a.age = 37;
  for (const entry of [a, b, other]) ok(await gm.rpc('save_character', { p_character: entry }));
  const pa = await fn(gm, {
    action: 'create',
    gameId: game.id,
    firstName: 'Alice',
    characterId: a.id,
  });
  users.push(pa.participant.user_id);
  const pb = await fn(gm, {
    action: 'create',
    gameId: game.id,
    firstName: 'Bob',
    characterId: b.id,
  });
  users.push(pb.participant.user_id);
  await login(alice, pa.code);
  await login(bob, pb.code);
  const defaultRules = [
    { id: 'pitch', title: 'Pitch', content: '' },
    { id: 'corruption', title: 'Corruption', content: '' },
    { id: 'objectifs', title: 'Objectifs', content: '' },
  ];
  const sharedRules = [
    { id: 'objectifs', title: 'Objectifs modifiés', content: 'Lorem ipsum.\n\n**Lorem ipsum.**' },
    { id: 'pitch', title: 'Pitch', content: 'Lorem ipsum.' },
    { id: randomUUID(), title: 'Nouvelle rubrique', content: '' },
  ];
  assert.deepEqual(game.rules, defaultRules);
  assert.deepEqual(
    ok(await alice.from('games').select('rules').eq('id', game.id).single()).rules,
    defaultRules,
  );
  empty(await alice.from('games').select('rules').eq('id', second.id));
  empty(await anonymous.from('games').select('rules').eq('id', game.id));
  for (const client of [alice, anonymous]) {
    assert.equal(
      (await client.rpc('save_game_rules', { p_game_id: game.id, p_sections: sharedRules })).error
        ?.code,
      '42501',
    );
  }
  assert.equal(
    (await alice.from('games').update({ rules: [] }).eq('id', game.id)).error?.code,
    '42501',
  );
  assert.equal(
    (
      await gm.rpc('save_game_rules', {
        p_game_id: game.id,
        p_sections: [defaultRules[0], defaultRules[0]],
      })
    ).error?.code,
    '22023',
  );
  assert.equal(
    (
      await admin
        .from('games')
        .update({ rules: [{ id: 'invalid', title: 'Titre', content: 3 }] })
        .eq('id', game.id)
    ).error?.code,
    '23514',
  );
  assert.deepEqual(
    ok(await alice.from('games').select('rules').eq('id', game.id).single()).rules,
    defaultRules,
  );
  // A separate authenticated GM proves role alone cannot read/edit another game.
  const outsider = make();
  const outsiderEmail = `test-gm-${randomUUID()}@entracte.invalid`;
  const outsiderPassword = `Aa1!${randomUUID().replaceAll('-', '')}`;
  const outsiderUser = ok(
    await admin.auth.admin.createUser({
      email: outsiderEmail,
      password: outsiderPassword,
      email_confirm: true,
    }),
  ).user;
  users.push(outsiderUser.id);
  ok(await admin.from('game_masters').insert({ user_id: outsiderUser.id, first_name: 'TEST GM' }));
  ok(await outsider.auth.signInWithPassword({ email: outsiderEmail, password: outsiderPassword }));
  empty(await outsider.from('games').select('rules').eq('id', game.id));
  assert.equal(
    (await outsider.rpc('save_game_rules', { p_game_id: game.id, p_sections: [] })).error?.code,
    '42501',
  );
  // Both generations of clients share one save RPC: the new UI omits the former
  // character identity inputs, while older clients know nothing about roles.
  const roleDescription = 'Lorem ipsum.\n\nDeuxième ligne : <texte> & caractères 🌟.';
  const roleOnly = { ...a, roleDescription };
  delete roleOnly.firstName;
  delete roleOnly.sex;
  delete roleOnly.age;
  assert.equal(
    ok(await gm.from('characters').select('role_description').eq('id', a.id).single())
      .role_description,
    '',
  );
  ok(await gm.rpc('save_character', { p_character: roleOnly }));
  assert.deepEqual(
    ok(
      await alice
        .from('characters')
        .select('role_description,first_name,sex,age')
        .eq('id', a.id)
        .single(),
    ),
    { role_description: roleDescription, first_name: a.firstName, sex: a.sex, age: 37 },
  );
  assert.equal(
    ok(await alice.from('participants').select('first_name').eq('id', pa.participant.id).single())
      .first_name,
    'Alice',
  );
  for (const client of [bob, outsider, anonymous]) {
    empty(await client.from('characters').select('role_description').eq('id', a.id));
  }
  for (const client of [alice, outsider, anonymous]) {
    assert.equal(
      (await client.rpc('save_character', { p_character: roleOnly })).error?.code,
      '42501',
    );
  }
  ok(await gm.rpc('save_character', { p_character: a }));
  assert.equal(
    ok(await alice.from('characters').select('role_description').eq('id', a.id).single())
      .role_description,
    roleDescription,
    'An older client must preserve the newer role field',
  );
  ok(await gm.rpc('save_character', { p_character: { ...roleOnly, roleDescription: '' } }));
  assert.equal(
    ok(await alice.from('characters').select('role_description').eq('id', a.id).single())
      .role_description,
    '',
  );
  ok(await gm.rpc('save_character', { p_character: roleOnly }));
  for (const invalidRole of [null, 42, false, {}, [], 'x'.repeat(2001)]) {
    assert.equal(
      (
        await gm.rpc('save_character', {
          p_character: { ...roleOnly, roleDescription: invalidRole },
        })
      ).error?.code,
      '22023',
    );
  }
  assert.equal(
    (
      await admin
        .from('characters')
        .update({ role_description: 'x'.repeat(2001) })
        .eq('id', a.id)
    ).error?.code,
    '23514',
  );
  assert.equal(
    (
      await gm.rpc('save_character', {
        p_character: {
          ...roleOnly,
          roleDescription: 'MUST ROLLBACK ROLE',
          objectives: [{ id: randomUUID(), description: 'Invalid', points: -1 }],
        },
      })
    ).error?.code,
    '23514',
  );
  assert.equal(
    ok(await alice.from('characters').select('role_description').eq('id', a.id).single())
      .role_description,
    roleDescription,
    'Rejected role writes and invalid children leave the existing role intact',
  );
  const roleNewCharacter = {
    id: randomUUID(),
    gameId: game.id,
    name: 'TEST ROLE ONLY',
    roleDescription,
    isPress: true,
  };
  ok(await gm.rpc('save_character', { p_character: roleNewCharacter }));
  assert.deepEqual(
    ok(
      await gm
        .from('characters')
        .select('first_name,sex,age,role_description,is_press')
        .eq('id', roleNewCharacter.id)
        .single(),
    ),
    { first_name: '', sex: '', age: 25, role_description: roleDescription, is_press: true },
  );
  ok(
    await gm.rpc('save_character', {
      p_character: { id: roleNewCharacter.id, gameId: game.id, name: 'TEST ROLE RENAMED' },
    }),
  );
  assert.deepEqual(
    ok(
      await gm
        .from('characters')
        .select('role_description,is_press')
        .eq('id', roleNewCharacter.id)
        .single(),
    ),
    { role_description: roleDescription, is_press: true },
  );
  ok(await gm.from('characters').delete().eq('id', roleNewCharacter.id));
  empty(await gm.from('characters').select('id').eq('id', roleNewCharacter.id));
  assert.equal(ok(await alice.from('characters').select('*')).length, 1);
  assert.equal(ok(await bob.from('characters').select('*'))[0].id, b.id);
  const embeddedCharacter = ok(
    await alice
      .from('characters')
      .select('*, character_relations(*), character_secrets(*), character_objectives(*)')
      .eq('id', a.id)
      .single(),
  );
  for (const field of ['character_relations', 'character_secrets', 'character_objectives']) {
    assert.ok(Array.isArray(embeddedCharacter[field]), `${field} remains a one-to-many array`);
  }
  for (const id of [b.id, other.id]) empty(await alice.from('characters').select('*').eq('id', id));
  empty(await anonymous.from('characters').select('*'));
  empty(await alice.from('character_secrets').select('*').eq('character_id', b.id));
  assert.ok((await alice.rpc('save_character', { p_character: b })).error);
  assert.ok(
    (await alice.from('participants').update({ character_id: b.id }).eq('id', pa.participant.id))
      .error,
  );
  assert.ok(
    (
      await alice
        .from('game_masters')
        .insert({ user_id: pa.participant.user_id, first_name: 'Admin' })
    ).error,
  );
  assert.ok(
    (
      await alice.rpc('set_access_code', {
        p_participant_id: pa.participant.id,
        p_hash: 'a'.repeat(64),
      })
    ).error,
  );
  assert.ok(
    (await fn(alice, { action: 'revoke', id: pb.participant.id }).catch(() => null)) === null,
  );
  const all = ok(await gm.rpc('conversation_summaries', { p_game_id: game.id }));
  const group = all.find((c) => c.kind === 'group');
  const privateA = all.find((c) => c.participant_id === pa.participant.id),
    privateB = all.find((c) => c.participant_id === pb.participant.id);
  assert.equal(ok(await alice.rpc('conversation_summaries', { p_game_id: game.id })).length, 3);
  const messageId = randomUUID();
  const events = listen(bob, group.id, messageId);
  await events.subscribed;
  ok(
    await alice.rpc('send_message', {
      p_id: messageId,
      p_conversation_id: group.id,
      p_body: 'Bonjour Bob',
    }),
  );
  assert.equal((await events.received).sender_name, 'Alice');
  ok(
    await alice.rpc('send_message', {
      p_id: messageId,
      p_conversation_id: group.id,
      p_body: 'Bonjour Bob',
    }),
  );
  assert.equal(ok(await bob.from('messages').select('*').eq('id', messageId)).length, 1);
  const received = ok(await bob.from('messages').select('*').eq('id', messageId).single());
  await assertEmbeddedAttachment(bob, messageId, false);
  assert.equal(
    ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (c) => c.id === group.id,
    ).unread,
    1,
  );
  ok(await bob.rpc('mark_read', { p_conversation_id: group.id, p_through: received.created_at }));
  assert.equal(
    ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (c) => c.id === group.id,
    ).unread,
    0,
  );
  const anonymousMessageId = randomUUID();
  const anonymousEvents = listen(bob, group.id, anonymousMessageId);
  await anonymousEvents.subscribed;
  const anonymousBody = {
    p_id: anonymousMessageId,
    p_conversation_id: group.id,
    p_body: 'Message sans signature',
    p_anonymous: true,
  };
  ok(await alice.rpc('send_message', anonymousBody));
  const anonymousPayload = await anonymousEvents.received;
  assert.equal(anonymousPayload.sender_id, null);
  assert.equal(anonymousPayload.sender_name, 'Anonyme');
  assert.equal(anonymousPayload.is_anonymous, true);
  assert.ok(!JSON.stringify(anonymousPayload).includes(pa.participant.user_id));
  assert.ok(!JSON.stringify(anonymousPayload).includes('Alice'));
  ok(await alice.rpc('send_message', anonymousBody));
  const anonymousRows = ok(await bob.from('messages').select('*').eq('id', anonymousMessageId));
  assert.equal(anonymousRows.length, 1);
  assert.equal(anonymousRows[0].sender_id, null);
  assert.equal(anonymousRows[0].sender_name, 'Anonyme');
  assert.equal(anonymousRows[0].is_anonymous, true);
  assert.ok(!JSON.stringify(anonymousRows).includes(pa.participant.user_id));
  assert.ok(!JSON.stringify(anonymousRows).includes('Alice'));
  assert.ok((await bob.schema('app_private').from('message_authors').select('*')).error);
  assert.ok((await bob.rpc('send_message', anonymousBody)).error);
  assert.deepEqual(
    ok(await alice.rpc('own_message_ids', { p_ids: [anonymousMessageId, randomUUID()] })),
    [{ id: anonymousMessageId }],
  );
  assert.deepEqual(ok(await bob.rpc('own_message_ids', { p_ids: [anonymousMessageId] })), []);
  assert.equal(
    ok(await alice.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (c) => c.id === group.id,
    ).unread,
    0,
  );
  assert.equal(
    ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (c) => c.id === group.id,
    ).unread,
    1,
  );
  ok(
    await bob.rpc('mark_read', {
      p_conversation_id: group.id,
      p_through: anonymousRows[0].created_at,
    }),
  );
  assert.equal(
    ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (c) => c.id === group.id,
    ).unread,
    0,
  );
  const anonymousImageId = randomUUID();
  const anonymousAttachment = await uploadAnonymous(alice, group.id, anonymousImageId);
  const retryForm = imageForm(group.id, anonymousImageId);
  retryForm.set('file', new Blob([jpeg, new Uint8Array(16)], { type: 'image/jpeg' }), 'retry.jpg');
  const retryUpload = ok(
    await alice.functions.invoke('upload-anonymous-image', { body: retryForm }),
  );
  assert.equal(retryUpload.path, anonymousAttachment.path);
  assert.equal(retryUpload.size, jpeg.length);
  assert.ok((await bob.storage.from('attachments').info(anonymousAttachment.path)).error);
  const imageEvents = listen(bob, group.id, anonymousImageId);
  await imageEvents.subscribed;
  ok(
    await alice.rpc('send_message', {
      p_id: anonymousImageId,
      p_conversation_id: group.id,
      p_body: '',
      p_attachment: anonymousAttachment,
      p_anonymous: true,
    }),
  );
  assert.equal((await imageEvents.received).sender_id, null);
  const anonymousImageRow = ok(
    await bob.from('message_attachments').select('*').eq('message_id', anonymousImageId).single(),
  );
  await assertEmbeddedAttachment(bob, anonymousImageId, true);
  assert.equal(anonymousImageRow.name, 'image.jpg');
  assert.ok(!JSON.stringify(anonymousImageRow).includes(pa.participant.user_id));
  const imageInfo = ok(await bob.storage.from('attachments').info(anonymousAttachment.path));
  assert.equal(imageInfo.owner ?? null, null);
  assert.equal(imageInfo.ownerId ?? imageInfo.owner_id ?? null, null);
  assert.ok(!JSON.stringify(imageInfo).includes(pa.participant.user_id));
  assert.ok(
    ok(await bob.storage.from('attachments').createSignedUrl(anonymousAttachment.path, 60))
      .signedUrl,
  );

  const charlie = make();
  const cp = character(game.id, 'TEST PRESS PEER');
  ok(await gm.rpc('save_character', { p_character: cp }));
  const pc = await fn(gm, {
    action: 'create',
    gameId: game.id,
    firstName: 'Charlie',
    characterId: cp.id,
  });
  users.push(pc.participant.user_id);
  await login(charlie, pc.code);
  b.isPress = true;
  ok(await gm.rpc('save_character', { p_character: b }));
  const rulesMetadataBefore = ok(
    await gm.from('games').select('id,owner_id,name,created_at').eq('id', game.id).single(),
  );
  const rulesChange = { event: 'UPDATE', table: 'games', filter: `id=eq.${game.id}` };
  const playerRulesEvents = listen(alice, game.id, game.id, rulesChange);
  const pressRulesEvents = listen(bob, game.id, game.id, rulesChange);
  const outsiderRulesEvents = listen(outsider, game.id, game.id, rulesChange);
  await Promise.all(
    [playerRulesEvents, pressRulesEvents, outsiderRulesEvents].map((event) => event.subscribed),
  );
  ok(
    await gm.rpc('save_game_rules', {
      p_game_id: game.id,
      p_sections: sharedRules,
      p_expected_sections: defaultRules,
    }),
  );
  for (const payload of await Promise.all([
    playerRulesEvents.received,
    pressRulesEvents.received,
  ])) {
    assert.deepEqual(payload.rules, sharedRules);
  }
  await noRealtime(outsiderRulesEvents, 'Game rules leaked to another GM via Realtime');
  assert.deepEqual(
    ok(await gm.from('games').select('id,owner_id,name,created_at').eq('id', game.id).single()),
    rulesMetadataBefore,
  );
  assert.deepEqual(
    ok(await bob.from('games').select('rules').eq('id', game.id).single()).rules,
    sharedRules,
  );
  assert.deepEqual(
    ok(await gm.from('games').select('rules').eq('id', second.id).single()).rules,
    defaultRules,
  );
  assert.equal(
    (await bob.rpc('save_game_rules', { p_game_id: game.id, p_sections: [] })).error?.code,
    '42501',
  );
  assert.equal(
    (
      await gm.rpc('save_game_rules', {
        p_game_id: game.id,
        p_sections: [],
        p_expected_sections: defaultRules,
      })
    ).error?.code,
    '40001',
  );
  assert.deepEqual(
    ok(await alice.from('games').select('rules').eq('id', game.id).single()).rules,
    sharedRules,
  );
  assert.equal(
    (
      await gm.rpc('save_game_rules', {
        p_game_id: game.id,
        p_sections: [],
        p_expected_sections: {},
      })
    ).error?.code,
    '22023',
  );
  ok(
    await gm.rpc('save_game_rules', {
      p_game_id: game.id,
      p_sections: [],
      p_expected_sections: sharedRules,
    }),
  );
  assert.deepEqual(
    ok(await alice.from('games').select('rules').eq('id', game.id).single()).rules,
    [],
  );
  ok(await gm.rpc('save_game_rules', { p_game_id: game.id, p_sections: sharedRules }));
  const concurrentRules = [
    [{ id: 'tab-a', title: 'Version A', content: 'Lorem ipsum.' }],
    [{ id: 'tab-b', title: 'Version B', content: 'Lorem ipsum.' }],
  ];
  const concurrentSaves = await Promise.all(
    concurrentRules.map((sections) =>
      gm.rpc('save_game_rules', {
        p_game_id: game.id,
        p_sections: sections,
        p_expected_sections: sharedRules,
      }),
    ),
  );
  assert.equal(
    concurrentSaves.filter((result) => !result.error).length,
    1,
    'Only one concurrent editor can save the shared base',
  );
  assert.equal(
    concurrentSaves.filter((result) => result.error?.code === '40001').length,
    1,
    'The other concurrent editor receives a conflict',
  );
  const winningRules = concurrentRules[concurrentSaves.findIndex((result) => !result.error)];
  assert.deepEqual(
    ok(await alice.from('games').select('rules').eq('id', game.id).single()).rules,
    winningRules,
  );
  ok(
    await gm.rpc('save_game_rules', {
      p_game_id: game.id,
      p_sections: sharedRules,
      p_expected_sections: winningRules,
    }),
  );
  const press = ok(await alice.rpc('conversation_summaries', { p_game_id: game.id })).find(
    (row) => row.kind === 'press',
  );
  assert.ok(press);
  assert.equal(
    ok(await gm.rpc('conversation_summaries', { p_game_id: game.id })).some(
      (row) => row.kind === 'press',
    ),
    false,
  );
  const pressMessageId = randomUUID();
  const pressEvents = listen(bob, press.id, pressMessageId);
  const authorEvents = listen(alice, press.id, pressMessageId);
  const peerEvents = listen(charlie, press.id, pressMessageId);
  const gmEvents = listen(gm, press.id, pressMessageId);
  await Promise.all(
    [pressEvents, authorEvents, peerEvents, gmEvents].map((event) => event.subscribed),
  );
  ok(
    await alice.rpc('send_message', {
      p_id: pressMessageId,
      p_conversation_id: press.id,
      p_body: 'Soumission A',
      p_anonymous: false,
    }),
  );
  for (const payload of await Promise.all([pressEvents.received, authorEvents.received])) {
    assert.equal(payload.is_anonymous, true);
    assert.equal(payload.sender_id, null);
    assert.equal(payload.sender_name, 'Anonyme');
    assert.ok(!JSON.stringify(payload).includes(pa.participant.user_id));
  }
  await Promise.all([
    noRealtime(peerEvents, 'Press submission leaked to ordinary participant via Realtime'),
    noRealtime(gmEvents, 'Press submission leaked to GM via Realtime'),
  ]);
  empty(await charlie.from('messages').select('*').eq('id', pressMessageId));
  empty(await gm.from('messages').select('*').eq('id', pressMessageId));
  empty(await gm.from('conversations').select('*').eq('id', press.id));
  assert.ok(
    (
      await gm.rpc('send_message', {
        p_id: randomUUID(),
        p_conversation_id: press.id,
        p_body: 'Forbidden',
      })
    ).error,
  );
  assert.ok(
    (
      await bob.rpc('send_message', {
        p_id: randomUUID(),
        p_conversation_id: press.id,
        p_body: 'Forbidden reply',
      })
    ).error,
  );
  for (const client of [bob, gm])
    assert.ok(
      (
        await client.functions.invoke('upload-anonymous-image', {
          body: imageForm(press.id, randomUUID()),
        })
      ).error,
    );
  const peerMessageId = randomUUID();
  ok(
    await charlie.rpc('send_message', {
      p_id: peerMessageId,
      p_conversation_id: press.id,
      p_body: 'Soumission C',
    }),
  );
  const alicePress = ok(await alice.from('messages').select('*').eq('conversation_id', press.id));
  assert.deepEqual(
    alicePress.map((row) => row.id),
    [pressMessageId],
  );
  assert.deepEqual(
    ok(await charlie.from('messages').select('id').eq('conversation_id', press.id)),
    [{ id: peerMessageId }],
  );
  assert.equal(
    ok(await bob.from('messages').select('id').eq('conversation_id', press.id)).length,
    2,
  );
  const aliceSummary = ok(await alice.rpc('conversation_summaries', { p_game_id: game.id })).find(
    (row) => row.id === press.id,
  );
  assert.equal(aliceSummary.last_message, 'Soumission A');
  assert.equal(aliceSummary.unread, 0);
  const pressSummary = ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
    (row) => row.id === press.id,
  );
  assert.equal(pressSummary.last_message, 'Soumission C');
  assert.equal(pressSummary.unread, 2);
  ok(
    await bob.rpc('mark_read', {
      p_conversation_id: press.id,
      p_through: pressSummary.last_message_at,
    }),
  );
  assert.equal(
    ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
      (row) => row.id === press.id,
    ).unread,
    0,
  );
  const pressImageId = randomUUID();
  const pressAttachment = await uploadAnonymous(alice, press.id, pressImageId);
  ok(
    await alice.rpc('send_message', {
      p_id: pressImageId,
      p_conversation_id: press.id,
      p_body: '',
      p_attachment: pressAttachment,
      p_anonymous: false,
    }),
  );
  assert.ok(
    ok(await bob.storage.from('attachments').createSignedUrl(pressAttachment.path, 60)).signedUrl,
  );
  await assertEmbeddedAttachment(bob, pressImageId, true);
  for (const client of [charlie, gm]) {
    empty(await client.from('messages').select('*, message_attachments(*)').eq('id', pressImageId));
    empty(await client.from('message_attachments').select('*').eq('message_id', pressImageId));
    assert.ok((await client.storage.from('attachments').info(pressAttachment.path)).error);
    assert.ok(
      (await client.storage.from('attachments').createSignedUrl(pressAttachment.path, 60)).error,
    );
  }
  b.isPress = false;
  ok(await gm.rpc('save_character', { p_character: b }));
  empty(await bob.from('messages').select('*').eq('conversation_id', press.id));
  assert.ok((await bob.storage.from('attachments').info(pressAttachment.path)).error);
  const formerPress = ok(await bob.rpc('conversation_summaries', { p_game_id: game.id })).find(
    (row) => row.id === press.id,
  );
  assert.equal(formerPress.last_message, '');
  assert.equal(formerPress.unread, 0);
  b.isPress = true;
  ok(await gm.rpc('save_character', { p_character: b }));
  await fn(gm, { action: 'update', id: pb.participant.id, firstName: 'Bob', characterId: null });
  await fn(gm, {
    action: 'update',
    id: pc.participant.id,
    firstName: 'Charlie',
    characterId: b.id,
  });
  empty(await bob.from('messages').select('*').eq('conversation_id', press.id));
  assert.equal(
    ok(await charlie.from('messages').select('id').eq('conversation_id', press.id)).length,
    3,
  );
  await fn(gm, {
    action: 'update',
    id: pc.participant.id,
    firstName: 'Charlie',
    characterId: cp.id,
  });
  await fn(gm, { action: 'update', id: pb.participant.id, firstName: 'Bob', characterId: b.id });
  ok(
    await gm.rpc('send_message', {
      p_id: randomUUID(),
      p_conversation_id: privateB.id,
      p_body: 'Privé Bob',
    }),
  );
  empty(await alice.from('messages').select('*').eq('conversation_id', privateB.id));
  assert.ok(
    (
      await alice.rpc('send_message', {
        p_id: randomUUID(),
        p_conversation_id: privateB.id,
        p_body: 'Interdit',
      })
    ).error,
  );
  assert.ok(
    (
      await alice.from('messages').insert({
        id: randomUUID(),
        conversation_id: group.id,
        sender_id: pb.participant.user_id,
        sender_name: 'Bob',
        body: 'Usurpation',
      })
    ).error,
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
    'base64',
  );
  const imageId = randomUUID(),
    path = `${privateA.id}/${pa.participant.user_id}/${imageId}.png`;
  ok(await alice.storage.from('attachments').upload(path, png, { contentType: 'image/png' }));
  objects.push(path);
  ok(
    await alice.rpc('send_message', {
      p_id: imageId,
      p_conversation_id: privateA.id,
      p_body: '',
      p_attachment: {
        id: randomUUID(),
        path,
        name: 'pixel.png',
        mime_type: 'image/png',
        size: png.length,
      },
    }),
  );
  assert.ok(ok(await gm.storage.from('attachments').createSignedUrl(path, 60)).signedUrl);
  await assertEmbeddedAttachment(gm, imageId, true);
  assert.ok((await bob.storage.from('attachments').createSignedUrl(path, 60)).error);
  const persisted = make();
  ok(await persisted.auth.setSession(ok(await alice.auth.getSession()).session));
  assert.equal(ok(await persisted.from('characters').select('id')).length, 1);
  await fn(gm, { action: 'revoke', id: pa.participant.id });
  empty(await persisted.from('games').select('rules').eq('id', game.id));
  empty(await persisted.from('characters').select('*'));
  empty(await persisted.from('messages').select('*').eq('conversation_id', press.id));
  assert.deepEqual(ok(await persisted.rpc('own_message_ids', { p_ids: [anonymousMessageId] })), []);
  assert.ok(
    (
      await persisted.rpc('send_message', {
        p_id: randomUUID(),
        p_conversation_id: group.id,
        p_body: 'Révoqué',
      })
    ).error,
  );
  const regenerated = await fn(gm, { action: 'regenerate', id: pa.participant.id });
  empty(await persisted.from('characters').select('*'));
  await login(alice, regenerated.code);
  assert.equal(ok(await alice.from('characters').select('*')).length, 1);
  // User-wide app metadata can change on refresh; old session_id must still fail.
  const refreshed = await persisted.auth.refreshSession();
  if (!refreshed.error) empty(await persisted.from('characters').select('*'));
  if (!refreshed.error) empty(await persisted.from('games').select('rules').eq('id', game.id));
  assert.ok(
    (await anonymous.functions.invoke('access-code-login', { body: { code: pa.code } })).error,
  );
  await fn(gm, { action: 'delete', id: pa.participant.id });
  empty(await gm.from('participants').select('*').eq('id', pa.participant.id));
  empty(await alice.from('characters').select('*'));
  await fn(gm, { action: 'revoke', id: pb.participant.id });
  empty(await bob.from('games').select('rules').eq('id', game.id));
  empty(await bob.from('messages').select('*').eq('conversation_id', press.id));
  assert.ok((await bob.storage.from('attachments').info(pressAttachment.path)).error);
  console.log(
    'PASS : sessions Auth, code révoqué/régénéré, règles partagées et Realtime réservés à la partie, isolation, anonymat API/Realtime/images, presse en lecture seule sans accès MJ, réaffectation, messages propres, idempotence et non-lus.',
  );
} finally {
  try {
    if (objects.length) await admin.storage.from('attachments').remove(objects);
    for (const id of users) await admin.auth.admin.deleteUser(id);
    for (const id of games) await admin.from('games').delete().eq('id', id);
  } finally {
    await Promise.all(
      clients.map(async (client) => {
        // removeChannel alone can leave the shared WebSocket heartbeat running.
        await client.removeAllChannels();
        await client.auth.stopAutoRefresh();
        await client.auth.signOut({ scope: 'local' });
      }),
    );
  }
}
