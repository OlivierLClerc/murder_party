<script lang="ts">
  import { untrack } from 'svelte';
  import type { Character, Repository } from '../lib/types';
  import { validateImage } from '../lib/images';
  import CharacterSheet from './CharacterSheet.svelte';

  let {
    character,
    repository,
    onSave,
    onCancel,
  }: {
    character: Character;
    repository: Repository;
    onSave: () => Promise<void>;
    onCancel: () => void;
  } = $props();

  let draft = $state<Character>(
    untrack(() => ({ isPress: false, ...JSON.parse(JSON.stringify(character)) })),
  );
  let preview = $state(false);
  let busy = $state(false);
  let error = $state('');
  let portraitFile = $state<File | undefined>();
  let portraitPreview = $state('');
  const shownCharacter = $derived({ ...draft, portrait: portraitPreview || draft.portrait });

  $effect(() => {
    const url = portraitPreview;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  });

  function choosePortrait(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      validateImage(file);
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'Cette image ne peut pas être utilisée.';
      input.value = '';
      return;
    }
    error = '';
    portraitFile = file;
    portraitPreview = URL.createObjectURL(file);
  }

  function move<T>(items: T[], index: number, direction: number): T[] {
    const next = [...items];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return items;
    [next[index], next[destination]] = [next[destination], next[index]];
    return next;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    let textSaved = false;
    try {
      if (!draft.name.trim() || !draft.firstName.trim())
        throw new Error('Renseignez le nom et le prénom du personnage.');
      if (!Number.isInteger(draft.age) || draft.age < 0 || draft.age > 150)
        throw new Error('L’âge doit être compris entre 0 et 150 ans.');
      if (draft.objectives.some((item) => !Number.isInteger(item.points) || item.points < 0))
        throw new Error('Chaque objectif doit avoir un nombre entier de points positif ou nul.');
      const saved = JSON.parse(JSON.stringify(draft)) as Character;
      saved.name = saved.name.trim();
      saved.firstName = saved.firstName.trim();
      await repository.saveCharacter(saved);
      textSaved = true;
      if (portraitFile) {
        saved.portrait = await repository.uploadPortrait(saved.gameId, saved.id, portraitFile);
        await repository.saveCharacter(saved);
      }
      await onSave();
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : 'Réessayez dans quelques instants.';
      error =
        textSaved && portraitFile
          ? `Les informations ont été enregistrées, mais le portrait n’a pas pu être finalisé. ${detail}`
          : detail;
    } finally {
      busy = false;
    }
  }
</script>

