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
