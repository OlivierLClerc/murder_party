import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Attachment,
  Character,
  ConnectionState,
  Conversation,
  Game,
  Identity,
  Message,
  Participant,
  Repository,
  Snapshot,
} from './types';
import { compressImage } from './images';
import { AccessExpiredError } from './errors';
import { MESSAGE_PAGE_SIZE, parseMessageCursor } from './messages';
import { defaultGameRules, normalizeGameRules, validateStoredGameRules } from './rules';
import { validateRoleDescription } from './characters';

type Row = Record<string, any>;
type Result<T> = { data: T; error: { message: string; code?: string } | null };
function value<T>(result: Result<T>): T {
  if (result.error) {
    if (result.error.code === '42501') throw new Error('Cet accès n’est pas autorisé.');
    if (result.error.code === '23505')
      throw new Error('Cet élément existe déjà ou ce personnage est déjà attribué.');
    throw new Error(result.error.message);
  }
  return result.data;
}
const gameFrom = (r: Row): Game => ({
  id: r.id,
  name: r.name,
  createdAt: r.created_at,
  rules: r.rules == null ? defaultGameRules() : validateStoredGameRules(r.rules),
});
const participantFrom = (r: Row): Participant => ({
  id: r.id,
  gameId: r.game_id,
  userId: r.user_id,
  firstName: r.first_name,
  characterId: r.character_id,
  active: r.active,
});
const conversationFrom = (r: Row): Conversation => ({
  id: r.id,
  gameId: r.game_id,
  kind: r.kind,
  participantId: r.participant_id,
  title: r.title,
  lastMessage: r.last_message || '',
  lastMessageAt: r.last_message_at,
  unread: Number(r.unread || 0),
});
const byPosition = (a: Row, b: Row) => a.position - b.position;

