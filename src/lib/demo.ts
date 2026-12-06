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

// Fictional development fixtures. This module is excluded from a configured production build.
const STATE_KEY = 'entracte.demo.v1';
const SESSION_KEY = 'entracte.demo.session';
const GAME_ID = '10000000-0000-4000-8000-000000000001';
const GM_ID = '20000000-0000-4000-8000-000000000000';
const lorem =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed vitae justo a neque tincidunt posuere. Integer ut sapien in lorem sollicitudin consectetur. Nulla facilisi. Aliquam erat volutpat.';
type DemoState = {
  games: Game[];
  participants: Participant[];
  characters: Character[];
  conversations: Conversation[];
  messages: Message[];
  reads: Record<string, string>;
};
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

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
  return {
    games: [{ id: GAME_ID, name: 'Édition de démonstration', createdAt: now() }],
    participants,
    characters,
    conversations,
    messages,
    reads: {},
  };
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
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch {
        /* Rebuild only malformed demo storage. */
      }
    }
    const state = initialState();
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    return state;
  }
  function update(fn: (state: DemoState) => void): void {
    const state = read();
    fn(state);
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch {
      throw new Error(
        'Le stockage de démonstration est plein. Supprimez quelques images ou réinitialisez les données locales.',
      );
    }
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
      (current.role !== 'gm' &&
        (!participant ||
          (conversation.kind === 'private' && conversation.participantId !== participant.id)))
    )
      throw new Error('Conversation inaccessible.');
    return conversation;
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
            (current.role === 'gm' || c.kind === 'group' || c.participantId === own?.id),
        )
        .map((c) => {
          const msgs = state.messages
            .filter((m) => m.conversationId === c.id)
            .sort(compareMessages);
          const last = msgs.at(-1);
          const through = state.reads[`${current.userId}/${c.id}`] || '';
          return {
            ...c,
            title:
              c.kind === 'group'
                ? 'Le groupe'
                : current.role === 'gm'
                  ? state.participants.find((p) => p.id === c.participantId)?.firstName || c.title
                  : 'Le maître du jeu',
            lastMessage: last?.body || (last?.attachments.length ? 'Photo' : ''),
            lastMessageAt: last?.createdAt || null,
            unread: msgs.filter((m) => m.senderId !== current.userId && m.createdAt > through)
              .length,
          };
        });
      return structuredClone({
        identity: current,
        games,
        game,
        participants,
        characters,
        conversations,
      });
    },
    async messages(conversationId, before) {
      authorizedConversation(conversationId);
      const cursor = before ? parseMessageCursor(before) : null;
      return read()
        .messages.filter(
          (m) =>
            m.conversationId === conversationId &&
            (!cursor ||
              m.createdAt < cursor.createdAt ||
              (m.createdAt === cursor.createdAt && cursor.id !== null && m.id < cursor.id)),
        )
        .sort(compareMessages)
        .slice(-MESSAGE_PAGE_SIZE);
    },
    async sendMessage(conversationId, body, file, id = uuid()) {
      authorizedConversation(conversationId);
      const current = requireIdentity();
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
      update((state) => {
        if (!state.messages.some((m) => m.id === id))
          state.messages.push({
            id,
            conversationId,
            senderId: current.userId,
            senderName: current.firstName,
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
      const game: Game = { id: uuid(), name: name.trim(), createdAt: now() };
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
    async saveCharacter(character) {
      requireGM();
      if (!character.name.trim()) throw new Error('Indiquez le nom du personnage.');
      update((state) => {
        const index = state.characters.findIndex((c) => c.id === character.id);
        if (index >= 0) state.characters[index] = structuredClone(character);
        else state.characters.push(structuredClone(character));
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
