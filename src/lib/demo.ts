import type {
  Attachment,
  Character,
  Conversation,
  Game,
  Identity,
  Message,
  Participant,
  Repository,
  Role,
  Snapshot,
} from './types';
import { compressImage, imageDataUrl } from './images';
import { AccessExpiredError } from './errors';
import { compareMessages, MESSAGE_PAGE_SIZE, parseMessageCursor } from './messages';
import { defaultGameRules, gameRules, normalizeGameRules, validateStoredGameRules } from './rules';
import { validateRoleDescription } from './characters';

// Fictional development fixtures. This module is excluded from a configured production build.
const STATE_KEY = 'entracte.demo.v1';
const SESSION_KEY = 'entracte.demo.session';
const GAME_ID = '10000000-0000-4000-8000-000000000001';
const GM_ID = '20000000-0000-4000-8000-000000000000';
const lorem =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed vitae justo a neque tincidunt posuere. Integer ut sapien in lorem sollicitudin consectetur. Nulla facilisi. Aliquam erat volutpat.';
type DemoState = {
  version: number;
  games: Game[];
  participants: Participant[];
  characters: Character[];
  conversations: Conversation[];
  messages: Message[];
  authors: Record<string, string>;
  reads: Record<string, string>;
};
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

function addPressFixtures(state: DemoState) {
  if (!state.games.some((game) => game.id === GAME_ID)) return;
  for (let index = 0; index < 2; index++) {
    const suffix = String(index + 10).padStart(12, '0');
    const characterId = `30000000-0000-4000-8000-${suffix}`;
    const participantId = `40000000-0000-4000-8000-${suffix}`;
    if (!state.characters.some((character) => character.id === characterId)) {
      state.characters.push({
        id: characterId,
        gameId: GAME_ID,
        name: `PRESS 0${index + 1}`,
        firstName: 'PRESS',
        roleDescription: '',
        sex: 'X',
        age: 32 + index,
        portrait: `${import.meta.env.BASE_URL}portraits/0${index + 1}.jpg`,
        accent: '#e8812e',
        isPress: true,
        context: `${lorem}\n\n${lorem}`,
        dayOf: lorem,
        relations: ['SEO YUN', 'MIN JAE'].map((name) => ({
          id: uuid(),
          name,
          description: lorem,
        })),
        secrets: [{ id: uuid(), description: lorem }],
        objectives: [{ id: uuid(), description: lorem, points: 1 }],
      });
    }
    if (!state.participants.some((participant) => participant.id === participantId)) {
      state.participants.push({
        id: participantId,
        gameId: GAME_ID,
        userId: `20000000-0000-4000-8000-${suffix}`,
        firstName: `Presse ${index + 1}`,
        characterId,
        active: true,
      });
    }
    if (!state.conversations.some((conversation) => conversation.participantId === participantId)) {
      state.conversations.push({
        id: `50000000-0000-4000-8000-${suffix}`,
        gameId: GAME_ID,
        kind: 'private',
        title: `Presse ${index + 1}`,
        participantId,
        lastMessage: '',
        lastMessageAt: null,
        unread: 0,
      });
    }
  }
}

function pressConversation(gameId: string): Conversation {
  return {
    id: uuid(),
    gameId,
    kind: 'press',
    title: 'La presse',
    participantId: null,
    lastMessage: '',
    lastMessageAt: null,
    unread: 0,
  };
}

function upgradeState(state: DemoState): boolean {
  let changed = false;
  for (const game of state.games) {
    if (game.rules === undefined) {
      game.rules = defaultGameRules();
      changed = true;
    }
  }
  if (state.version >= 2) return changed;
  state.authors ??= {};
  for (const message of state.messages) {
    if (message.senderId) state.authors[message.id] ??= message.senderId;
    if (message.isAnonymous) {
      message.senderId = '';
      message.senderName = 'Anonyme';
    }
    delete message.isOwn;
  }
  addPressFixtures(state);
  for (const game of state.games) {
    if (!state.conversations.some((item) => item.gameId === game.id && item.kind === 'press')) {
      state.conversations.push(pressConversation(game.id));
    }
  }
  state.version = 2;
  return true;
}

