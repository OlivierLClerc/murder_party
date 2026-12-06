import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseRepository } from '../src/lib/supabase';

const origin = 'https://adapter-test.supabase.co';
const conversationId = '10000000-0000-4000-8000-000000000001';
const messageId = '20000000-0000-4000-8000-000000000001';
const attachment = {
  id: '30000000-0000-4000-8000-000000000001',
  message_id: messageId,
  path: `${conversationId}/anonymous/${messageId}.jpg`,
  name: 'image.jpg',
  mime_type: 'image/jpeg',
  size: 631,
};

function fixture(
  embedded: unknown,
  options: {
    anonymous?: boolean;
    owned?: boolean;
    messageError?: boolean;
    signingError?: boolean;
  } = {},
) {
  const anonymous = options.anonymous ?? true;
  const row = {
    id: messageId,
    conversation_id: conversationId,
    sender_id: anonymous ? null : 'named-sender',
    sender_name: anonymous ? 'Anonyme' : 'Alice',
    is_anonymous: anonymous,
    body: '',
    created_at: '2026-12-06T12:00:00Z',
    message_attachments: embedded,
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === '/rest/v1/messages') {
      expect(url.searchParams.get('select')).toBe('*,message_attachments(*)');
      expect(url.searchParams.get('conversation_id')).toBe(`eq.${conversationId}`);
      return options.messageError
        ? json({ code: '42501', message: 'Access denied' }, 403)
        : json([row]);
    }
    if (url.pathname === '/rest/v1/rpc/own_message_ids') {
      expect(JSON.parse(String(init?.body))).toEqual({ p_ids: [messageId] });
      return json(options.owned === false ? [] : [{ id: messageId }]);
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/attachments/')) {
      expect(JSON.parse(String(init?.body))).toEqual({ expiresIn: 300 });
      return options.signingError
        ? json({ statusCode: '403', error: 'Forbidden', message: 'Signature refusée' }, 403)
        : json({
            signedURL: `${url.pathname.slice('/storage/v1'.length)}?token=fake-test-signature`,
          });
    }
    throw new Error(`Unexpected mocked HTTP request: ${url.pathname}`);
  });
  // Exercise the real SDK's query/embedding and Storage response handling; every
  // HTTP request is intercepted and unexpected requests fail instead of networking.
  vi.stubGlobal('fetch', fetcher);
  const repo = createSupabaseRepository(origin, 'public-test-key');
  return { repo, fetcher };
}

afterEach(() => vi.unstubAllGlobals());

describe('Supabase message attachment adapter', () => {
  it.each([
    { label: 'one-to-one object', embedded: attachment, expected: [attachment] },
    { label: 'null relationship', embedded: null, expected: [] },
    { label: 'missing relationship', embedded: undefined, expected: [] },
    { label: 'legacy array', embedded: [attachment], expected: [attachment] },
    { label: 'empty legacy array', embedded: [], expected: [] },
  ])('loads $label without changing anonymity or ownership', async ({ embedded, expected }) => {
    const { repo, fetcher } = fixture(embedded);
    const messages = await repo.messages(conversationId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: messageId,
      senderId: '',
      senderName: 'Anonyme',
      isAnonymous: true,
      isOwn: true,
    });
    expect(messages[0].attachments).toEqual(
      expected.map((value) => ({
        id: value.id,
        path: value.path,
        name: value.name,
        mimeType: value.mime_type,
        size: value.size,
        url: `${origin}/storage/v1/object/sign/attachments/${value.path}?token=fake-test-signature`,
      })),
    );
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).includes('/object/sign/')),
    ).toHaveLength(expected.length);
  });

  it('keeps named messages from another sender distinct from own anonymous messages', async () => {
    const { repo } = fixture(attachment, { anonymous: false, owned: false });
    expect((await repo.messages(conversationId))[0]).toMatchObject({
      senderId: 'named-sender',
      senderName: 'Alice',
      isAnonymous: false,
      isOwn: false,
      attachments: [{ id: attachment.id }],
    });
  });

  it('surfaces Storage signing errors instead of dropping the attachment', async () => {
    const { repo } = fixture(attachment, { signingError: true });
    await expect(repo.messages(conversationId)).rejects.toThrow('Signature refusée');
  });

  it('surfaces denied message queries and malformed embedded data', async () => {
    await expect(
      fixture(null, { messageError: true }).repo.messages(conversationId),
    ).rejects.toThrow('pas autorisé');
    await expect(fixture('invalid').repo.messages(conversationId)).rejects.toThrow(
      'pièces jointes',
    );
  });
});

