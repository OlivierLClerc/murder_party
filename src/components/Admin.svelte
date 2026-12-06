<script lang="ts">
  import type { Character, Participant, Repository, Snapshot } from '../lib/types';
  import CharacterEditor from './CharacterEditor.svelte';
  import { DEFAULT_ACCENT, displayAccent } from '../lib/characters';

  let {
    snapshot,
    repository,
    onRefresh,
    onSelectGame,
    onOpenConversation,
  }: {
    snapshot: Snapshot;
    repository: Repository;
    onRefresh: () => Promise<void>;
    onSelectGame: (id: string) => void;
    onOpenConversation: (id: string) => void;
  } = $props();

  let section = $state<'participants' | 'characters' | 'inbox'>('participants');
  let busy = $state('');
  let error = $state('');
  let notice = $state('');
  let editingCharacter = $state<Character | null>(null);
  let participantForm = $state<{ id?: string; firstName: string; characterId: string }>();
  let gameForm = $state<'create' | 'rename' | null>(null);
  let gameName = $state('');
  let confirmation = $state('');
  let revealedCode = $state<{ participant: string; code: string } | null>(null);
  let copied = $state(false);
  const inbox = $derived(
    [...snapshot.conversations].sort(
      (a, b) =>
        Number(b.unread > 0) - Number(a.unread > 0) ||
        (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''),
    ),
  );
  const unreadTotal = $derived(
    snapshot.conversations.reduce((total, item) => total + item.unread, 0),
  );

  async function run(key: string, operation: () => Promise<void>) {
    if (busy) return;
    busy = key;
    error = '';
    notice = '';
    try {
      await operation();
    } catch (reason) {
      error =
        reason instanceof Error ? reason.message : 'Cette opération n’a pas abouti. Réessayez.';
    } finally {
      busy = '';
    }
  }

  function selectGame(id: string) {
    if (busy) return;
    editingCharacter = null;
    participantForm = undefined;
    gameForm = null;
    revealedCode = null;
    confirmation = '';
    error = '';
    notice = '';
    onSelectGame(id);
  }

  function editParticipant(participant?: Participant) {
    participantForm = {
      id: participant?.id,
      firstName: participant?.firstName || '',
      characterId: participant?.characterId || '',
    };
    revealedCode = null;
    error = '';
  }

  function newCharacter() {
    if (!snapshot.game) return;
    editingCharacter = {
      id: crypto.randomUUID(),
      gameId: snapshot.game.id,
      name: '',
      firstName: '',
      sex: '',
      age: 25,
      portrait: '',
      accent: DEFAULT_ACCENT,
      isPress: false,
      context: '',
      dayOf: '',
      relations: [],
      secrets: [],
      objectives: [],
    };
  }

  async function submitGame(event: SubmitEvent) {
    event.preventDefault();
    await run('game', async () => {
      const name = gameName.trim();
      if (!name) throw new Error('Saisissez un nom pour cette partie.');
      if (gameForm === 'create') {
        const game = await repository.createGame(name);
        gameForm = null;
        await onRefresh();
        participantForm = undefined;
        revealedCode = null;
        confirmation = '';
        onSelectGame(game.id);
      } else if (snapshot.game) {
        await repository.renameGame(snapshot.game.id, name);
        gameForm = null;
        await onRefresh();
        notice = 'Le nom de la partie a été mis à jour.';
      }
    });
  }

  async function submitParticipant(event: SubmitEvent) {
    event.preventDefault();
    if (!snapshot.game || !participantForm) return;
    const gameId = snapshot.game.id;
    const form = { ...participantForm };
    await run('participant', async () => {
      const firstName = form.firstName.trim();
      if (!firstName) throw new Error('Saisissez le prénom du participant.');
      const result = await repository.saveParticipant(gameId, {
        id: form.id,
        firstName,
        characterId: form.characterId || null,
      });
      participantForm = undefined;
      await onRefresh();
      notice = form.id ? 'Participant mis à jour.' : 'Participant ajouté.';
      if (result.code) {
        revealedCode = { participant: firstName, code: result.code };
        copied = false;
      }
    });
  }

  async function changeCode(participant: Participant, action: 'regenerate' | 'revoke') {
    await run(`${action}-${participant.id}`, async () => {
      const code = await repository.accessCode(participant.id, action);
      revealedCode = code ? { participant: participant.firstName, code } : null;
      copied = false;
      await onRefresh();
      notice =
        action === 'revoke'
          ? `L’accès de ${participant.firstName} est révoqué.`
          : 'Le nouveau code remplace le précédent. Transmettez-le au participant.';
    });
  }

  async function copyCode() {
    if (!revealedCode) return;
    try {
      await navigator.clipboard.writeText(revealedCode.code);
      copied = true;
    } catch {
      error = 'La copie automatique est indisponible. Sélectionnez le code pour le copier.';
    }
  }

  function formatTime(value: string | null) {
    if (!value) return '';
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  }
</script>

