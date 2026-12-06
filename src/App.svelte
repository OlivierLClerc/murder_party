<script lang="ts">
  import { onMount } from 'svelte';
  import { repository } from './lib/repository';
  import { isAccessExpired } from './lib/errors';
  import type { Snapshot } from './lib/types';
  import Login from './components/Login.svelte';
  import CharacterSheet from './components/CharacterSheet.svelte';
  import Chat from './components/Chat.svelte';
  import Admin from './components/Admin.svelte';
  import BrandLogo from './components/BrandLogo.svelte';
  import GameRules from './components/GameRules.svelte';
  let snapshot = $state<Snapshot | null>(null);
  let booting = $state(true);
  let error = $state('');
  let tab = $state<'character' | 'rules' | 'group' | 'press' | 'private' | 'admin' | 'inbox'>(
    'character',
  );
  let conversationId = $state('');
  let revision = $state(0);
  let request = 0;
  let requestedGameId: string | undefined;
  let subscribedGameId = $derived(snapshot?.game?.id);
  let group = $derived(snapshot?.conversations.find((c) => c.kind === 'group'));
  let privateChat = $derived(snapshot?.conversations.find((c) => c.kind === 'private'));
  let pressChat = $derived(snapshot?.conversations.find((c) => c.kind === 'press'));
  let canReceivePress = $derived(
    snapshot?.identity.role === 'player' &&
      snapshot.characters.some((character) => character.isPress),
  );
  let selectedConversation = $derived(snapshot?.conversations.find((c) => c.id === conversationId));
  let totalUnread = $derived(snapshot?.conversations.reduce((n, c) => n + c.unread, 0) || 0);
  async function refresh(gameId?: string) {
    const seq = ++request;
    try {
      const next = await repository.load(gameId || requestedGameId || snapshot?.game?.id);
      if (seq !== request) return;
      snapshot = next;
      requestedGameId = next.game?.id;
      error = '';
      revision++;
      if (conversationId && !next.conversations.some((c) => c.id === conversationId))
        conversationId = '';
    } catch (e) {
      if (seq === request) {
        error = e instanceof Error ? e.message : 'Impossible de charger votre espace.';
        if (isAccessExpired(e)) {
          snapshot = null;
          requestedGameId = undefined;
          conversationId = '';
        }
      }
      throw e;
    }
  }
  async function loggedIn() {
    requestedGameId = undefined;
    await refresh();
    tab = snapshot?.identity.role === 'gm' ? 'admin' : 'character';
  }
  onMount(() => {
    void (async () => {
      try {
        const identity = await repository.getIdentity();
        if (identity) await loggedIn();
      } catch (e) {
        error = e instanceof Error ? e.message : 'Impossible de restaurer la session.';
      } finally {
        booting = false;
      }
    })();
  });
  $effect(() => {
    const gameId = subscribedGameId;
    if (!gameId) return;
    return repository.subscribe(
      gameId,
      () => {
        if (requestedGameId && requestedGameId !== gameId) return;
        void refresh(gameId).catch(() => {});
      },
      () => {},
    );
  });
  function navigate(next: typeof tab) {
    tab = next;
    if (next === 'group') conversationId = group?.id || '';
    if (next === 'press') conversationId = pressChat?.id || '';
    if (next === 'private') conversationId = privateChat?.id || '';
    window.scrollTo({ top: 0 });
  }
  function openConversation(id: string) {
    conversationId = id;
    tab = 'inbox';
    window.scrollTo({ top: 0 });
  }
  async function selectGame(id: string) {
    requestedGameId = id;
    try {
      conversationId = '';
      await refresh(id);
    } catch {
      /* displayed above */
    }
  }
  async function logout() {
    try {
      await repository.logout();
      snapshot = null;
      requestedGameId = undefined;
      conversationId = '';
      tab = 'character';
      error = '';
    } catch (e) {
      error = e instanceof Error ? e.message : 'Déconnexion impossible.';
    }
  }
</script>