function initialState(): DemoState {
  const names = [
    'SEO YUN',
    'MIN JAE',
    'HANA KIM',
    'JI WON',
    'YUNA PARK',
    'TAE RIN',
    'SOO AH',
    'JUN SEO',
    'NA RI',
  ];
  const firstNames = [
    'Camille',
    'Alex',
    'Léa',
    'Thomas',
    'Manon',
    'Hugo',
    'Chloé',
    'Lucas',
    'Emma',
  ];
  const colors = [
    '#e8812e',
    '#edb9a2',
    '#b9c9de',
    '#e3b7c8',
    '#d2c7ee',
    '#d5d8aa',
    '#b6d7ce',
    '#e7bf8f',
    '#c3c6d9',
  ];
  const characters: Character[] = names.map((name, i) => ({
    id: `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    gameId: GAME_ID,
    name,
    firstName: name.split(' ')[0],
    roleDescription: '',
    sex: 'X',
    age: 23 + i,
    portrait: `${import.meta.env.BASE_URL}portraits/${String(i + 1).padStart(2, '0')}.jpg`,
    accent: colors[i],
    context: `${lorem}\n\n${lorem}`,
    dayOf: lorem,
    relations: [1, 2, 3].map((n) => ({
      id: uuid(),
      name: names[(i + n) % names.length],
      description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer vitae metus.',
    })),
    secrets: [1, 2, 3].map(() => ({
      id: uuid(),
      description:
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Vivamus pretium lacus vel arcu.',
    })),
    objectives: [1, 2, 3].map((points) => ({
      id: uuid(),
      description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
      points,
    })),
  }));
  const participants: Participant[] = firstNames.map((firstName, i) => ({
    id: `40000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    gameId: GAME_ID,
    userId: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    firstName,
    characterId: characters[i].id,
    active: true,
  }));
  const conversations: Conversation[] = [
    {
      id: '50000000-0000-4000-8000-000000000000',
      gameId: GAME_ID,
      kind: 'group',
      title: 'Le groupe',
      participantId: null,
      lastMessage: '',
      lastMessageAt: null,
      unread: 0,
    },
    ...participants.map((p, i): Conversation => ({
      id: `50000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      gameId: GAME_ID,
      kind: 'private',
      title: p.firstName,
      participantId: p.id,
      lastMessage: '',
      lastMessageAt: null,
      unread: 0,
    })),
  ];
  const messages: Message[] = conversations.flatMap((c, i) => [
    {
      id: uuid(),
      conversationId: c.id,
      senderId: GM_ID,
      senderName: 'Maître du jeu',
      body: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
      createdAt: new Date(Date.now() - 5400000 + i * 1000).toISOString(),
      attachments: [],
    },
  ]);
  messages.push({
    id: uuid(),
    conversationId: conversations[0].id,
    senderId: participants[1].userId,
    senderName: participants[1].firstName,
    body: 'Lorem ipsum dolor sit amet !',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    attachments: [],
  });
  const state: DemoState = {
    version: 1,
    games: [{ id: GAME_ID, name: 'Édition de démonstration', createdAt: now() }],
    participants,
    characters,
    conversations,
    messages,
    authors: {},
    reads: {},
  };
  upgradeState(state);
  return state;
}

export function createDemoRepository(): Repository {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(STATE_KEY) : null;
  const subscribers = new Set<() => void>();
  const emit = () => subscribers.forEach((cb) => cb());
  channel?.addEventListener('message', emit);
  window.addEventListener('storage', (event) => {
    if (event.key === STATE_KEY) emit();
  });
  function read(): DemoState {
    const raw = localStorage.getItem(STATE_KEY);
    let stored: DemoState | undefined;
    if (raw) {
      try {
        stored = JSON.parse(raw);
      } catch {
        /* Rebuild only malformed demo storage. */
      }
    }
    if (stored) {
      if (upgradeState(stored)) persist(stored);
      return stored;
    }
    const state = initialState();
    persist(state);
    return state;
  }
  function persist(state: DemoState) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch {
      throw new Error(
        'Le stockage de démonstration est plein. Supprimez quelques images ou réinitialisez les données locales.',
      );
    }
  }
  function update(fn: (state: DemoState) => void): void {
    const state = read();
    fn(state);
    persist(state);
    channel?.postMessage('changed');
    emit();
  }
  function identity(): Identity | null {
    try {
      const current: Identity | null = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (current?.role === 'player') {
        const participant = read().participants.find(
          (p) => p.userId === current.userId && p.active,
        );
        return participant ? { ...current, firstName: participant.firstName } : null;
      }
      return current;
    } catch {
      return null;
    }
  }
  function requireIdentity(): Identity {
    const current = identity();
    if (!current) throw new AccessExpiredError();
    return current;
  }
  function requireGM(): Identity {
    const current = requireIdentity();
    if (current.role !== 'gm') throw new Error('Cet espace est réservé au maître du jeu.');
    return current;
  }
  function authorizedConversation(id: string): Conversation {
    const current = requireIdentity();
    const state = read();
    const conversation = state.conversations.find((c) => c.id === id);
    const participant = state.participants.find(
      (p) => p.userId === current.userId && p.active && p.gameId === conversation?.gameId,
    );
    if (
      !conversation ||
      (conversation.kind === 'press' && current.role === 'gm') ||
      (current.role !== 'gm' &&
        (!participant ||
          (conversation.kind === 'private' && conversation.participantId !== participant.id)))
    )
      throw new Error('Conversation inaccessible.');
    return conversation;
  }
  function authorId(state: DemoState, message: Message): string {
    return state.authors[message.id] || message.senderId;
  }
  function receivesPress(state: DemoState, conversation: Conversation, current: Identity) {
    const participant = state.participants.find(
      (item) =>
        item.userId === current.userId && item.active && item.gameId === conversation.gameId,
    );
    return state.characters.some(
      (item) =>
        item.id === participant?.characterId &&
        item.gameId === conversation.gameId &&
        item.isPress === true,
    );
  }
  function visibleMessages(state: DemoState, conversation: Conversation, current: Identity) {
    const isPress = receivesPress(state, conversation, current);
    return state.messages.filter(
      (message) =>
        message.conversationId === conversation.id &&
        (conversation.kind !== 'press' || isPress || authorId(state, message) === current.userId),
    );
  }
  function publicMessage(state: DemoState, message: Message, current: Identity): Message {
    return {
      ...message,
      senderId: message.isAnonymous ? '' : message.senderId,
      senderName: message.isAnonymous ? 'Anonyme' : message.senderName,
      isAnonymous: message.isAnonymous === true,
      isOwn: authorId(state, message) === current.userId,
    };
  }
  return {
    mode: 'demo',
    async getIdentity() {
      return identity();
    },
    async loginCode() {
      throw new Error(
        'En démonstration, utilisez les accès Joueur ou Maître du jeu. Aucun code réel n’est vérifié.',
      );
    },
    async loginGM() {
      throw new Error('Utilisez l’accès Maître du jeu de la démonstration.');
    },
    async loginDemo(role: Role, participantId?: string) {
      const p = read().participants.find(
        (p) => p.active && (!participantId || p.id === participantId),
      );
      if (role === 'player' && !p)
        throw new Error('Aucun participant actif dans la démonstration.');
      const current: Identity =
        role === 'gm'
          ? { userId: GM_ID, role: 'gm', firstName: 'Maître du jeu' }
          : { userId: p!.userId, role: 'player', firstName: p!.firstName };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(current));
    },
    async logout() {
      sessionStorage.removeItem(SESSION_KEY);
    },
    async load(gameId?: string): Promise<Snapshot> {
      const current = requireIdentity();
      const state = read();
      const own = state.participants.find((p) => p.userId === current.userId && p.active);
      const games =
        current.role === 'gm' ? state.games : state.games.filter((g) => g.id === own?.gameId);
      const game = games.find((g) => g.id === gameId) || games[0] || null;
      const participants = state.participants.filter(
        (p) => p.gameId === game?.id && (current.role === 'gm' || p.userId === current.userId),
      );
      const characters = state.characters.filter(
        (c) => c.gameId === game?.id && (current.role === 'gm' || c.id === own?.characterId),
      );
      const conversations = state.conversations
        .filter(
          (c) =>
            c.gameId === game?.id &&
            (current.role === 'gm'
              ? c.kind !== 'press'
              : c.kind === 'group' || c.kind === 'press' || c.participantId === own?.id),
        )
        .map((c) => {
          const msgs = visibleMessages(state, c, current).sort(compareMessages);
          const last = msgs.at(-1);
          const through = state.reads[`${current.userId}/${c.id}`] || '';
          return {
            ...c,
            title:
              c.kind === 'press'
                ? 'La presse'
                : c.kind === 'group'
                  ? 'Le groupe'
                  : current.role === 'gm'
                    ? state.participants.find((p) => p.id === c.participantId)?.firstName || c.title
                    : 'Le maître du jeu',
            lastMessage: last?.body || (last?.attachments.length ? 'Photo' : ''),
            lastMessageAt: last?.createdAt || null,
            unread: msgs.filter(
              (m) => authorId(state, m) !== current.userId && m.createdAt > through,
            ).length,
          };
        });
      return structuredClone({
        identity: current,
        games,
        game,
        participants,
        characters: characters.map((character) => ({
          ...character,
          roleDescription: character.roleDescription ?? '',
        })),
        conversations,
      });
    },
    async messages(conversationId, before) {
      const conversation = authorizedConversation(conversationId);
      const current = requireIdentity();
      const state = read();
      const cursor = before ? parseMessageCursor(before) : null;
      const messages = visibleMessages(state, conversation, current)
        .filter(
          (m) =>
            !cursor ||
            m.createdAt < cursor.createdAt ||
            (m.createdAt === cursor.createdAt && cursor.id !== null && m.id < cursor.id),
        )
        .sort(compareMessages)
        .slice(-MESSAGE_PAGE_SIZE)
        .map((message) => publicMessage(state, message, current));
      return structuredClone(messages);
    },
    async sendMessage(conversationId, body, file, id = uuid(), options) {
      const conversation = authorizedConversation(conversationId);
      const current = requireIdentity();
      if (conversation.kind === 'press' && receivesPress(read(), conversation, current))
        throw new Error('La boîte de réception de la presse est en lecture seule.');
      if (conversation.kind === 'private' && options?.anonymous)
        throw new Error('Les échanges privés avec le maître du jeu ne sont pas anonymes.');
      const anonymous = conversation.kind === 'press' || options?.anonymous === true;
      if (!body.trim() && !file) throw new Error('Écrivez un message ou choisissez une image.');
      if (body.length > 10000) throw new Error('Le message est limité à 10 000 caractères.');
      let attachments: Attachment[] = [];
      if (file) {
        const compressed = await compressImage(file);
        const url = await imageDataUrl(compressed);
        attachments = [
          {
            id: uuid(),
            path: url,
            url,
            name: compressed.name,
            mimeType: compressed.type,
            size: compressed.size,
          },
        ];
      }
      authorizedConversation(conversationId);
      if (requireIdentity().userId !== current.userId) throw new AccessExpiredError();
      update((state) => {
        if (conversation.kind === 'press' && receivesPress(state, conversation, current))
          throw new Error('La boîte de réception de la presse est en lecture seule.');
        const existing = state.messages.find((message) => message.id === id);
        if (existing) {
          if (
            existing.conversationId !== conversationId ||
            authorId(state, existing) !== current.userId
          )
            throw new Error('Ce message ne peut pas être envoyé avec cet identifiant.');
          return;
        }
        state.authors[id] = current.userId;
        state.messages.push({
          id,
          conversationId,
          senderId: anonymous ? '' : current.userId,
          senderName: anonymous ? 'Anonyme' : current.firstName,
          isAnonymous: anonymous,
          body: body.trim(),
          createdAt: now(),
          attachments,
        });
      });
    },
    async markRead(conversationId, through) {
      authorizedConversation(conversationId);
      const current = requireIdentity();
      const key = `${current.userId}/${conversationId}`;
      if ((read().reads[key] || '') >= through) return;
      update((state) => {
        state.reads[key] = through;
      });
    },
    subscribe(_gameId, onChange, onState) {
      subscribers.add(onChange);
      const online = () => {
        onState(navigator.onLine ? 'connected' : 'offline');
        onChange();
      };
      window.addEventListener('online', online);
      window.addEventListener('offline', online);
      onState(navigator.onLine ? 'connected' : 'offline');
      return () => {
        subscribers.delete(onChange);
        window.removeEventListener('online', online);
        window.removeEventListener('offline', online);
      };
    },
    async createGame(name) {
      requireGM();
      if (!name.trim()) throw new Error('Indiquez le nom de la partie.');
      const game: Game = {
        id: uuid(),
        name: name.trim(),
        createdAt: now(),
        rules: defaultGameRules(),
      };
      update((state) => {
        state.games.push(game);
        state.conversations.push({
          id: uuid(),
          gameId: game.id,
          kind: 'group',
          title: 'Le groupe',
          participantId: null,
          lastMessage: '',
          lastMessageAt: null,
          unread: 0,
        });
        state.conversations.push(pressConversation(game.id));
      });
      return game;
    },
    async renameGame(id, name) {
      requireGM();
      if (!name.trim()) throw new Error('Indiquez le nom de la partie.');
      update((state) => {
        const game = state.games.find((g) => g.id === id);
        if (game) game.name = name.trim();
      });
    },
    async saveGameRules(gameId, sections, expectedSections) {
      if (requireGM().userId !== GM_ID) throw new Error('Cette partie ne vous appartient pas.');
      const normalized = normalizeGameRules(sections);
      update((state) => {
        const game = state.games.find((entry) => entry.id === gameId);
        if (!game) throw new Error('Cette partie est introuvable.');
        if (
          expectedSections !== undefined &&
          JSON.stringify(validateStoredGameRules(gameRules(game))) !==
            JSON.stringify(validateStoredGameRules(expectedSections))
        )
          throw new Error(
            'Les règles ont changé depuis le début de votre modification. Rechargez-les avant de réessayer.',
          );
        game.rules = normalized;
      });
    },
    async saveCharacter(character) {
      requireGM();
      if (!character.name.trim()) throw new Error('Indiquez le nom du personnage.');
      if (character.roleDescription !== undefined)
        validateRoleDescription(character.roleDescription);
      update((state) => {
        const index = state.characters.findIndex((c) => c.id === character.id);
        const saved = structuredClone({
          ...character,
          roleDescription:
            character.roleDescription ?? state.characters[index]?.roleDescription ?? '',
        });
        if (index >= 0) state.characters[index] = saved;
        else state.characters.push(saved);
      });
    },
    async deleteCharacter(id) {
      requireGM();
      update((state) => {
        state.characters = state.characters.filter((c) => c.id !== id);
        state.participants.forEach((p) => {
          if (p.characterId === id) p.characterId = null;
        });
      });
    },
    async uploadPortrait(_gameId, _characterId, file) {
      requireGM();
      return imageDataUrl(await compressImage(file));
    },
    async saveParticipant(gameId, data) {
      requireGM();
      if (!data.firstName.trim()) throw new Error('Indiquez le prénom du participant.');
      const id = data.id || uuid();
      update((state) => {
        if (
          data.characterId &&
          !state.characters.some((c) => c.id === data.characterId && c.gameId === gameId)
        )
          throw new Error('Ce personnage ne fait pas partie de cette partie.');
        if (
          data.characterId &&
          state.participants.some(
            (p) => p.gameId === gameId && p.id !== id && p.characterId === data.characterId,
          )
        )
          throw new Error('Ce personnage est déjà attribué.');
        const existing = state.participants.find((p) => p.id === id);
        if (existing) {
          existing.firstName = data.firstName.trim();
          existing.characterId = data.characterId;
        } else {
          state.participants.push({
            id,
            gameId,
            userId: uuid(),
            firstName: data.firstName.trim(),
            characterId: data.characterId,
            active: true,
          });
          state.conversations.push({
            id: uuid(),
            gameId,
            kind: 'private',
            title: data.firstName.trim(),
            participantId: id,
            lastMessage: '',
            lastMessageAt: null,
            unread: 0,
          });
        }
      });
      return data.id ? {} : { code: `DEMO-${uuid().slice(0, 8).toUpperCase()}` };
    },
    async removeParticipant(id) {
      requireGM();
      update((state) => {
        const convIds = state.conversations.filter((c) => c.participantId === id).map((c) => c.id);
        state.participants = state.participants.filter((p) => p.id !== id);
        state.conversations = state.conversations.filter((c) => c.participantId !== id);
        state.messages.forEach((message) => {
          if (convIds.includes(message.conversationId)) delete state.authors[message.id];
        });
        state.messages = state.messages.filter((m) => !convIds.includes(m.conversationId));
      });
    },
    async accessCode(id, action) {
      requireGM();
      update((state) => {
        const participant = state.participants.find((p) => p.id === id);
        if (participant) participant.active = action !== 'revoke';
      });
      return action === 'regenerate' ? `DEMO-${uuid().slice(0, 8).toUpperCase()}` : null;
    },
  };
}
