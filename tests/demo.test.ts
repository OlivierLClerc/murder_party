import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoRepository } from '../src/lib/demo';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('BroadcastChannel', undefined);
});

// These verify the explicitly local preview UX; they do not prove production authorization.
describe('local demonstration workflows', () => {
  it('uses the same template for nine profiles while showing only the player’s sheet', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const gm = await repo.load();
    expect(gm.characters).toHaveLength(9);
    expect(gm.participants).toHaveLength(9);
    expect(gm.conversations).toHaveLength(10);
    await repo.loginDemo('player', gm.participants[3].id);
    const player = await repo.load();
    expect(player.characters.map((c) => c.id)).toEqual([gm.participants[3].characterId]);
    expect(player.conversations).toHaveLength(2);
    await expect(
      repo.messages(
        gm.conversations.find(
          (c) => c.kind === 'private' && c.participantId !== gm.participants[3].id,
        )!.id,
      ),
    ).rejects.toThrow('inaccessible');
    await expect(repo.createGame('Unauthorized')).rejects.toThrow('réservé');
  });

  it('preserves session and content on reload, and retries a message without duplicates', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('player');
    const state = await repo.load();
    const group = state.conversations.find((c) => c.kind === 'group')!;
    const id = crypto.randomUUID();
    await repo.sendMessage(group.id, 'Lorem ipsum.', undefined, id);
    await repo.sendMessage(group.id, 'Lorem ipsum.', undefined, id);
    const reload = createDemoRepository();
    expect(await reload.getIdentity()).toEqual(state.identity);
    expect((await reload.messages(group.id)).filter((m) => m.id === id)).toHaveLength(1);
    expect((await reload.messages(group.id)).find((m) => m.id === id)?.senderName).toBe(
      state.identity.firstName,
    );
  });

  it('keeps new game data separate and read positions monotonic', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('player');
    const initial = await repo.load();
    const group = initial.conversations.find((c) => c.kind === 'group')!;
    expect(group.unread).toBeGreaterThan(0);
    const history = await repo.messages(group.id);
    await repo.markRead(group.id, history.at(-1)!.createdAt);
    await repo.markRead(group.id, history[0].createdAt);
    expect((await repo.load()).conversations.find((c) => c.id === group.id)?.unread).toBe(0);
    await repo.loginDemo('gm');
    const created = await repo.createGame('Nouvelle partie');
    const next = await repo.load(created.id);
    expect(next.characters).toHaveLength(0);
    expect(next.participants).toHaveLength(0);
    expect(next.conversations).toHaveLength(1);
    expect(await repo.messages(next.conversations[0].id)).toHaveLength(0);
  });
});
