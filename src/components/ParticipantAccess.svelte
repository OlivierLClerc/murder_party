<script lang="ts">
  import { untrack } from 'svelte';
  import type { Character, Participant } from '../lib/types';

  let {
    participant,
    character,
    participants,
    characters,
    busy,
    onSave,
    onCode,
    onRemove,
    onClose,
  }: {
    participant?: Participant;
    character?: Character;
    participants: Participant[];
    characters: Character[];
    busy: boolean;
    onSave: (data: { id?: string; firstName: string; characterId: string | null }) => Promise<void>;
    onCode: (participant: Participant, action: 'regenerate' | 'revoke') => Promise<void>;
    onRemove: (participant: Participant) => Promise<void>;
    onClose: () => void;
  } = $props();
  let participantId = $state(untrack(() => participant?.id || ''));
  let firstName = $state(untrack(() => participant?.firstName || ''));
  let characterId = $state(untrack(() => character?.id || participant?.characterId || ''));
  let confirming = $state(false);
  const availablePlayers = $derived(
    participants.filter(
      (person) => !person.characterId || !characters.some((item) => item.id === person.characterId),
    ),
  );

  function choosePlayer(id: string) {
    if (busy) return;
    participantId = id;
    firstName = participants.find((person) => person.id === id)?.firstName || '';
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    await onSave({ id: participantId || undefined, firstName, characterId: characterId || null });
  }
</script>

<section
  class="access-panel"
  aria-label={`Gestion de l’accès de ${participant?.firstName || character?.name || 'ce joueur'}`}
>
  <form onsubmit={save}>
    <fieldset disabled={busy}>
      {#if !participant && availablePlayers.length}
        <label class="field">
          Joueur
          <select
            value={participantId}
            onchange={(event) => choosePlayer(event.currentTarget.value)}
          >
            <option value="">Nouveau joueur</option>
            {#each availablePlayers as person (person.id)}
              <option value={person.id}>{person.firstName}</option>
            {/each}
          </select>
        </label>
      {/if}
      <label class="field">
        Prénom réel
        <input required maxlength="80" autocomplete="given-name" bind:value={firstName} />
      </label>
      <label class="field">
        Personnage
        <select bind:value={characterId}>
          <option value="">Sans personnage</option>
          {#each characters as item (item.id)}
            <option
              value={item.id}
              disabled={participants.some(
                (person) => person.characterId === item.id && person.id !== participantId,
              )}
            >
              {item.name}
            </option>
          {/each}
        </select>
      </label>
      <div class="form-actions">
        <button type="button" class="secondary" onclick={onClose}>Fermer</button>
        <button class="primary">
          {busy ? 'Enregistrement…' : participantId ? 'Enregistrer' : 'Créer l’accès'}
        </button>
      </div>
    </fieldset>
  </form>
  {#if participant}
    <div class="access-actions">
      <button type="button" disabled={busy} onclick={() => onCode(participant!, 'regenerate')}>
        Nouveau code
      </button>
      {#if participant.active}
        <button type="button" disabled={busy} onclick={() => onCode(participant!, 'revoke')}>
          Révoquer
        </button>
      {/if}
      <button type="button" class="danger-text" disabled={busy} onclick={() => (confirming = true)}>
        Retirer
      </button>
    </div>
    {#if confirming}
      <div class="remove-confirmation">
        <p>Retirer {participant.firstName} de cette partie et supprimer son accès ?</p>
        <div>
          <button type="button" disabled={busy} onclick={() => (confirming = false)}>
            Annuler
          </button>
          <button
            type="button"
            class="danger-text"
            disabled={busy}
            onclick={() => onRemove(participant!)}
          >
            Confirmer le retrait
          </button>
        </div>
      </div>
    {/if}
  {/if}
</section>

<style>
  .access-panel {
    margin-top: 12px;
    padding: 18px 14px;
    border: 1px solid #d6d3cb;
    background: #f0eee8;
    min-width: 0;
  }
  fieldset {
    display: grid;
    gap: 14px;
    min-width: 0;
    padding: 0;
    margin: 0;
    border: 0;
  }
  .field {
    margin: 0;
    min-width: 0;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    font-size: 1rem;
  }
  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
  }
  .form-actions button {
    flex: 1;
    padding-inline: 12px;
  }
  .access-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    border-top: 1px solid #d6d3cb;
    margin-top: 16px;
    padding-top: 8px;
  }
  .access-actions button,
  .remove-confirmation button {
    padding: 10px 0;
    min-height: 44px;
    border: 0;
    background: none;
    font-size: 0.8125rem;
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .danger-text {
    color: #a02b26;
  }
  .remove-confirmation {
    margin-top: 10px;
    padding: 12px;
    background: #f7e9e5;
  }
  .remove-confirmation p {
    margin: 0 0 8px;
    font-size: 0.8125rem;
    line-height: 1.6;
  }
  .remove-confirmation > div {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