<div class="admin">
  <header class="admin-header">
    <div>
      <p class="eyebrow">Espace maître du jeu</p>
      <h1>Administration</h1>
      <p class="header-description">Vos participants, leurs personnages, une soirée à préparer.</p>
    </div>
    <div class="game-controls">
      {#if snapshot.games.length}
        <label class="field">
          Partie en cours<select
            value={snapshot.game?.id || ''}
            disabled={!!busy}
            onchange={(event) => selectGame(event.currentTarget.value)}
          >
            {#each snapshot.games as game}<option value={game.id}>{game.name}</option>{/each}
          </select>
        </label>
      {/if}
      <div class="game-buttons">
        {#if snapshot.game}<button
            class="text-button"
            type="button"
            disabled={!!busy}
            onclick={() => {
              gameForm = 'rename';
              gameName = snapshot.game!.name;
            }}
          >
            Renommer
          </button>{/if}
        <button
          class="text-button"
          type="button"
          disabled={!!busy}
          onclick={() => {
            gameForm = 'create';
            gameName = '';
          }}
        >
          + Nouvelle partie
        </button>
      </div>
    </div>
  </header>

  {#if gameForm}
    <form class="inline-form game-form" onsubmit={submitGame}>
      <label class="field">
        {gameForm === 'create' ? 'Nom de la nouvelle partie' : 'Nom de la partie'}<input
          required
          maxlength="120"
          bind:value={gameName}
          placeholder="Ma soirée"
        />
      </label>
      <div class="form-actions">
        <button type="button" class="secondary" disabled={!!busy} onclick={() => (gameForm = null)}>
          Annuler
        </button><button class="primary" disabled={!!busy}>
          {busy === 'game'
            ? 'Enregistrement…'
            : gameForm === 'create'
              ? 'Créer la partie'
              : 'Enregistrer'}
        </button>
      </div>
    </form>
  {/if}

  {#if error}<p class="error feedback" role="alert">{error}</p>{/if}
  {#if notice}<p class="notice feedback" role="status">{notice}</p>{/if}
  {#if revealedCode}
    <aside class="code-panel" aria-label="Code d’accès personnel">
      <div>
        <strong>Code personnel de {revealedCode.participant}</strong>
        <p>Copiez ce code maintenant. Il ne sera plus consultable après fermeture.</p>
        <input
          class="code-value"
          readonly
          aria-label="Code personnel généré"
          value={revealedCode.code}
          onclick={(event) => event.currentTarget.select()}
        />
      </div>
      <div class="code-actions">
        <button class="primary" type="button" onclick={copyCode}>
          {copied ? 'Code copié' : 'Copier le code'}
        </button><button class="text-button" type="button" onclick={() => (revealedCode = null)}>
          Fermer
        </button>
      </div>
    </aside>
  {/if}

  {#if editingCharacter}
    {#key editingCharacter.id}<CharacterEditor
        character={editingCharacter}
        {repository}
        onCancel={() => (editingCharacter = null)}
        onSave={async () => {
          await onRefresh();
          editingCharacter = null;
          notice = 'La fiche a été enregistrée.';
        }}
      />{/key}
  {:else if snapshot.game}
    <nav class="admin-nav" aria-label="Administration de la partie">
      <button
        type="button"
        class:active={section === 'participants'}
        onclick={() => (section = 'participants')}
      >
        Participants <span>{snapshot.participants.length}</span>
      </button>
      <button
        type="button"
        class:active={section === 'characters'}
        onclick={() => (section = 'characters')}
      >
        Personnages <span>{snapshot.characters.length}</span>
      </button>
      <button type="button" class:active={section === 'inbox'} onclick={() => (section = 'inbox')}>
        Messagerie {#if unreadTotal}<span class="unread-total">{unreadTotal}</span>{/if}
      </button>
    </nav>

    {#if section === 'participants'}
      <section aria-labelledby="participants-heading">
        <div class="section-title">
          <div>
            <h2 id="participants-heading">Les participants</h2>
            <p>Leur vrai prénom apparaîtra dans les conversations.</p>
          </div>
          <button class="primary" type="button" disabled={!!busy} onclick={() => editParticipant()}>
            Ajouter un participant
          </button>
        </div>
        {#if participantForm}
          <form class="inline-form participant-form" onsubmit={submitParticipant}>
            <label class="field">
              Prénom réel<input
                required
                maxlength="80"
                bind:value={participantForm.firstName}
                placeholder="Prénom"
              />
            </label>
            <label class="field">
              Personnage<select bind:value={participantForm.characterId}>
                <option value="">À attribuer</option>{#each snapshot.characters as character}<option
                    value={character.id}
                    disabled={snapshot.participants.some(
                      (person) =>
                        person.characterId === character.id && person.id !== participantForm?.id,
                    )}
                  >
                    {character.name}
                  </option>{/each}
              </select>
            </label>
            <div class="form-actions">
              <button
                type="button"
                class="secondary"
                disabled={!!busy}
                onclick={() => (participantForm = undefined)}
              >
                Annuler
              </button><button class="primary" disabled={!!busy}>
                {busy === 'participant'
                  ? 'Enregistrement…'
                  : participantForm.id
                    ? 'Enregistrer'
                    : 'Ajouter et générer un code'}
              </button>
            </div>
          </form>
        {/if}
        {#if snapshot.participants.length}
          <div class="participants-table">
            <div class="table-head">
              <span>Participant</span><span>Personnage attribué</span><span>Accès & gestion</span>
            </div>
            {#each snapshot.participants as participant (participant.id)}
              {@const character = snapshot.characters.find(
                (item) => item.id === participant.characterId,
              )}
              <div class="participant-row">
                <div class="participant-name">
                  <span class="initial">{participant.firstName.slice(0, 1).toUpperCase()}</span>
                  <div>
                    <strong>{participant.firstName}</strong>{#if !participant.active}<span
                        class="revoked"
                      >
                        Accès révoqué
                      </span>{/if}
                  </div>
                </div>
                <div class="assigned-character">{character?.name || 'À attribuer'}</div>
                <div class="row-actions">
                  <button
                    type="button"
                    disabled={!!busy}
                    onclick={() => editParticipant(participant)}
                  >
                    Modifier
                  </button><button
                    type="button"
                    disabled={!!busy}
                    onclick={() => changeCode(participant, 'regenerate')}
                  >
                    {busy === `regenerate-${participant.id}` ? 'Génération…' : 'Nouveau code'}
                  </button>{#if participant.active}<button
                      type="button"
                      disabled={!!busy}
                      onclick={() => changeCode(participant, 'revoke')}
                    >
                      Révoquer
                    </button>{/if}<button
                    type="button"
                    class="danger-text"
                    disabled={!!busy}
                    onclick={() => (confirmation = `participant-${participant.id}`)}
                  >
                    Retirer
                  </button>
                </div>
                {#if confirmation === `participant-${participant.id}`}<div
                    class="delete-confirmation"
                  >
                    <span>
                      Retirer {participant.firstName} de cette partie et supprimer son accès ?
                    </span>
                    <div>
                      <button type="button" disabled={!!busy} onclick={() => (confirmation = '')}>
                        Annuler
                      </button><button
                        type="button"
                        class="danger-text"
                        disabled={!!busy}
                        onclick={() =>
                          run(`remove-${participant.id}`, async () => {
                            await repository.removeParticipant(participant.id);
                            confirmation = '';
                            await onRefresh();
                            notice = 'Le participant a été retiré.';
                          })}
                      >
                        Confirmer le retrait
                      </button>
                    </div>
                  </div>{/if}
              </div>
            {/each}
          </div>
        {:else}<div class="empty-state">
            <h3>Aucun participant</h3>
            <p>Ajoutez votre premier participant et attribuez-lui un personnage.</p>
          </div>{/if}
      </section>
    {:else if section === 'characters'}
      <section aria-labelledby="characters-heading">
        <div class="section-title">
          <div>
            <h2 id="characters-heading">Les personnages</h2>
            <p>Une fiche personnelle, accessible uniquement au participant attribué.</p>
          </div>
          <button class="primary" type="button" disabled={!!busy} onclick={newCharacter}>
            Créer un personnage
          </button>
        </div>
        {#if snapshot.characters.length}
          <div class="character-grid">
            {#each snapshot.characters as character (character.id)}
              <article class="character-tile">
                <button
                  class="character-open"
                  type="button"
                  onclick={() => (editingCharacter = character)}
                  aria-label={`Modifier ${character.name}`}
                >
                  <div class="character-image" style:background={displayAccent(character.accent)}>
                    {#if character.portrait}<img
                        src={character.portrait}
                        alt={`Portrait de ${character.name}`}
                        loading="lazy"
                      />{:else}<span>Portrait à ajouter</span>{/if}
                  </div>
                  <h3>{character.name}</h3>
                  {#if character.isPress}<span class="press-badge">Presse</span>{/if}
                  <p>
                    {snapshot.participants.find((person) => person.characterId === character.id)
                      ?.firstName || 'Non attribué'}
                  </p>
                </button>
                <div class="character-actions">
                  <button type="button" onclick={() => (editingCharacter = character)}>
                    Modifier la fiche
                  </button><button
                    type="button"
                    class="danger-text"
                    disabled={!!busy}
                    onclick={() => (confirmation = `character-${character.id}`)}
                  >
                    Supprimer
                  </button>
                </div>
                {#if confirmation === `character-${character.id}`}<div
                    class="delete-confirmation character-confirmation"
                  >
                    <span>
                      Supprimer cette fiche ? Le participant devra recevoir un autre personnage.
                    </span>
                    <div>
                      <button type="button" disabled={!!busy} onclick={() => (confirmation = '')}>
                        Annuler
                      </button><button
                        type="button"
                        class="danger-text"
                        disabled={!!busy}
                        onclick={() =>
                          run(`delete-${character.id}`, async () => {
                            await repository.deleteCharacter(character.id);
                            confirmation = '';
                            await onRefresh();
                            notice = 'Le personnage a été supprimé.';
                          })}
                      >
                        Supprimer la fiche
                      </button>
                    </div>
                  </div>{/if}
              </article>
            {/each}
          </div>
        {:else}<div class="empty-state">
            <h3>Aucun personnage</h3>
            <p>Créez une fiche puis attribuez-la à un participant.</p>
          </div>{/if}
      </section>
    {:else}
      <section aria-labelledby="inbox-heading">
        <div class="section-title">
          <div>
            <h2 id="inbox-heading">Les conversations</h2>
            <p>Le groupe et vos échanges privés, réunis au même endroit.</p>
          </div>
        </div>
        <div class="inbox">
          {#each inbox as conversation (conversation.id)}
            <button
              type="button"
              class="inbox-row"
              class:has-unread={conversation.unread > 0}
              onclick={() => onOpenConversation(conversation.id)}
            >
              <span class="conversation-avatar" class:group={conversation.kind === 'group'}>
                {conversation.kind === 'press'
                  ? 'Pr'
                  : conversation.kind === 'group'
                    ? 'P'
                    : conversation.title.slice(0, 1).toUpperCase()}
              </span>
              <span class="conversation-text">
                <strong>{conversation.title}</strong><span>
                  {conversation.lastMessage || 'Aucun message pour le moment'}
                </span>
              </span>
              <span class="conversation-meta">
                <time datetime={conversation.lastMessageAt || undefined}>
                  {formatTime(conversation.lastMessageAt)}
                </time>{#if conversation.unread}<span class="unread-count">
                    {conversation.unread}<span class="sr-only"> messages non lus</span>
                  </span>{/if}
              </span>
            </button>
          {:else}<div class="empty-state"><p>Les conversations apparaîtront ici.</p></div>{/each}
        </div>
      </section>
    {/if}
  {:else}
    <section class="empty-state">
      <h2>Aucune partie</h2>
      <p>Créez une partie pour ajouter des personnages et inviter vos participants.</p>
      {#if !gameForm}<button
          type="button"
          class="primary"
          onclick={() => {
            gameForm = 'create';
            gameName = '';
          }}
        >
          Créer une partie
        </button>{/if}
    </section>
  {/if}
</div>

<style>
  .admin {
    max-width: 1280px;
    margin: 0 auto;
    padding: 3rem 3rem 5rem;
    min-width: 0;
  }
  .admin-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 3rem;
    margin-bottom: 2.75rem;
  }
  .eyebrow {
    margin: 0 0 0.9rem;
    text-transform: uppercase;
    letter-spacing: 0.16em;
    font-size: 0.75rem;
    color: #64685f;
  }
  h1 {
    font-size: clamp(2.4rem, 5vw, 4.5rem);
    margin: 0;
    letter-spacing: -0.065em;
    line-height: 1.05;
    font-weight: 600;
  }
  .header-description {
    margin: 1rem 0 0;
    color: #64685f;
    line-height: 1.6;
    font-size: 0.9375rem;
  }
  .game-controls {
    min-width: 260px;
    max-width: 350px;
    flex: 0 0 30%;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    font-size: 0.875rem;
    font-weight: 500;
  }
  input,
  select {
    box-sizing: border-box;
    min-height: 48px;
    min-width: 0;
    max-width: 100%;
    width: 100%;
    background: #fff;
    color: #161813;
    font: inherit;
    font-size: 1rem;
    border: 1px solid #c8cbc2;
    border-radius: 0;
    padding: 0.8rem;
  }
  select {
    padding-right: 2.25rem;
  }
  .game-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
  }
  .text-button,
  .row-actions button,
  .character-actions button,
  .delete-confirmation button {
    border: 0;
    background: transparent;
    padding: 0.55rem 0.1rem;
    min-height: 44px;
    font: inherit;
    font-size: 0.8125rem;
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }
  .inline-form {
    background: #eff1e9;
    padding: 1.5rem;
    display: flex;
    align-items: flex-end;
    gap: 1.5rem;
    margin: 0 0 1.5rem;
  }
  .inline-form > .field {
    flex: 1;
    min-width: 0;
  }
  .form-actions {
    display: flex;
    gap: 0.6rem;
    align-items: center;
  }
  .feedback {
    font-size: 0.875rem;
    padding: 1rem 1.25rem;
    margin: 1rem 0;
    line-height: 1.6;
  }
  .notice {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .code-panel {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2rem;
    border: 1px solid #d6a780;
    background: var(--accent-soft);
    padding: 1.5rem;
    margin-bottom: 2rem;
  }
  .code-panel > div:first-child {
    flex: 1;
    min-width: 0;
  }
  .code-panel p {
    margin: 0.5rem 0 1rem;
    color: var(--accent-ink);
    font-size: 0.875rem;
    line-height: 1.6;
  }
  .code-value {
    font-family: ui-monospace, monospace;
    background: #fff;
    border: 1px solid #d6a780;
    max-width: 580px;
  }
  .code-actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex-shrink: 0;
  }
  .admin-nav {
    display: flex;
    gap: 2.5rem;
    border-bottom: 1px solid #cdd1c5;
    margin-bottom: 2.5rem;
  }
  .admin-nav > button {
    position: relative;
    padding: 1rem 0;
    min-height: 54px;
    border: 0;
    background: none;
    font: inherit;
    font-size: 0.9375rem;
    color: #62685a;
    cursor: pointer;
    white-space: nowrap;
  }
  .admin-nav > button.active {
    color: #151812;
    font-weight: 600;
  }
  .admin-nav > button.active::after {
    content: '';
    height: 3px;
    position: absolute;
    inset: auto 0 -1px;
    background: #151812;
  }
  .admin-nav span {
    font-size: 0.75rem;
    margin-left: 0.35rem;
    padding: 0.15rem 0.4rem;
    background: #e9ebe3;
  }
  .admin-nav .unread-total {
    background: var(--accent);
    color: #241409;
  }
  .section-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2rem;
    margin-bottom: 2rem;
  }
  h2 {
    font-size: 1.5rem;
    letter-spacing: -0.035em;
    font-weight: 600;
    margin: 0;
  }
  .section-title p {
    margin: 0.65rem 0 0;
    color: #64685f;
    font-size: 0.875rem;
    line-height: 1.6;
  }
  .section-title > button {
    flex-shrink: 0;
  }
  .table-head,
  .participant-row {
    display: grid;
    grid-template-columns: 1fr 1fr 1.9fr;
    gap: 1rem;
    align-items: center;
  }
  .table-head {
    padding: 1rem 0;
    border-bottom: 1px solid #cdd1c5;
    color: #62685a;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .participant-row {
    padding: 1.15rem 0;
    border-bottom: 1px solid #dfe2d7;
  }
  .participant-name {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .initial {
    height: 42px;
    width: 42px;
    display: grid;
    place-items: center;
    background: #e9ece0;
    flex-shrink: 0;
    font-size: 0.9375rem;
  }
  .participant-name strong {
    font-weight: 500;
    font-size: 0.9375rem;
    overflow-wrap: anywhere;
  }
  .revoked {
    display: block;
    font-size: 0.75rem;
    color: #9c3934;
    margin-top: 0.3rem;
  }
  .assigned-character {
    font-size: 0.8125rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .row-actions {
    display: flex;
    gap: 1rem;
    justify-content: flex-end;
    flex-wrap: wrap;
  }
  .danger-text {
    color: #a02b26;
  }
  .delete-confirmation {
    grid-column: 1 / -1;
    background: #f7e9e5;
    padding: 0.7rem 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    font-size: 0.875rem;
    line-height: 1.6;
  }
  .delete-confirmation > div {
    display: flex;
    gap: 1rem;
    flex-shrink: 0;
  }
  .empty-state {
    text-align: center;
    padding: 4rem 1rem;
    border-top: 1px solid #dfe2d7;
  }
  .empty-state h3 {
    font-size: 1.375rem;
    font-weight: 500;
    letter-spacing: -0.025em;
  }
  .empty-state p {
    color: #64685f;
    line-height: 1.65;
  }
  .empty-state button {
    margin-top: 1rem;
  }
  .character-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 2.5rem 2rem;
  }
  .character-open {
    display: block;
    width: 100%;
    border: 0;
    padding: 0;
    background: none;
    text-align: left;
    cursor: pointer;
    color: inherit;
  }
  .character-image {
    aspect-ratio: 4 / 4.7;
    overflow: hidden;
    display: grid;
    place-items: center;
  }
  .character-image img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.25s ease;
  }
  .character-open:hover img {
    transform: scale(1.025);
  }
  .character-image > span {
    font-size: 0.875rem;
  }
  .character-open h3 {
    margin: 1.1rem 0 0.35rem;
    font-size: 1.2rem;
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }
  .character-open p {
    margin: 0;
    color: #62685a;
    font-size: 0.875rem;
  }
  .press-badge {
    display: inline-block;
    margin: 0 0 8px;
    padding: 4px 8px;
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.3;
  }
  .character-actions {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 0.45rem;
  }
  .character-confirmation {
    flex-direction: column;
    align-items: flex-start;
    margin-top: 0.5rem;
  }
  .inbox {
    border-top: 1px solid #cdd1c5;
  }
  .inbox-row {
    width: 100%;
    display: flex;
    gap: 1.25rem;
    align-items: center;
    background: none;
    border: 0;
    border-bottom: 1px solid #dfe2d7;
    padding: 1.35rem 1rem;
    text-align: left;
    font: inherit;
    color: #161813;
    cursor: pointer;
  }
  .inbox-row:hover {
    background: #eff1e9;
  }
  .has-unread {
    background: var(--accent-soft);
  }
  .conversation-avatar {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    background: #f1e4d9;
    flex-shrink: 0;
  }
  .conversation-avatar.group {
    background: #191c16;
    color: var(--accent);
    font-weight: 600;
    font-size: 1.4rem;
  }
  .conversation-text {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .conversation-text strong {
    font-size: 0.9375rem;
    font-weight: 500;
  }
  .has-unread .conversation-text strong {
    font-weight: 700;
  }
  .conversation-text > span {
    font-size: 0.875rem;
    color: #62685a;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .conversation-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.5rem;
  }
  .conversation-meta time {
    font-size: 0.75rem;
    color: #62685a;
  }
  .unread-count {
    min-width: 23px;
    height: 23px;
    display: grid;
    place-items: center;
    font-size: 0.75rem;
    background: var(--accent);
    color: #241409;
    font-weight: 600;
    border-radius: 50%;
    padding: 0 0.25rem;
    box-sizing: border-box;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  @media (prefers-reduced-motion: reduce) {
    .character-image img {
      transition: none;
    }
  }
  @media (max-width: 1000px) {
    .admin {
      padding: 2.5rem 2rem 5rem;
    }
    .table-head,
    .participant-row {
      grid-template-columns: 1fr 1fr;
    }
    .table-head span:last-child {
      display: none;
    }
    .row-actions {
      grid-column: 1 / -1;
      justify-content: flex-start;
      gap: 1.5rem;
    }
    .participant-form {
      flex-wrap: wrap;
    }
    .participant-form .form-actions {
      width: 100%;
      justify-content: flex-end;
    }
    .character-grid {
      gap: 2rem 1.25rem;
    }
  }
  @media (max-width: 700px) {
    .admin {
      padding: 2rem 0 5rem;
    }
    .admin-header {
      flex-direction: column;
      align-items: stretch;
      gap: 2rem;
    }
    .game-controls {
      max-width: none;
      min-width: 0;
    }
    .admin-nav {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
      margin-bottom: 2rem;
    }
    .admin-nav > button {
      font-size: 0.8125rem;
      white-space: normal;
      min-width: 0;
    }
    .section-title {
      align-items: flex-start;
      flex-direction: column;
      gap: 1.25rem;
    }
    .section-title > button {
      align-self: stretch;
    }
    .inline-form {
      flex-direction: column;
      align-items: stretch;
      padding: 1.1rem;
      gap: 1.25rem;
    }
    .form-actions {
      justify-content: flex-end;
      flex-wrap: wrap;
    }
    .code-panel {
      flex-direction: column;
      align-items: stretch;
      gap: 1rem;
    }
    .code-actions {
      flex-direction: row;
      gap: 1rem;
      justify-content: space-between;
    }
    .delete-confirmation {
      flex-direction: column;
      align-items: flex-start;
    }
    .character-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .character-actions {
      flex-wrap: wrap;
      gap: 0;
    }
    .character-open h3 {
      font-size: 1rem;
    }
    .inbox-row {
      gap: 0.75rem;
      padding: 1.1rem 0;
    }
    .conversation-avatar {
      width: 40px;
      height: 40px;
    }
    .conversation-meta time {
      max-width: 75px;
      text-align: right;
      line-height: 1.5;
    }
  }
  @media (max-width: 380px) {
    .admin-nav span {
      margin-left: 0.1rem;
      padding: 0.1rem 0.25rem;
    }
    .character-grid {
      gap: 1.5rem 1rem;
    }
    .form-actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
  }
</style>
