<script lang="ts">
  import type { Game, Repository, RuleSection } from '../lib/types';
  import { gameRules, normalizeGameRules, MAX_RULE_SECTIONS } from '../lib/rules';
  import RichText from './RichText.svelte';

  let {
    game,
    canEdit = false,
    repository,
    onSave,
  }: {
    game: Game;
    canEdit?: boolean;
    repository: Repository;
    onSave: () => Promise<void>;
  } = $props();
  let sections = $derived(gameRules(game));
  let editing = $state(false);
  let draft = $state<RuleSection[]>([]);
  let editBase: RuleSection[] = [];
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');

  function edit() {
    draft = sections.map((section) => ({ ...section }));
    editBase = sections.map((section) => ({ ...section }));
    error = '';
    notice = '';
    editing = true;
  }
  function move(index: number, direction: number) {
    const next = [...draft];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]];
    draft = next;
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !canEdit) return;
    busy = true;
    error = '';
    try {
      if (JSON.stringify(sections) !== JSON.stringify(editBase))
        throw new Error(
          'Les règles ont changé depuis l’ouverture de cet éditeur. Conservez votre texte, puis annulez et rouvrez l’éditeur pour consulter la dernière version.',
        );
      await repository.saveGameRules(game.id, normalizeGameRules(draft), editBase);
      await onSave();
      editing = false;
      notice = 'Les règles ont été enregistrées.';
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'Impossible d’enregistrer les règles.';
    } finally {
      busy = false;
    }
  }
</script>