describe('Supabase character role adapter', () => {
  it.each(['  Journaliste\nResponsable de la rubrique culture.  ', '', undefined])(
    'loads and saves free-text role %j without changing legacy metadata or participant names',
    async (roleDescription) => {
      const userId = '90000000-0000-4000-8000-000000000001';
      const gameId = conversationId;
      const characterId = '80000000-0000-4000-8000-000000000001';
      const user = {
        id: userId,
        email: 'gm@example.test',
        aud: 'authenticated',
        role: 'authenticated',
      };
      let saved: Record<string, unknown> | undefined;
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          if (url.pathname === '/auth/v1/token')
            return json({
              access_token: 'test-access-token',
              refresh_token: 'test-refresh-token',
              token_type: 'bearer',
              expires_in: 3600,
              user,
            });
          if (url.pathname === '/auth/v1/user') return json(user);
          if (url.pathname === '/auth/v1/logout') return json({});
          if (url.pathname === '/rest/v1/game_masters')
            return json([{ first_name: 'Maître du jeu' }]);
          if (url.pathname === '/rest/v1/games')
            return json([{ id: gameId, name: 'Partie', created_at: '2026-12-06T12:00:00Z' }]);
          if (url.pathname === '/rest/v1/participants')
            return json([
              {
                id: 'participant',
                game_id: gameId,
                user_id: 'player-user',
                first_name: 'Alice',
                character_id: characterId,
                active: true,
              },
            ]);
          if (url.pathname === '/rest/v1/characters')
            return json([
              {
                id: characterId,
                game_id: gameId,
                name: 'PERSONNAGE',
                first_name: 'Ancien prénom de personnage',
                sex: 'X',
                age: 37,
                role_description: roleDescription,
                portrait: '',
                accent: '#e8812e',
                is_press: false,
                context: 'Contexte conservé',
                day_of: 'Chronologie conservée',
                character_relations: [],
                character_secrets: [],
                character_objectives: [],
              },
            ]);
          if (url.pathname === '/rest/v1/rpc/conversation_summaries') return json([]);
          if (url.pathname === '/rest/v1/rpc/save_character') {
            saved = JSON.parse(String(init?.body)).p_character;
            return json(null);
          }
          throw new Error(`Unexpected mocked HTTP request: ${url.pathname}`);
        }),
      );
      const repo = createSupabaseRepository(origin, 'public-test-key');
      await repo.loginGM('gm@example.test', 'fake-test-password');
      try {
        const snapshot = await repo.load();
        const character = snapshot.characters[0];
        expect(character).toMatchObject({
          roleDescription: roleDescription ?? '',
          firstName: 'Ancien prénom de personnage',
          sex: 'X',
          age: 37,
        });
        expect(snapshot.participants[0].firstName).toBe('Alice');
        await repo.saveCharacter({
          ...character,
          roleDescription: ' Nouveau rôle\nAvec une seconde ligne. ',
        });
        expect(saved).toMatchObject({
          roleDescription: ' Nouveau rôle\nAvec une seconde ligne. ',
          firstName: character.firstName,
          sex: 'X',
          age: 37,
        });
        const legacyPayload = { ...character };
        delete legacyPayload.roleDescription;
        await repo.saveCharacter(legacyPayload);
        expect(saved).not.toHaveProperty('roleDescription');
        await repo.saveCharacter({ ...character, roleDescription: '' });
        expect(saved?.roleDescription).toBe('');
        await expect(
          repo.saveCharacter({ ...character, roleDescription: '🎃'.repeat(2001) }),
        ).rejects.toThrow('2 000');
      } finally {
        await repo.logout();
      }
    },
  );
});