<section class="editor" aria-labelledby="editor-heading">
  <header class="editor-header">
    <div>
      <p class="eyebrow">Fiche personnage</p>
      <h2 id="editor-heading">{draft.name || 'Nouveau personnage'}</h2>
    </div>
    <div class="editor-actions">
      <button type="button" class="secondary" onclick={() => (preview = !preview)}>
        {preview ? 'Revenir à l’éditeur' : 'Aperçu de la fiche'}
      </button>
      <button type="button" class="text-button" onclick={onCancel} disabled={busy}>Fermer</button>
    </div>
  </header>

  {#if preview}
    <div class="preview-notice">Aperçu — les modifications ne sont pas encore enregistrées.</div>
    <CharacterSheet character={shownCharacter} />
  {:else}
    <form onsubmit={save}>
      <section class="editor-section identity-section" aria-labelledby="identity-heading">
        <div class="section-heading">
          <h3 id="identity-heading">Identité</h3>
          <p>Les informations affichées sur la fiche du participant.</p>
        </div>
        <div class="identity-fields">
          <div class="portrait-control">
            {#if portraitPreview || draft.portrait}<img
                src={portraitPreview || draft.portrait}
                alt="Portrait du personnage"
              />{:else}<div class="portrait-empty">Portrait</div>{/if}
            <label class="upload-label">
              Choisir un portrait<input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onchange={choosePortrait}
                disabled={busy}
              />
            </label>
            <small>JPG, PNG ou WebP · 15 Mo maximum</small>
          </div>
          <div class="field-grid">
            <label class="field wide">
              Nom du personnage<input
                required
                maxlength="100"
                bind:value={draft.name}
                placeholder="Nom du personnage"
              />
            </label>
            <label class="field">
              Prénom<input required maxlength="80" bind:value={draft.firstName} />
            </label>
            <label class="field">
              Sexe<input maxlength="60" bind:value={draft.sex} placeholder="À renseigner" />
            </label>
            <label class="field">
              Âge<input required type="number" min="0" max="150" step="1" bind:value={draft.age} />
            </label>
            <label class="field">
              Couleur d’accent
              <div class="color-field">
                <input type="color" bind:value={draft.accent} aria-label="Couleur d’accent" /><span>
                  {draft.accent}
                </span>
              </div>
            </label>
            <label class="press-option">
              <input type="checkbox" bind:checked={draft.isPress} disabled={busy} />
              <span>Membre de la presse</span>
            </label>
          </div>
        </div>
      </section>

      <section class="editor-section" aria-labelledby="narrative-heading">
        <div class="section-heading">
          <h3 id="narrative-heading">Récit</h3>
          <p>
            Plusieurs paragraphes sont possibles. Mise en forme : **gras**, *italique* et listes
            avec « - ».
          </p>
        </div>
        <div class="narrative-fields">
          <label class="field">
            Contexte<textarea rows="8" bind:value={draft.context} placeholder="Lorem ipsum…"
            ></textarea>
          </label>
          <label class="field">
            Le jour J<textarea rows="7" bind:value={draft.dayOf} placeholder="Lorem ipsum…"
            ></textarea>
          </label>
        </div>
      </section>

      <section class="editor-section" aria-labelledby="relations-heading">
        <div class="section-heading">
          <h3 id="relations-heading">Tes relations</h3>
          <p>Ajoutez les relations dans l’ordre souhaité.</p>
        </div>
        <div class="entry-list">
          {#each draft.relations as relation, index (relation.id)}
            <div class="entry">
              <div class="entry-fields">
                <label class="field">
                  Personnage<input maxlength="100" bind:value={relation.name} />
                </label><label class="field">
                  Relation<textarea rows="3" bind:value={relation.description}></textarea>
                </label>
              </div>
              <div class="entry-tools">
                <button
                  type="button"
                  disabled={index === 0}
                  onclick={() => (draft.relations = move(draft.relations, index, -1))}
                  aria-label={`Monter la relation ${index + 1}`}
                >
                  Monter
                </button><button
                  type="button"
                  disabled={index === draft.relations.length - 1}
                  onclick={() => (draft.relations = move(draft.relations, index, 1))}
                  aria-label={`Descendre la relation ${index + 1}`}
                >
                  Descendre
                </button><button
                  type="button"
                  class="danger-text"
                  onclick={() =>
                    (draft.relations = draft.relations.filter((item) => item.id !== relation.id))}
                  aria-label={`Retirer la relation ${index + 1}`}
                >
                  Retirer
                </button>
              </div>
            </div>
          {/each}
          <button
            type="button"
            class="add-entry"
            onclick={() =>
              draft.relations.push({ id: crypto.randomUUID(), name: '', description: '' })}
          >
            + Ajouter une relation
          </button>
        </div>
      </section>

      <section class="editor-section" aria-labelledby="secrets-heading">
        <div class="section-heading">
          <h3 id="secrets-heading">Tes informations confidentielles</h3>
          <p>Ces informations seront visibles uniquement par ce participant et vous.</p>
        </div>
        <div class="entry-list">
          {#each draft.secrets as secret, index (secret.id)}
            <div class="entry">
              <label class="field entry-fields">
                Information {index + 1}<textarea rows="3" bind:value={secret.description}
                ></textarea>
              </label>
              <div class="entry-tools">
                <button
                  type="button"
                  disabled={index === 0}
                  onclick={() => (draft.secrets = move(draft.secrets, index, -1))}
                  aria-label={`Monter l’information ${index + 1}`}
                >
                  Monter
                </button><button
                  type="button"
                  disabled={index === draft.secrets.length - 1}
                  onclick={() => (draft.secrets = move(draft.secrets, index, 1))}
                  aria-label={`Descendre l’information ${index + 1}`}
                >
                  Descendre
                </button><button
                  type="button"
                  class="danger-text"
                  onclick={() =>
                    (draft.secrets = draft.secrets.filter((item) => item.id !== secret.id))}
                  aria-label={`Retirer l’information ${index + 1}`}
                >
                  Retirer
                </button>
              </div>
            </div>
          {/each}
          <button
            type="button"
            class="add-entry"
            onclick={() => draft.secrets.push({ id: crypto.randomUUID(), description: '' })}
          >
            + Ajouter une information
          </button>
        </div>
      </section>

      <section class="editor-section" aria-labelledby="objectives-heading">
        <div class="section-heading">
          <h3 id="objectives-heading">Tes objectifs</h3>
          <p>Les points sont affichés à titre informatif.</p>
        </div>
        <div class="entry-list">
          {#each draft.objectives as objective, index (objective.id)}
            <div class="entry">
              <div class="entry-fields objective-fields">
                <label class="field">
                  Objectif {index + 1}<textarea rows="3" bind:value={objective.description}
                  ></textarea>
                </label><label class="field points">
                  Points<input
                    type="number"
                    required
                    min="0"
                    step="1"
                    bind:value={objective.points}
                  />
                </label>
              </div>
              <div class="entry-tools">
                <button
                  type="button"
                  disabled={index === 0}
                  onclick={() => (draft.objectives = move(draft.objectives, index, -1))}
                  aria-label={`Monter l’objectif ${index + 1}`}
                >
                  Monter
                </button><button
                  type="button"
                  disabled={index === draft.objectives.length - 1}
                  onclick={() => (draft.objectives = move(draft.objectives, index, 1))}
                  aria-label={`Descendre l’objectif ${index + 1}`}
                >
                  Descendre
                </button><button
                  type="button"
                  class="danger-text"
                  onclick={() =>
                    (draft.objectives = draft.objectives.filter(
                      (item) => item.id !== objective.id,
                    ))}
                  aria-label={`Retirer l’objectif ${index + 1}`}
                >
                  Retirer
                </button>
              </div>
            </div>
          {/each}
          <button
            type="button"
            class="add-entry"
            onclick={() =>
              draft.objectives.push({ id: crypto.randomUUID(), description: '', points: 1 })}
          >
            + Ajouter un objectif
          </button>
        </div>
      </section>
      <footer class="save-bar">
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <div>
          <button type="button" class="secondary" disabled={busy} onclick={onCancel}>
            Annuler
          </button><button class="primary" disabled={busy}>
            {busy ? 'Enregistrement…' : 'Enregistrer la fiche'}
          </button>
        </div>
      </footer>
    </form>
  {/if}
</section>

<style>
  .editor {
    min-width: 0;
  }
  .editor-header {
    display: flex;
    justify-content: space-between;
    gap: 1.5rem;
    align-items: center;
    padding-bottom: 2rem;
    border-bottom: 1px solid #dcded6;
  }
  .eyebrow {
    font-size: 0.75rem;
    letter-spacing: 0.13em;
    text-transform: uppercase;
    margin: 0 0 0.65rem;
    color: #65665f;
  }
  h2 {
    font-size: clamp(1.7rem, 3vw, 2.5rem);
    margin: 0;
    letter-spacing: -0.05em;
  }
  .editor-actions {
    display: flex;
    gap: 1rem;
    align-items: center;
    flex-shrink: 0;
  }
  .editor-section {
    display: grid;
    grid-template-columns: minmax(180px, 1fr) minmax(0, 2.5fr);
    gap: 3rem;
    padding: 2.5rem 0;
    border-bottom: 1px solid #dcded6;
  }
  h3 {
    margin: 0 0 0.65rem;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .section-heading p {
    max-width: 25ch;
    margin: 0;
    color: #65665f;
    line-height: 1.6;
    font-size: 0.875rem;
  }
  .identity-fields {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    gap: 2rem;
  }
  .portrait-control img,
  .portrait-empty {
    width: 150px;
    height: 190px;
    object-fit: cover;
    background: #e6e9df;
  }
  .portrait-empty {
    display: grid;
    place-items: center;
    color: #63685b;
    font-size: 0.875rem;
  }
  .upload-label {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 44px;
    margin-top: 0.5rem;
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }
  .upload-label input {
    position: absolute;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .upload-label:focus-within {
    outline: 2px solid #171914;
    outline-offset: 3px;
  }
  small {
    color: #65665f;
    font-size: 0.75rem;
    line-height: 1.5;
    display: block;
  }
  .field-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.25rem;
    align-content: start;
  }
  .field.wide {
    grid-column: 1 / -1;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    font-size: 0.875rem;
    font-weight: 500;
  }
  input:not([type='color'], [type='file'], [type='checkbox']),
  textarea {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid #c8cbc2;
    border-radius: 0;
    padding: 0.8rem;
    background: #fff;
    color: #161813;
    font: inherit;
    font-size: 1rem;
  }
  textarea {
    resize: vertical;
    min-height: 90px;
    line-height: 1.65;
  }
  .press-option {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    width: fit-content;
    font-size: 0.875rem;
    cursor: pointer;
  }
  .press-option input {
    width: 18px;
    height: 18px;
    min-height: 0;
    margin: 0;
    padding: 0;
    accent-color: var(--accent);
  }
  .color-field {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    height: 47px;
    font-size: 0.875rem;
  }
  input[type='color'] {
    height: 44px;
    width: 48px;
    padding: 0;
    border: 0;
    cursor: pointer;
    background: transparent;
  }
  .narrative-fields,
  .entry-list,
  .entry-fields {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    min-width: 0;
  }
  .entry {
    display: flex;
    gap: 1rem;
    padding: 0 0 1.5rem;
    border-bottom: 1px solid #e6e8df;
  }
  .entry-fields {
    flex: 1;
  }
  .entry-tools {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
  }
  .entry-tools button,
  .text-button {
    min-height: 44px;
    border: 0;
    background: transparent;
    font-size: 0.875rem;
    padding: 0.5rem 0.65rem;
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }
  .danger-text {
    color: #a02b26;
  }
  .add-entry {
    min-height: 48px;
    padding: 0.8rem 1rem;
    border: 1px dashed #a3a99b;
    background: transparent;
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    text-align: left;
  }
  .add-entry:hover {
    background: #eef0e8;
  }
  .objective-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 80px;
    gap: 1rem;
  }
  .save-bar {
    padding: 1.5rem 0;
    background: #f8f8f5;
  }
  .save-bar > div {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
  }
  .preview-notice {
    margin: 1.5rem 0;
    padding: 1rem;
    background: #e8eedb;
    font-size: 0.875rem;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  @media (max-width: 800px) {
    .editor-section {
      grid-template-columns: 1fr;
      gap: 1.5rem;
    }
    .section-heading p {
      max-width: 60ch;
    }
    .editor-header {
      align-items: flex-start;
      flex-direction: column;
    }
    .editor-actions {
      width: 100%;
      justify-content: space-between;
    }
  }
  @media (max-width: 480px) {
    .identity-fields {
      grid-template-columns: 1fr;
    }
    .portrait-control {
      display: grid;
      grid-template-columns: 120px 1fr;
      gap: 0.5rem 1rem;
      align-items: center;
    }
    .portrait-control img,
    .portrait-empty {
      width: 120px;
      height: 150px;
      grid-row: span 2;
    }
    .upload-label {
      align-self: end;
    }
    .portrait-control small {
      align-self: start;
    }
    .entry {
      flex-direction: column;
    }
    .entry-tools {
      flex-direction: row;
      justify-content: flex-start;
      gap: 0.4rem;
    }
    .field-grid {
      gap: 1rem;
    }
    .save-bar > div {
      justify-content: stretch;
    }
    .save-bar button {
      flex: 1;
    }
  }
</style>