<article class="game-rules" aria-labelledby="rules-heading">
  <header class="rules-header">
    <h1 id="rules-heading">Règles du jeu</h1>
    {#if canEdit && !editing}
      <button class="primary" onclick={edit}>Modifier les règles</button>
    {/if}
  </header>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if canEdit && editing}
    <form onsubmit={save} aria-label="Modifier les règles du jeu" aria-busy={busy}>
      <p class="editor-note">
        Ces informations sont visibles par tous les participants de la partie.
      </p>
      {#each draft as section, index (section.id)}
        <fieldset class="rule-editor" disabled={busy}>
          <legend>Section {index + 1}</legend>
          <label class="field">
            Titre de la section
            <input required maxlength="120" bind:value={section.title} />
          </label>
          <label class="field">
            Contenu
            <textarea rows="7" maxlength="50000" bind:value={section.content}></textarea>
          </label>
          <div class="section-actions">
            <button
              type="button"
              class="text-action"
              disabled={index === 0}
              aria-label={`Monter la section ${index + 1}`}
              onclick={() => move(index, -1)}
            >
              ↑ Monter
            </button>
            <button
              type="button"
              class="text-action"
              disabled={index === draft.length - 1}
              aria-label={`Descendre la section ${index + 1}`}
              onclick={() => move(index, 1)}
            >
              ↓ Descendre
            </button>
            <button
              type="button"
              class="text-action remove"
              aria-label={`Supprimer la section ${index + 1}`}
              onclick={() => (draft = draft.filter((item) => item.id !== section.id))}
            >
              Supprimer
            </button>
          </div>
        </fieldset>
      {/each}
      <div class="editor-toolbar">
        <button
          type="button"
          class="secondary"
          disabled={busy || draft.length >= MAX_RULE_SECTIONS}
          onclick={() => (draft = [...draft, { id: crypto.randomUUID(), title: '', content: '' }])}
        >
          Ajouter une section
        </button>
        <p>Paragraphes, **gras**, *italique* et listes avec « - ».</p>
      </div>
      <div class="save-actions">
        <button
          type="button"
          class="secondary"
          disabled={busy}
          onclick={() => {
            editing = false;
            error = '';
          }}
        >
          Annuler
        </button>
        <button class="primary" disabled={busy}>
          {busy ? 'Enregistrement…' : 'Enregistrer les règles'}
        </button>
      </div>
    </form>
  {:else if sections.length}
    <div class="rules-layout">
      <nav class="rules-index" aria-label="Sections des règles du jeu">
        {#each sections as section, index (section.id)}
          <a href={`#regle-${section.id}`}>
            <span>{String(index + 1).padStart(2, '0')}</span>{section.title}
          </a>
        {/each}
      </nav>
      <div class="rules-content">
        {#each sections as section (section.id)}
          <section id={`regle-${section.id}`} aria-labelledby={`regle-titre-${section.id}`}>
            <h2 id={`regle-titre-${section.id}`}>{section.title}</h2>
            {#if section.content.trim()}<RichText text={section.content} />
            {:else}<p class="muted">À renseigner par le maître du jeu.</p>{/if}
          </section>
        {/each}
      </div>
    </div>
  {:else}
    <p class="empty-rules">Le maître du jeu n’a pas encore ajouté de règles.</p>
  {/if}
</article>

<style>
  .game-rules {
    max-width: 1120px;
    margin: auto;
    padding: 48px 0 56px;
  }
  .rules-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 24px;
    padding-bottom: 36px;
    border-bottom: 1px solid #dcdcd7;
  }
  h1 {
    font-size: clamp(2.4rem, 5vw, 4.2rem);
    line-height: 1.1;
    font-weight: 550;
    letter-spacing: -0.055em;
    margin: 0;
  }
  .rules-header button {
    flex-shrink: 0;
  }
  .rules-layout {
    display: grid;
    grid-template-columns: minmax(140px, 0.6fr) minmax(0, 2fr);
    gap: clamp(32px, 6vw, 90px);
    padding-top: 40px;
  }
  .rules-index {
    display: flex;
    flex-direction: column;
    align-self: start;
    gap: 4px;
    position: sticky;
    top: 130px;
  }
  .rules-index a {
    display: flex;
    align-items: baseline;
    gap: 14px;
    padding: 12px 0;
    font-size: 0.875rem;
    line-height: 1.5;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .rules-index a:hover {
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .rules-index span {
    color: #a64e0c;
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .rules-content section {
    padding-bottom: 38px;
    scroll-margin-top: 130px;
    overflow-wrap: anywhere;
    line-height: 1.85;
    color: #53534e;
  }
  .rules-content section + section {
    border-top: 1px solid #deded7;
    padding-top: 38px;
  }
  h2 {
    font-size: 1.6rem;
    line-height: 1.3;
    font-weight: 550;
    letter-spacing: -0.035em;
    margin: 0 0 20px;
    color: #181817;
  }
  .muted,
  .empty-rules {
    font-size: 0.95rem;
    line-height: 1.7;
    color: #737369;
  }
  .empty-rules {
    padding-top: 32px;
  }
  .notice {
    margin: 24px 0 0;
    color: #65310d;
    font-size: 0.875rem;
  }
  .editor-note {
    color: #737369;
    line-height: 1.6;
    margin: 26px 0;
    font-size: 0.875rem;
  }
  .rule-editor {
    border: 0;
    border-top: 1px solid #dcdcd7;
    margin: 28px 0;
    padding: 24px 0 0;
    min-width: 0;
  }
  legend {
    padding: 0 15px 0 0;
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    font-weight: 600;
  }
  .section-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
  }
  .text-action {
    background: none;
    border: 0;
    padding: 10px 0;
    min-height: 44px;
    font-size: 0.8rem;
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .remove {
    margin-left: auto;
    color: #9b3229;
  }
  .editor-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px 24px;
  }
  .editor-toolbar p {
    color: #737369;
    font-size: 0.8rem;
    line-height: 1.6;
  }
  .save-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 40px;
    border-top: 1px solid #dcdcd7;
    padding-top: 24px;
  }
  @media (max-width: 680px) {
    .game-rules {
      padding-top: 28px;
    }
    .rules-header {
      align-items: flex-start;
      flex-direction: column;
      padding-bottom: 26px;
    }
    .rules-layout {
      display: block;
      padding-top: 16px;
    }
    .rules-index {
      position: static;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 4px 24px;
      padding-bottom: 22px;
      margin-bottom: 28px;
      border-bottom: 1px solid #dcdcd7;
    }
    .rules-index a {
      min-height: 44px;
      gap: 8px;
    }
    .rules-content section {
      scroll-margin-top: 92px;
    }
    .save-actions {
      flex-wrap: wrap;
    }
    .save-actions button {
      flex: 1;
    }
  }
</style>