export function createSupabaseRepository(url: string, key: string): Repository {
  // The publishable/anon key is public by design. RLS is the security boundary.
  const client: SupabaseClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'entracte.auth',
    },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  const signedUrls = new Map<string, { url: string; expires: number }>();
  const portraitPaths = new Map<string, string>();
  const reads = new Map<string, string>();
  let cacheOwner: string | null = null;
  function clearDataCaches() {
    signedUrls.clear();
    portraitPaths.clear();
    reads.clear();
  }
  function bindCacheOwner(userId: string | null) {
    if (userId !== cacheOwner) {
      clearDataCaches();
      cacheOwner = userId;
    }
  }

  async function signedUrl(bucket: string, path: string): Promise<string> {
    const cacheKey = `${bucket}/${path}`;
    const cached = signedUrls.get(cacheKey);
    if (cached && cached.expires > Date.now() + 30000) return cached.url;
    const data = value(await client.storage.from(bucket).createSignedUrl(path, 300));
    if (!data) throw new Error('Impossible de charger cette image.');
    signedUrls.set(cacheKey, { url: data.signedUrl, expires: Date.now() + 300000 });
    return data.signedUrl;
  }
  async function portraitUrl(path: string): Promise<string> {
    if (!path) return '';
    let display: string;
    if (/^placeholder:\d{2}$/.test(path))
      display = `${import.meta.env.BASE_URL}portraits/${path.slice(-2)}.jpg`;
    else display = await signedUrl('portraits', path);
    portraitPaths.set(display, path);
    return display;
  }
  async function characterFrom(r: Row): Promise<Character> {
    return {
      id: r.id,
      gameId: r.game_id,
      name: r.name,
      firstName: r.first_name,
      roleDescription: r.role_description ?? '',
      sex: r.sex,
      age: r.age,
      portrait: await portraitUrl(r.portrait || ''),
      accent: r.accent,
      isPress: Boolean(r.is_press),
      context: r.context,
      dayOf: r.day_of,
      relations: (r.character_relations || [])
        .sort(byPosition)
        .map((child: Row) => ({ id: child.id, name: child.name, description: child.description })),
      secrets: (r.character_secrets || [])
        .sort(byPosition)
        .map((child: Row) => ({ id: child.id, description: child.description })),
      objectives: (r.character_objectives || []).sort(byPosition).map((child: Row) => ({
        id: child.id,
        description: child.description,
        points: child.points,
      })),
    };
  }
  async function attachmentFrom(r: Row): Promise<Attachment> {
    return {
      id: r.id,
      path: r.path,
      name: r.name,
      mimeType: r.mime_type,
      size: r.size,
      url: await signedUrl('attachments', r.path),
    };
  }
  async function messageFrom(r: Row, isOwn = false): Promise<Message> {
    // message_id is UNIQUE: PostgREST embeds this one-to-one relationship as
    // an object or null. Retain compatibility with array-shaped responses.
    const embedded = r.message_attachments;
    const attachments: Row[] =
      embedded == null ? [] : Array.isArray(embedded) ? embedded : [embedded];
    if (
      attachments.some(
        (attachment) => !attachment || typeof attachment !== 'object' || Array.isArray(attachment),
      )
    )
      throw new Error('Les données des pièces jointes sont invalides.');
    return {
      id: r.id,
      conversationId: r.conversation_id,
      senderId: r.sender_id || '',
      senderName: r.sender_name,
      isAnonymous: Boolean(r.is_anonymous),
      isOwn,
      body: r.body,
      createdAt: r.created_at,
      attachments: await Promise.all(attachments.map(attachmentFrom)),
    };
  }
  async function getIdentity(): Promise<Identity | null> {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    if (!sessionData.session) {
      bindCacheOwner(null);
      return null;
    }
    const { data, error } = await client.auth.getUser();
    if (error) {
      // An interrupted request is not a logout: retain the persisted session for recovery.
      if (error.status !== 401 && error.status !== 403)
        throw new Error('Connexion indisponible. Réessayez lorsque le réseau sera rétabli.');
      bindCacheOwner(null);
      return null;
    }
    if (!data.user) {
      bindCacheOwner(null);
      return null;
    }
    bindCacheOwner(data.user.id);
    const gm = value(
      await client
        .from('game_masters')
        .select('first_name')
        .eq('user_id', data.user.id)
        .maybeSingle(),
    );
    if (gm) return { userId: data.user.id, role: 'gm', firstName: gm.first_name };
    const participant = value(
      await client
        .from('participants')
        .select('first_name')
        .eq('user_id', data.user.id)
        .eq('active', true)
        .limit(1)
        .maybeSingle(),
    );
    if (!participant) {
      clearDataCaches();
      return null;
    }
    return { userId: data.user.id, role: 'player', firstName: participant.first_name };
  }
  async function callFunction(name: string, body: Row | FormData): Promise<Row> {
    const { data, error } = await client.functions.invoke(name, { body });
    if (error) {
      let detail = '';
      try {
        detail = (await error.context?.json())?.error || '';
      } catch {
        /* No JSON body on network errors. */
      }
      throw new Error(
        detail ||
          (navigator.onLine
            ? 'L’opération a échoué. Réessayez.'
            : 'Connexion indisponible. Réessayez lorsque le réseau sera rétabli.'),
      );
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  const repository: Repository = {
    mode: 'supabase',
    getIdentity,
    async loginCode(code) {
      const { session } = await callFunction('access-code-login', { code: code.trim() });
      if (!session?.access_token || !session?.refresh_token)
        throw new Error('La connexion n’a pas pu être établie.');
      value(
        await client.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        }),
      );
      clearDataCaches();
    },
    async loginGM(email, password) {
      const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error('Adresse ou mot de passe incorrect.');
      clearDataCaches();
      if ((await getIdentity())?.role !== 'gm') {
        await client.auth.signOut({ scope: 'local' });
        throw new Error('Ce compte ne dispose pas d’un accès maître du jeu.');
      }
    },
    async loginDemo() {
      throw new Error('La démonstration n’est pas activée sur cette installation.');
    },
    async logout() {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw new Error(error.message);
      clearDataCaches();
      cacheOwner = null;
    },
    async load(gameId): Promise<Snapshot> {
      const identity = await getIdentity();
      if (!identity) throw new AccessExpiredError();
      const games = (
        value(await client.from('games').select('*').order('created_at', { ascending: false })) ||
        []
      ).map(gameFrom);
      const game = games.find((g) => g.id === gameId) || games[0] || null;
      if (!game)
        return { identity, games, game: null, participants: [], characters: [], conversations: [] };
      const [participantResult, characterResult, conversationResult] = await Promise.all([
        client.from('participants').select('*').eq('game_id', game.id).order('first_name'),
        client
          .from('characters')
          .select('*, character_relations(*), character_secrets(*), character_objectives(*)')
          .eq('game_id', game.id)
          .order('name'),
        client.rpc('conversation_summaries', { p_game_id: game.id }),
      ]);
      return {
        identity,
        games,
        game,
        participants: (value(participantResult) || []).map(participantFrom),
        characters: await Promise.all((value(characterResult) || []).map(characterFrom)),
        conversations: (value(conversationResult) || []).map(conversationFrom),
      };
    },
    async messages(conversationId, before) {
      let query = client
        .from('messages')
        .select('*, message_attachments(*)')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (before) {
        const cursor = parseMessageCursor(before);
        // Both components are strictly validated before interpolation into PostgREST filter grammar.
        query = cursor.id
          ? query.or(
              `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
            )
          : query.lt('created_at', cursor.createdAt);
      }
      const rows = value(await query) || [];
      const owned: Row[] = rows.length
        ? value(await client.rpc('own_message_ids', { p_ids: rows.map((row) => row.id) })) || []
        : [];
      const ownIds = new Set(owned.map((row) => row.id));
      return Promise.all(rows.reverse().map((row) => messageFrom(row, ownIds.has(row.id))));
    },
    async refreshMessageImages(messages) {
      return Promise.all(
        messages.map(async (message) => ({
          ...message,
          attachments: await Promise.all(
            message.attachments.map(async (attachment) => ({
              ...attachment,
              url: await signedUrl('attachments', attachment.path),
            })),
          ),
        })),
      );
    },
    async sendMessage(conversationId, body, file, id = crypto.randomUUID(), options = {}) {
      if (!body.trim() && !file) throw new Error('Écrivez un message ou choisissez une image.');
      if (body.length > 10000) throw new Error('Le message est limité à 10 000 caractères.');
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw new Error(sessionError.message);
      const session = sessionData.session;
      if (!session) throw new Error('Reconnectez-vous pour envoyer ce message.');
      const existing = value(
        await client
          .from('messages')
          .select('id,conversation_id,sender_id')
          .eq('id', id)
          .maybeSingle(),
      );
      if (existing) {
        const owned: Row[] = value(await client.rpc('own_message_ids', { p_ids: [id] })) || [];
        if (existing.conversation_id !== conversationId || !owned.some((row) => row.id === id))
          throw new Error('Identifiant de message déjà utilisé.');
        return;
      }
      let attachment: Row | null = null;
      if (file) {
        const compressed = await compressImage(file);
        if (options.anonymous) {
          const form = new FormData();
          form.append('messageId', id);
          form.append('conversationId', conversationId);
          form.append('file', compressed, 'image.jpg');
          const uploaded = await callFunction('upload-anonymous-image', form);
          attachment = { id, ...uploaded };
        } else {
          const path = `${conversationId}/${session.user.id}/${id}.jpg`;
          const { error } = await client.storage.from('attachments').upload(path, compressed, {
            contentType: compressed.type,
            upsert: false,
            cacheControl: '300',
          });
          if (
            error &&
            !/already exists|duplicate/i.test(error.message) &&
            String((error as { statusCode?: string }).statusCode) !== '409'
          )
            throw new Error('L’envoi de l’image a échoué. Réessayez.');
          attachment = {
            id,
            path,
            name: compressed.name,
            mime_type: compressed.type,
            size: compressed.size,
          };
        }
      }
      value(
        await client.rpc('send_message', {
          p_id: id,
          p_conversation_id: conversationId,
          p_body: body.trim(),
          p_attachment: attachment,
          p_anonymous: Boolean(options.anonymous),
        }),
      );
    },
    async markRead(conversationId, through) {
      if ((reads.get(conversationId) || '') >= through) return;
      value(
        await client.rpc('mark_read', { p_conversation_id: conversationId, p_through: through }),
      );
      reads.set(conversationId, through);
    },
    subscribe(gameId, onChange, onState) {
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let state: ConnectionState = navigator.onLine ? 'connecting' : 'offline';
      const setState = (next: ConnectionState) => {
        state = next;
        if (!stopped) onState(next);
      };
      const notify = () => {
        if (!stopped) {
          clearTimeout(timer);
          timer = setTimeout(onChange, 100);
        }
      };
      // Reconcile only once Postgres Changes is ready, so messages arriving
      // between the initial snapshot and replication startup are fetched too.
      const channel = client.channel(`game:${gameId}:${crypto.randomUUID()}`, {
        config: { postgres_changes_options: { wait: true, timeout: 15000 } },
      });
      for (const table of [
        'messages',
        'message_attachments',
        'message_reads',
        'characters',
        'character_relations',
        'character_secrets',
        'character_objectives',
        'participants',
        'conversations',
        'games',
      ]) {
        for (const event of ['INSERT', 'UPDATE'] as const)
          channel.on('postgres_changes', { event, schema: 'public', table }, notify);
      }
      channel.subscribe((status) => {
        if (stopped) return;
        if (status === 'SUBSCRIBED') {
          setState('connected');
          notify();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')
          setState(navigator.onLine ? 'connecting' : 'offline');
      });
      const online = () => {
        setState(navigator.onLine ? 'connecting' : 'offline');
        if (navigator.onLine) {
          void client.realtime.connect();
          notify();
        }
      };
      const focus = () => {
        if (document.visibilityState === 'visible') notify();
      };
      // Keep other tabs in sync with sign-out/account changes without making async Auth calls inside its callback.
      const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
        bindCacheOwner(session?.user.id || null);
        notify();
      });
      window.addEventListener('online', online);
      window.addEventListener('offline', online);
      document.addEventListener('visibilitychange', focus);
      // Reconcile missed events, deletions and expiring signed URLs. Realtime remains the immediate path.
      const poll = setInterval(() => {
        if (navigator.onLine && document.visibilityState === 'visible') notify();
      }, 20000);
      onState(state);
      return () => {
        stopped = true;
        clearTimeout(timer);
        clearInterval(poll);
        authListener.subscription.unsubscribe();
        void client.removeChannel(channel);
        window.removeEventListener('online', online);
        window.removeEventListener('offline', online);
        document.removeEventListener('visibilitychange', focus);
      };
    },
    async createGame(name) {
      const result = value(await client.rpc('create_game', { p_name: name.trim() }));
      return gameFrom(Array.isArray(result) ? result[0] : result);
    },
    async renameGame(id, name) {
      value(await client.from('games').update({ name: name.trim() }).eq('id', id));
    },
    async saveGameRules(gameId, sections, expectedSections) {
      value(
        await client.rpc('save_game_rules', {
          p_game_id: gameId,
          p_sections: normalizeGameRules(sections),
          ...(expectedSections === undefined ? {} : { p_expected_sections: expectedSections }),
        }),
      );
    },
    async saveCharacter(character) {
      if (character.roleDescription !== undefined)
        validateRoleDescription(character.roleDescription);
      const portrait = portraitPaths.get(character.portrait) || character.portrait;
      value(await client.rpc('save_character', { p_character: { ...character, portrait } }));
    },
    async deleteCharacter(id) {
      value(await client.from('characters').delete().eq('id', id));
    },
    async uploadPortrait(gameId, characterId, file) {
      const compressed = await compressImage(file);
      const path = `${gameId}/${characterId}/${crypto.randomUUID()}.jpg`;
      value(
        await client.storage.from('portraits').upload(path, compressed, {
          contentType: compressed.type,
          upsert: false,
          cacheControl: '300',
        }),
      );
      return path;
    },
    async saveParticipant(gameId, data) {
      return callFunction('manage-participant', {
        action: data.id ? 'update' : 'create',
        gameId,
        ...data,
      });
    },
    async removeParticipant(id) {
      await callFunction('manage-participant', { action: 'delete', id });
    },
    async accessCode(id, action) {
      const result = await callFunction('manage-participant', { action, id });
      return result.code || null;
    },
  };
  return repository;
}
