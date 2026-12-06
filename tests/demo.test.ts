import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoRepository } from '../src/lib/demo';
import { defaultGameRules } from '../src/lib/rules';
import { freshCharacter } from '../src/lib/characters';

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
  it('upgrades saved v1 content once without restoring deleted or edited press fixtures', async () => {
    const gameId = '10000000-0000-4000-8000-000000000001';
    const otherGameId = '10000000-0000-4000-8000-000000000002';
    const userId = '20000000-0000-4000-8000-000000000001';
    const characterId = '30000000-0000-4000-8000-000000000001';
    const participantId = '40000000-0000-4000-8000-000000000001';
    const groupId = '50000000-0000-4000-8000-000000000000';
    const createdAt = '2026-01-01T12:00:00.000Z';
    const character = {
      id: characterId,
      gameId,
      name: 'FICHE PERSONNALISÉE',
      firstName: 'Ariane',
      sex: 'F',
      age: 41,
      portrait: 'data:image/jpeg;base64,private-local-image',
      accent: '#aabbcc',
      context: 'Contexte modifié par le MJ',
      dayOf: 'Chronologie conservée',
      relations: [
        { id: 'legacy-relation', name: 'Autre personnage', description: 'Lien personnalisé' },
      ],
      secrets: [{ id: 'legacy-secret', description: 'Secret sauvegardé' }],
      objectives: [{ id: 'legacy-objective', description: 'Objectif sauvegardé', points: 7 }],
    };
    const participant = {
      id: participantId,
      gameId,
      userId,
      firstName: 'Alice',
      characterId,
      active: true,
    };
    const namedMessage = {
      id: 'legacy-named-message',
      conversationId: groupId,
      senderId: userId,
      senderName: 'Alice',
      body: 'Message déjà enregistré',
      createdAt,
      attachments: [],
    };
    const anonymousMessage = {
      ...namedMessage,
      id: 'legacy-anonymous-message',
      body: 'Ancien message anonyme',
      isAnonymous: true,
      isOwn: false,
    };
    const legacy = {
      version: 1,
      games: [
        { id: gameId, name: 'Ma partie renommée', createdAt },
        { id: otherGameId, name: 'Autre partie conservée', createdAt },
      ],
      participants: [participant],
      characters: [character],
      conversations: [
        {
          id: groupId,
          gameId,
          kind: 'group',
          title: 'Mon groupe',
          participantId: null,
          lastMessage: '',
          lastMessageAt: null,
          unread: 0,
        },
        {
          id: 'legacy-other-group',
          gameId: otherGameId,
          kind: 'group',
          title: 'Autre groupe',
          participantId: null,
          lastMessage: '',
          lastMessageAt: null,
          unread: 0,
        },
      ],
      messages: [namedMessage, anonymousMessage],
      reads: { [`${userId}/${groupId}`]: createdAt },
    };
    const identity = { userId, role: 'player', firstName: 'Alice' };
    localStorage.setItem('entracte.demo.v1', JSON.stringify(legacy));
    sessionStorage.setItem('entracte.demo.session', JSON.stringify(identity));

    const repo = createDemoRepository();
    expect(await repo.getIdentity()).toEqual(identity);
    const player = await repo.load();
    expect(player.game?.name).toBe('Ma partie renommée');
    expect(player.characters).toEqual([{ ...character, roleDescription: '' }]);
    const history = await repo.messages(groupId);
    expect(history.find((message) => message.id === namedMessage.id)).toMatchObject({
      ...namedMessage,
      isOwn: true,
    });
    expect(history.find((message) => message.id === anonymousMessage.id)).toMatchObject({
      body: anonymousMessage.body,
      senderId: '',
      senderName: 'Anonyme',
      isAnonymous: true,
      isOwn: true,
    });
    const upgraded = JSON.parse(localStorage.getItem('entracte.demo.v1')!);
    expect(upgraded.version).toBe(2);
    expect(upgraded.games).toEqual(
      legacy.games.map((game) => ({ ...game, rules: defaultGameRules() })),
    );
    expect(upgraded.reads).toEqual(legacy.reads);
    expect(upgraded.characters.find((value: { id: string }) => value.id === characterId)).toEqual(
      character,
    );
    expect(
      upgraded.participants.find((value: { id: string }) => value.id === participantId),
    ).toEqual(participant);
    for (const id of [gameId, otherGameId]) {
      expect(
        upgraded.conversations.filter(
          (value: { gameId: string; kind: string }) =>
            value.gameId === id && value.kind === 'press',
        ),
      ).toHaveLength(1);
    }

    await repo.loginDemo('gm');
    const gm = await repo.load(gameId);
    const pressCharacters = gm.characters.filter((value) => value.isPress);
    expect(pressCharacters).toHaveLength(2);
    const deleted = pressCharacters[0];
    const retained = pressCharacters[1];
    const deletedParticipant = gm.participants.find((value) => value.characterId === deleted.id)!;
    const retainedParticipant = gm.participants.find((value) => value.characterId === retained.id)!;
    await repo.removeParticipant(deletedParticipant.id);
    await repo.deleteCharacter(deleted.id);
    await repo.saveCharacter({
      ...retained,
      isPress: false,
      context: 'Modification après migration',
    });
    await repo.accessCode(retainedParticipant.id, 'revoke');
    const savedAfterEdits = localStorage.getItem('entracte.demo.v1');

    for (let reload = 0; reload < 2; reload++) {
      const restored = await createDemoRepository().load(gameId);
      expect(restored.characters.some((value) => value.id === deleted.id)).toBe(false);
      expect(restored.participants.some((value) => value.id === deletedParticipant.id)).toBe(false);
      expect(restored.characters.find((value) => value.id === retained.id)).toMatchObject({
        isPress: false,
        context: 'Modification après migration',
      });
      expect(
        restored.participants.find((value) => value.id === retainedParticipant.id)?.active,
      ).toBe(false);
      expect(restored.characters.find((value) => value.id === characterId)).toEqual({
        ...character,
        roleDescription: '',
      });
      expect(localStorage.getItem('entracte.demo.v1')).toBe(savedAfterEdits);
    }
  });

  it('uses the same template for eleven profiles while showing only the player’s sheet', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const gm = await repo.load();
    expect(gm.characters).toHaveLength(11);
    expect(gm.participants).toHaveLength(11);
    expect(gm.characters.filter((character) => character.isPress)).toHaveLength(2);
    expect(gm.characters.every((character) => character.roleDescription === '')).toBe(true);
    expect(gm.conversations).toHaveLength(12);
    await repo.loginDemo('player', gm.participants[3].id);
    const player = await repo.load();
    expect(player.characters.map((c) => c.id)).toEqual([gm.participants[3].characterId]);
    expect(player.conversations).toHaveLength(3);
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

  it('persists multiline roles, preserves omitted values and supports explicit clearing', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const initial = await repo.load();
    const original = initial.characters[0];
    const roleDescription = '  Responsable du journal\nAncien photographe.  ';
    await repo.saveCharacter({ ...original, roleDescription });
    const reloaded = (await createDemoRepository().load()).characters.find(
      (character) => character.id === original.id,
    )!;
    expect(reloaded).toEqual({ ...original, roleDescription });
    const legacyPayload = { ...original, name: 'FICHE RENOMMÉE' };
    delete legacyPayload.roleDescription;
    await repo.saveCharacter(legacyPayload);
    expect(
      (await repo.load()).characters.find((character) => character.id === original.id),
    ).toEqual({ ...legacyPayload, roleDescription });
    const unicodeRole = '🎃'.repeat(2000);
    await repo.saveCharacter({ ...original, roleDescription: unicodeRole });
    await expect(
      repo.saveCharacter({ ...original, roleDescription: '🎃'.repeat(2001) }),
    ).rejects.toThrow('2 000');
    await expect(
      repo.saveCharacter({ ...original, roleDescription: 42 as unknown as string }),
    ).rejects.toThrow('texte');
    expect(
      (await repo.load()).characters.find((character) => character.id === original.id)
        ?.roleDescription,
    ).toBe(unicodeRole);
    await repo.saveCharacter({ ...original, roleDescription: '' });
    expect(
      (await createDemoRepository().load()).characters.find(
        (character) => character.id === original.id,
      )?.roleDescription,
    ).toBe('');
    const fresh = freshCharacter(initial.game!.id);
    expect(fresh.roleDescription).toBe('');
    await repo.saveCharacter({ ...fresh, name: 'NOUVEAU PERSONNAGE' });
    expect(
      (await repo.load()).characters.find((character) => character.id === fresh.id)
        ?.roleDescription,
    ).toBe('');
  });

  it('keeps role editing GM-only and does not change player names used in chat', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const initial = await repo.load();
    const participant = initial.participants[0];
    const original = initial.characters.find(
      (character) => character.id === participant.characterId,
    )!;
    await repo.saveCharacter({ ...original, roleDescription: 'Un rôle libre distinct du prénom' });
    expect((await repo.load()).participants.find((entry) => entry.id === participant.id)).toEqual(
      participant,
    );
    await repo.loginDemo('player', participant.id);
    const player = await repo.load();
    expect(player.identity.firstName).toBe(participant.firstName);
    expect(player.characters[0].roleDescription).toBe('Un rôle libre distinct du prénom');
    await expect(
      repo.saveCharacter({ ...player.characters[0], roleDescription: 'Modification interdite' }),
    ).rejects.toThrow('réservé');
    const group = player.conversations.find((conversation) => conversation.kind === 'group')!;
    const messageId = crypto.randomUUID();
    await repo.sendMessage(group.id, 'Bonjour', undefined, messageId);
    expect(
      (await repo.messages(group.id)).find((message) => message.id === messageId)?.senderName,
    ).toBe(participant.firstName);
  });

  it('adds defaults to legacy v2 games while preserving existing and deliberately empty rules', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const initial = await repo.load();
    const customized = await repo.createGame('Règles personnalisées');
    const empty = await repo.createGame('Sans sections');
    const customRules = [{ id: 'own-rule', title: 'Notre règle', content: 'Contenu conservé' }];
    await repo.saveGameRules(customized.id, customRules);
    await repo.saveGameRules(empty.id, []);
    const stored = JSON.parse(localStorage.getItem('entracte.demo.v1')!);
    delete stored.games.find((game: { id: string }) => game.id === initial.game!.id).rules;
    localStorage.setItem('entracte.demo.v1', JSON.stringify(stored));

    const reload = createDemoRepository();
    expect((await reload.load(initial.game!.id)).game?.rules).toEqual(defaultGameRules());
    expect((await reload.load(customized.id)).game?.rules).toEqual(customRules);
    expect((await reload.load(empty.id)).game?.rules).toEqual([]);
    expect(JSON.parse(localStorage.getItem('entracte.demo.v1')!)).toEqual({
      ...stored,
      games: stored.games.map((game: { id: string }) =>
        game.id === initial.game!.id ? { ...game, rules: defaultGameRules() } : game,
      ),
    });
  });

  it('lets the GM save isolated rules, notifies readers and denies player edits', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const initial = await repo.load();
    const other = await repo.createGame('Autre partie');
    expect(other.rules).toEqual(defaultGameRules());
    const onChange = vi.fn();
    const unsubscribe = repo.subscribe(initial.game!.id, onChange, () => {});
    try {
      const input = [{ id: 'pitch', title: '  Le pitch  ', content: 'Texte commun aux joueurs' }];
      await repo.saveGameRules(initial.game!.id, input);
      expect(onChange).toHaveBeenCalledOnce();
      input[0].content = 'Unpublished draft';
      expect((await repo.load(initial.game!.id)).game?.rules).toEqual([
        { id: 'pitch', title: 'Le pitch', content: 'Texte commun aux joueurs' },
      ]);
      expect((await repo.load(other.id)).game?.rules).toEqual(defaultGameRules());
      await expect(
        repo.saveGameRules(initial.game!.id, [{ id: 'bad', title: '', content: '' }]),
      ).rejects.toThrow();
      await expect(repo.saveGameRules('missing-game', [])).rejects.toThrow('introuvable');
      expect(onChange).toHaveBeenCalledOnce();
      await repo.loginDemo('player', initial.participants[0].id);
      expect((await repo.load()).game?.rules?.[0].content).toBe('Texte commun aux joueurs');
      await expect(repo.saveGameRules(initial.game!.id, [])).rejects.toThrow('réservé');
      await expect(repo.saveGameRules(other.id, [])).rejects.toThrow('réservé');
      expect((await repo.load(other.id)).game?.id).toBe(initial.game!.id);
      await repo.loginDemo('gm');
      await repo.saveGameRules(initial.game!.id, []);
      expect((await createDemoRepository().load(initial.game!.id)).game?.rules).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('rejects a stale rules draft without changing a newer saved version', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const original = (await repo.load()).game!;
    const latest = [
      { id: 'pitch', title: 'Pitch actualisé', content: 'Nouvelle version' },
      { id: 'custom', title: 'Ajout', content: 'À conserver' },
    ];
    await repo.saveGameRules(original.id, latest, original.rules);
    const stored = localStorage.getItem('entracte.demo.v1');
    const otherTab = createDemoRepository();
    await expect(otherTab.saveGameRules(original.id, [], original.rules)).rejects.toThrow(
      'ont changé',
    );
    await expect(otherTab.saveGameRules(original.id, [], [...latest].reverse())).rejects.toThrow(
      'ont changé',
    );
    expect((await otherTab.load(original.id)).game?.rules).toEqual(latest);
    expect(localStorage.getItem('entracte.demo.v1')).toBe(stored);
    await otherTab.saveGameRules(original.id, [], latest);
    expect((await repo.load(original.id)).game?.rules).toEqual([]);
    await expect(repo.saveGameRules(original.id, latest, latest)).rejects.toThrow('ont changé');
  });

  it('compares saved rules structurally without trimming the expected snapshot', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const game = (await repo.load()).game!;
    const stored = JSON.parse(localStorage.getItem('entracte.demo.v1')!);
    stored.games.find((entry: { id: string }) => entry.id === game.id).rules = [
      { content: '  Contenu sauvegardé\n', title: ' Titre externe ', id: 'external' },
    ];
    localStorage.setItem('entracte.demo.v1', JSON.stringify(stored));
    const expected = [
      { id: 'external', title: ' Titre externe ', content: '  Contenu sauvegardé\n' },
    ];
    expect((await repo.load(game.id)).game?.rules).toEqual(expected);
    await expect(
      repo.saveGameRules(game.id, [], [{ ...expected[0], title: 'Titre externe' }]),
    ).rejects.toThrow('ont changé');
    await repo.saveGameRules(game.id, [{ ...expected[0], content: 'Modification' }], expected);
    expect((await repo.load(game.id)).game?.rules).toEqual([
      { id: 'external', title: 'Titre externe', content: 'Modification' },
    ]);
  });

  it('keeps anonymous group authors private while recognizing own messages and retries', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const fixtures = await repo.load();
    await repo.loginDemo('player', fixtures.participants[0].id);
    const own = await repo.load();
    const group = own.conversations.find((conversation) => conversation.kind === 'group')!;
    const id = crypto.randomUUID();
    await repo.sendMessage(group.id, 'Message anonyme', undefined, id, { anonymous: true });
    await repo.sendMessage(group.id, 'Message anonyme', undefined, id, { anonymous: true });
    const ownMessages = (await repo.messages(group.id)).filter((message) => message.id === id);
    expect(ownMessages).toHaveLength(1);
    expect(ownMessages[0]).toMatchObject({
      senderId: '',
      senderName: 'Anonyme',
      isOwn: true,
      isAnonymous: true,
    });
    await repo.loginDemo('player', fixtures.participants[1].id);
    const received = (await repo.messages(group.id)).find((message) => message.id === id)!;
    expect(received).toMatchObject({
      senderId: '',
      senderName: 'Anonyme',
      isOwn: false,
      isAnonymous: true,
    });
    expect(JSON.stringify(received)).not.toContain(own.identity.userId);
    await expect(
      repo.sendMessage(group.id, 'Reprise interdite', undefined, id, { anonymous: true }),
    ).rejects.toThrow();
  });

  it('shows press submissions only to their author and currently assigned press characters', async () => {
    const repo = createDemoRepository();
    await repo.loginDemo('gm');
    const fixtures = await repo.load();
    const pressCharacters = fixtures.characters.filter((character) => character.isPress);
    const pressPeople = fixtures.participants.filter((participant) =>
      pressCharacters.some((character) => character.id === participant.characterId),
    );
    expect(pressPeople).toHaveLength(2);
    await repo.loginDemo('player', fixtures.participants[0].id);
    const press = (await repo.load()).conversations.find(
      (conversation) => conversation.kind === 'press',
    )!;
    const id = crypto.randomUUID();
    await repo.sendMessage(press.id, 'Information pour la presse', undefined, id, {
      anonymous: false,
    });
    expect((await repo.messages(press.id))[0]).toMatchObject({
      isAnonymous: true,
      isOwn: true,
      senderId: '',
      senderName: 'Anonyme',
    });
    await repo.loginDemo('player', fixtures.participants[1].id);
    expect(await repo.messages(press.id)).toHaveLength(0);
    expect(
      (await repo.load()).conversations.find((conversation) => conversation.id === press.id),
    ).toMatchObject({ lastMessage: '', unread: 0 });
    for (const participant of pressPeople) {
      await repo.loginDemo('player', participant.id);
      expect((await repo.messages(press.id)).map((message) => message.id)).toEqual([id]);
      expect(
        (await repo.load()).conversations.find((conversation) => conversation.id === press.id)
          ?.unread,
      ).toBe(1);
      await expect(repo.sendMessage(press.id, 'Réponse de la presse')).rejects.toThrow();
    }
    await repo.loginDemo('gm');
    expect(
      (await repo.load()).conversations.some((conversation) => conversation.kind === 'press'),
    ).toBe(false);
    await expect(repo.messages(press.id)).rejects.toThrow();
    await expect(repo.sendMessage(press.id, 'Interdit')).rejects.toThrow();
    await repo.saveCharacter({ ...pressCharacters[0], isPress: false });
    await repo.loginDemo('player', pressPeople[0].id);
    expect(await repo.messages(press.id)).toHaveLength(0);
  });
});
