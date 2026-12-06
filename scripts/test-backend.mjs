import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
function listen(client, conversationId, expectedId) {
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
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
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
  assert.equal(ok(await alice.from('characters').select('*')).length, 1);
  assert.equal(ok(await bob.from('characters').select('*'))[0].id, b.id);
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
  assert.equal(ok(await alice.rpc('conversation_summaries', { p_game_id: game.id })).length, 2);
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
  assert.ok((await bob.storage.from('attachments').createSignedUrl(path, 60)).error);
  const persisted = make();
  ok(await persisted.auth.setSession(ok(await alice.auth.getSession()).session));
  assert.equal(ok(await persisted.from('characters').select('id')).length, 1);
  await fn(gm, { action: 'revoke', id: pa.participant.id });
  empty(await persisted.from('characters').select('*'));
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
  assert.ok(
    (await anonymous.functions.invoke('access-code-login', { body: { code: pa.code } })).error,
  );
  await fn(gm, { action: 'delete', id: pa.participant.id });
  empty(await gm.from('participants').select('*').eq('id', pa.participant.id));
  empty(await alice.from('characters').select('*'));
  console.log(
    'PASS : sessions Auth, code révoqué/régénéré, isolation des parties/personnages/conversations, usurpation refusée, Realtime entre deux sessions, idempotence, non-lus et image privée.',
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