{#if booting}<div class="boot">
    <BrandLogo />
    <p>Chargement…</p>
  </div>
{:else if !snapshot}
  <Login {repository} onLogin={loggedIn} />
  {#if error}<div class="boot-error error" role="alert">{error}</div>{/if}
{:else}
  <div
    class="app-shell"
    class:chat-mode={tab === 'group' || tab === 'press' || tab === 'private' || tab === 'inbox'}
    style:--demo-offset={repository.mode === 'demo' ? '39px' : '0px'}
  >
    {#if repository.mode === 'demo'}<div class="demo-strip">
        <span>
          DÉMONSTRATION LOCALE <span class="demo-extra">— données fictives, sans serveur</span>
        </span><button onclick={logout}>Changer de rôle</button>
      </div>{/if}
    <header class="app-header">
      <a
        class="brand-link"
        href={import.meta.env.BASE_URL}
        onclick={(e) => {
          e.preventDefault();
          navigate(snapshot?.identity.role === 'gm' ? 'admin' : 'character');
        }}
      >
        <BrandLogo />
      </a>
      <nav class="main-nav" aria-label="Navigation principale">
        {#if snapshot.identity.role === 'gm'}<button
            class:active={tab === 'admin'}
            onclick={() => navigate('admin')}
          >
            Administration
          </button><button
            class:active={tab === 'inbox'}
            onclick={() => {
              tab = 'inbox';
              conversationId ||= group?.id || '';
            }}
          >
            Messagerie{#if totalUnread}<span class="unread">{totalUnread}</span>{/if}
          </button>
          <button class:active={tab === 'rules'} onclick={() => navigate('rules')}>
            Règles du jeu
          </button>
        {:else}<button class:active={tab === 'character'} onclick={() => navigate('character')}>
            Mon personnage
          </button><button class:active={tab === 'group'} onclick={() => navigate('group')}>
            Le groupe{#if group?.unread}<span class="unread">{group.unread}</span>{/if}
          </button><button class:active={tab === 'press'} onclick={() => navigate('press')}>
            La presse{#if pressChat?.unread}<span class="unread">{pressChat.unread}</span>{/if}
          </button><button class:active={tab === 'private'} onclick={() => navigate('private')}>
            Le maître du jeu{#if privateChat?.unread}<span class="unread">
                {privateChat.unread}
              </span>{/if}
          </button><button class:active={tab === 'rules'} onclick={() => navigate('rules')}>
            Règles du jeu
          </button>{/if}
      </nav>
      <div class="account">
        <span>{snapshot.identity.firstName}</span><button
          onclick={logout}
          aria-label="Se déconnecter"
          title="Se déconnecter"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            stroke-width="1.5"
          >
            <path d="M10 4H4v16h6M14 8l4 4-4 4M8 12h10" />
          </svg>
        </button>
      </div>
    </header>
    <main class="main-content">
      {#if error}<div class="error" role="alert">
          {error}<button class="retry-page" onclick={() => refresh().catch(() => {})}>
            Réessayer
          </button>
        </div>{/if}
      {#if snapshot.identity.role === 'player'}<div class="page-meta">
          <span>{snapshot.game?.name || 'Votre partie'}</span>
        </div>{/if}
      {#if tab === 'character'}
        {#if snapshot.characters[0]}<CharacterSheet character={snapshot.characters[0]} />{:else}<div
            class="empty-space"
          >
            <h1>Votre personnage se prépare.</h1>
            <p>Le maître du jeu vous attribuera bientôt une fiche.</p>
            <button class="secondary" onclick={() => navigate('private')}>
              Contacter le maître du jeu
            </button>
          </div>{/if}
      {:else if tab === 'rules'}
        {#if snapshot.game}{#key snapshot.game.id}<GameRules
              game={snapshot.game}
              canEdit={snapshot.identity.role === 'gm'}
              {repository}
              onSave={() => refresh()}
            />{/key}{:else}<p class="empty-space">Créez une partie pour ajouter ses règles.</p>{/if}
      {:else if tab === 'admin' && snapshot.identity.role === 'gm'}<Admin
          {snapshot}
          {repository}
          onRefresh={() => refresh()}
          onSelectGame={selectGame}
          onOpenConversation={openConversation}
        />
      {:else}
        <div class:inbox-layout={snapshot.identity.role === 'gm'}>
          {#if snapshot.identity.role === 'gm'}<aside class="inbox-sidebar">
              <p class="eyebrow">VOS CONVERSATIONS</p>
              {#each snapshot.conversations as conversation (conversation.id)}<button
                  class:selected={conversation.id === conversationId}
                  onclick={() => (conversationId = conversation.id)}
                >
                  <div>
                    <strong>{conversation.title}</strong>{#if conversation.unread}<span
                        class="unread"
                      >
                        {conversation.unread}
                      </span>{/if}
                  </div>
                  <p>{conversation.lastMessage || 'Commencer la conversation'}</p>
                  {#if conversation.lastMessageAt}<time>
                      {new Date(conversation.lastMessageAt).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>{/if}
                </button>{/each}
            </aside>{/if}
          {#if selectedConversation}{#key `${snapshot.identity.userId}:${selectedConversation.id}:${selectedConversation.kind === 'press' && canReceivePress}`}<Chat
                conversation={selectedConversation}
                identity={snapshot.identity}
                canSend={selectedConversation.kind !== 'press' || !canReceivePress}
                {repository}
                {revision}
                onRead={() => {
                  void refresh().catch(() => {});
                }}
              />{/key}{:else}<div class="empty-space">
              <h1>Vos conversations</h1>
              <p>
                {snapshot.identity.role === 'gm'
                  ? 'Sélectionnez une conversation ou créez une partie.'
                  : 'Cette conversation sera bientôt disponible.'}
              </p>
            </div>{/if}
        </div>
      {/if}
    </main>
  </div>
{/if}

<style>
  .boot {
    min-height: 100dvh;
    display: grid;
    place-content: center;
    text-align: center;
    justify-items: center;
  }
  .boot p {
    font-size: 0.85rem;
    color: #77776d;
  }
  .boot-error {
    max-width: 700px;
    margin: 20px auto;
  }
  .demo-strip {
    background: color-mix(in srgb, var(--accent) 12%, #f9f9f6);
    min-height: 30px;
    padding: 5px 5vw;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    font-size: 0.6rem;
    letter-spacing: 0.06em;
  }
  .demo-strip button {
    background: transparent;
    border: 0;
    padding: 4px 0;
    font-size: 0.65rem;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .app-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 30px;
    padding: 0 5vw;
    height: 104px;
    position: sticky;
    top: 0;
    z-index: 20;
    background: #f9f9f6f7;
  }
  .main-nav {
    display: flex;
    align-self: stretch;
    gap: clamp(14px, 2vw, 30px);
  }
  .brand-link {
    display: block;
    flex-shrink: 0;
  }
  .main-nav > button {
    position: relative;
    border: 0;
    background: none;
    font-size: 0.82rem;
    padding: 0;
    color: #818177;
    white-space: nowrap;
  }
  .main-nav > button.active {
    color: #171715;
  }
  .main-nav > button.active::after {
    content: '';
    position: absolute;
    bottom: 25px;
    left: 0;
    width: 22px;
    height: 2px;
    background: #1b1b18;
  }
  .unread {
    display: inline-flex;
    min-width: 19px;
    height: 19px;
    justify-content: center;
    align-items: center;
    font-size: 0.62rem;
    border-radius: 50%;
    background: #1b1b18;
    color: white;
    margin-left: 6px;
    padding: 0 4px;
  }
  .account {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 0.75rem;
  }
  .account button {
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    background: none;
    border: 0;
  }
  .main-content {
    max-width: 1540px;
    margin: auto;
    padding: 0 5vw 30px;
  }
  .page-meta {
    border-top: 1px solid #dcdcd5;
    padding-top: 18px;
    font-size: 0.66rem;
    color: #717167;
  }
  .page-meta span {
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  .retry-page {
    background: none;
    border: 0;
    padding: 8px;
    text-decoration: underline;
  }
  .empty-space {
    margin: 80px auto;
    max-width: 600px;
  }
  .empty-space h1 {
    font-size: 2.2rem;
    font-weight: 500;
    letter-spacing: -0.05em;
  }
  .empty-space p {
    color: #707065;
    line-height: 1.7;
  }
  .inbox-layout {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 40px;
  }
  .inbox-sidebar {
    padding-top: 26px;
  }
  .eyebrow {
    font-size: 0.65rem;
    letter-spacing: 0.14em;
    color: #727267;
    margin-bottom: 20px;
  }
  .inbox-sidebar > button {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    border-top: 1px solid #ddddd5;
    background: transparent;
    padding: 20px 14px;
  }
  .inbox-sidebar > button.selected {
    background: color-mix(in srgb, var(--accent) 12%, #f9f9f6);
  }
  .inbox-sidebar > button > div {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .inbox-sidebar strong {
    font-size: 0.85rem;
    font-weight: 550;
  }
  .inbox-sidebar p {
    font-size: 0.78rem;
    color: #77776c;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
    max-width: 215px;
    margin: 8px 0;
  }
  .inbox-sidebar time {
    font-size: 0.65rem;
    color: #86867a;
  }
  @media (max-width: 900px) {
    .main-nav {
      gap: 23px;
    }
    .app-header {
      gap: 24px;
    }
    .account > span {
      display: none;
    }
    .inbox-layout {
      grid-template-columns: 200px minmax(0, 1fr);
      gap: 24px;
    }
    .inbox-sidebar p {
      max-width: 160px;
    }
  }
  @media (min-width: 681px) and (max-width: 1000px) {
    .app-header {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: 52px 52px;
      gap: 0 24px;
    }
    .main-nav {
      grid-column: 1 / -1;
      grid-row: 2;
      justify-content: space-between;
      gap: 12px;
      min-width: 0;
    }
    .main-nav > button {
      min-width: 0;
      white-space: normal;
      line-height: 1.3;
    }
    .main-nav > button.active::after {
      bottom: 4px;
    }
    .account {
      grid-column: 2;
      grid-row: 1;
      justify-self: end;
    }
  }
  @media (max-width: 680px) {
    .demo-strip {
      padding: 6px 22px;
      font-size: 0.56rem;
      min-height: 30px;
    }
    .demo-extra {
      display: none;
    }
    .demo-strip button {
      padding: 7px 0;
      font-size: 0.62rem;
    }
    .app-header {
      height: 72px;
      padding: 0 22px;
      border-bottom: 1px solid #deded5;
    }
    .main-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      padding: 0 6px env(safe-area-inset-bottom);
      height: calc(66px + env(safe-area-inset-bottom));
      gap: 0;
      justify-content: space-around;
      background: #f9f9f6;
      border-top: 1px solid #d9d9cf;
      z-index: 40;
    }
    .main-nav > button {
      flex: 1;
      font-size: 0.72rem;
      white-space: normal;
      line-height: 1.4;
      padding: 4px 2px;
    }
    .main-nav > button.active::after {
      top: 0;
      bottom: auto;
      left: calc(50% - 12px);
      width: 24px;
      height: 2px;
    }
    .account {
      gap: 4px;
    }
    .account > span {
      display: block;
      font-size: 0.7rem;
    }
    .account button {
      min-width: 35px;
    }
    .main-content {
      padding: 0 22px 100px;
    }
    .page-meta {
      border: 0;
      padding-top: 18px;
      font-size: 0.58rem;
    }
    .inbox-layout {
      display: block;
    }
    .inbox-sidebar {
      display: flex;
      overflow: auto;
      gap: 8px;
      padding: 14px 0 4px;
    }
    .inbox-sidebar .eyebrow {
      display: none;
    }
    .inbox-sidebar > button {
      flex: 0 0 160px;
      padding: 12px;
      border: 1px solid #ddddd5;
    }
    .inbox-sidebar p {
      font-size: 0.7rem;
      margin-bottom: 0;
    }
    .inbox-sidebar time {
      display: none;
    }
    .inbox-layout :global(.chat) {
      height: calc(100dvh - 270px);
    }
    .empty-space {
      margin-top: 45px;
    }
    .chat-mode .main-content {
      padding-bottom: 70px;
    }
  }
  .main-nav > button {
    font-size: 0.875rem;
  }
  @media (max-width: 680px) {
    .main-nav > button {
      font-size: 0.75rem;
    }
    .inbox-layout :global(.chat) {
      height: calc(100dvh - 231px - var(--demo-offset) - env(safe-area-inset-bottom));
    }
  }
</style>
