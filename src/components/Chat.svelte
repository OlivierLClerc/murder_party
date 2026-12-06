<script lang="ts">
  import { tick, onDestroy, untrack } from 'svelte';
  import type { Conversation, Identity, Message, Repository } from '../lib/types';
  import {
    MESSAGE_PAGE_SIZE,
    mergeMessages,
    messageCursor,
    reconcileMessageHistory,
  } from '../lib/messages';
  import { validateImage } from '../lib/images';
  let {
    conversation,
    identity,
    repository,
    revision,
    onRead,
    canSend = true,
  }: {
    conversation: Conversation;
    identity: Identity;
    repository: Repository;
    revision: number;
    onRead: () => void;
    canSend?: boolean;
  } = $props();
  type Pending = {
    id: string;
    body: string;
    file?: File;
    preview?: string;
    anonymous: boolean;
    failed: boolean;
    sending: boolean;
  };
  let messages = $state<Message[]>([]);
  let pending = $state<Pending[]>([]);
  let draft = $state('');
  let anonymous = $state(false);
  let file = $state<File>();
  let preview = $state('');
  let error = $state('');
  let loading = $state(true);
  let loadingOlder = $state(false);
  let hasOlder = $state(true);
  let busy = $state(false);
  let scroller: HTMLDivElement;
  let fileInput = $state<HTMLInputElement>();
  let newMessages = $state(false);
  let zoom = $state<{ url: string; name: string } | null>(null);
  let dialog = $state<HTMLDialogElement>();
  let readThrough = '';
  let sequence = 0;
  let refreshing = false;
  let refreshRequested = false;
  let destroyed = false;
  function nearBottom() {
    return !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  }
  async function bottom() {
    await tick();
    scroller?.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
    newMessages = false;
  }
  async function markVisible() {
    const last = messages.at(-1);
    if (!last || readThrough === last.createdAt || document.hidden || !nearBottom()) return;
    readThrough = last.createdAt;
    try {
      await repository.markRead(conversation.id, last.createdAt);
      onRead();
    } catch {
      readThrough = '';
    }
  }
  async function refresh() {
    if (destroyed) return;
    if (refreshing) {
      refreshRequested = true;
      return;
    }
    refreshing = true;
    try {
      do {
        refreshRequested = false;
        const request = sequence;
        const stick = nearBottom();
        const previousLast = messages.at(-1)?.id;
        try {
          const result = await reconcileMessageHistory(
            (before) => repository.messages(conversation.id, before),
            messages,
            () => request === sequence,
          );
          if (request !== sequence) return;
          const fresh = repository.refreshMessageImages
            ? await repository.refreshMessageImages(result.messages)
            : result.messages;
          if (request !== sequence) return;
          messages = mergeMessages(messages, fresh);
          const ids = new Set(messages.map((m) => m.id));
          pending = pending.filter((p) => {
            if (ids.has(p.id)) {
              if (p.preview) URL.revokeObjectURL(p.preview);
              return false;
            }
            return true;
          });
          if (loading || result.reachedStart) hasOlder = !result.reachedStart;
          loading = false;
          error = '';
          if (stick) await bottom();
          else if (messages.at(-1)?.id !== previousLast) newMessages = true;
          await markVisible();
        } catch (e) {
          if (request === sequence) {
            loading = false;
            error = e instanceof Error ? e.message : 'Impossible de charger les messages.';
          }
        }
      } while (refreshRequested && !destroyed);
    } finally {
      refreshing = false;
    }
  }
  $effect(() => {
    void revision;
    untrack(() => {
      void refresh();
    });
  });
  $effect(() => {
    if (zoom && dialog) dialog.showModal();
  });
  async function older() {
    if (!messages.length || loadingOlder) return;
    loadingOlder = true;
    const oldHeight = scroller.scrollHeight;
    try {
      const rows = await repository.messages(conversation.id, messageCursor(messages[0]));
      if (destroyed) return;
      messages = mergeMessages(rows, messages);
      hasOlder = rows.length >= MESSAGE_PAGE_SIZE;
      await tick();
      scroller.scrollTop += scroller.scrollHeight - oldHeight;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Chargement impossible.';
    } finally {
      loadingOlder = false;
    }
  }
  function chooseFile(event: Event) {
    const selected = (event.target as HTMLInputElement).files?.[0];
    if (!selected) return;
    try {
      validateImage(selected);
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'Cette image ne peut pas être envoyée.';
      if (fileInput) fileInput.value = '';
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    file = selected;
    preview = URL.createObjectURL(selected);
    error = '';
  }
  function clearFile() {
    if (preview) URL.revokeObjectURL(preview);
    file = undefined;
    preview = '';
    if (fileInput) fileInput.value = '';
  }
  async function deliver(item: Pending) {
    if (!canSend) {
      pending = pending.map((p) => (p.id === item.id ? { ...p, failed: true, sending: false } : p));
      error = 'Cette conversation est en lecture seule.';
      return;
    }
    pending = pending.map((p) => (p.id === item.id ? { ...p, sending: true, failed: false } : p));
    try {
      await repository.sendMessage(conversation.id, item.body, item.file, item.id, {
        anonymous: item.anonymous,
      });
      pending = pending.filter((p) => p.id !== item.id);
      if (item.preview) URL.revokeObjectURL(item.preview);
      await refresh();
      await bottom();
    } catch (e) {
      pending = pending.map((p) => (p.id === item.id ? { ...p, failed: true, sending: false } : p));
      error = e instanceof Error ? e.message : 'Le message n’a pas été envoyé.';
    }
  }
  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (!canSend || busy || (!draft.trim() && !file)) return;
    const item: Pending = {
      id: crypto.randomUUID(),
      body: draft.trim(),
      file,
      preview: file ? URL.createObjectURL(file) : undefined,
      anonymous: conversation.kind === 'press' || (conversation.kind === 'group' && anonymous),
      failed: false,
      sending: true,
    };
    pending = [...pending, item];
    draft = '';
    clearFile();
    error = '';
    busy = true;
    await bottom();
    try {
      await deliver(item);
    } finally {
      busy = false;
    }
  }
  function time(value: string) {
    return new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  function isOwn(message: Message) {
    return message.isOwn ?? message.senderId === identity.userId;
  }
  function senderLabel(message: Message) {
    if (message.isAnonymous) return isOwn(message) ? 'Vous · Anonyme' : 'Anonyme';
    return isOwn(message) ? 'Vous' : message.senderName;
  }
  function day(value: string) {
    return new Date(value).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  function onScroll() {
    if (nearBottom()) {
      newMessages = false;
      void markVisible();
    }
  }
  onDestroy(() => {
    destroyed = true;
    sequence++;
    if (preview) URL.revokeObjectURL(preview);
    pending.forEach((p) => {
      if (p.preview) URL.revokeObjectURL(p.preview);
    });
  });
</script>

<svelte:document
  onvisibilitychange={() => {
    if (!document.hidden) {
      void refresh();
    }
  }}
/>
<section class="chat" aria-label={conversation.title}>
  <header class="chat-header">
    <div class="chat-symbol">
      {conversation.kind === 'press' ? 'Pr' : conversation.kind === 'group' ? 'P' : 'MJ'}
    </div>
    <div>
      <h1>
        {conversation.kind === 'press'
          ? 'La presse'
          : conversation.kind === 'group'
            ? 'La conversation'
            : identity.role === 'gm'
              ? conversation.title
              : 'Le maître du jeu'}
      </h1>
    </div>
  </header>
  <div
    class="messages"
    bind:this={scroller}
    onscroll={onScroll}
    role="log"
    aria-label="Messages"
    aria-live="polite"
    aria-relevant="additions"
  >
    {#if loading}<p class="empty">Chargement des messages…</p>{:else}
      {#if hasOlder && messages.length}<button
          class="older"
          onclick={older}
          disabled={loadingOlder}
        >
          {loadingOlder ? 'Chargement…' : 'Messages précédents'}
        </button>{/if}
      {#if !messages.length && !pending.length}<div class="chat-empty">
          <p>{canSend ? 'Envoyez le premier message.' : 'Aucun message reçu.'}</p>
        </div>{/if}
      {#each messages as message, index (message.id)}
        {#if index === 0 || day(message.createdAt) !== day(messages[index - 1].createdAt)}<p
            class="day"
          >
            {day(message.createdAt)}
          </p>{/if}
        <div class="message" class:own={isOwn(message)}>
          <div class="message-content">
            <span class="sender">
              {senderLabel(message)}
            </span>
            <div class="bubble">
              {#each message.attachments as attachment (attachment.id)}<button
                  class="image-button"
                  onclick={() => (zoom = { url: attachment.url, name: attachment.name })}
                  aria-label={`Agrandir ${attachment.name}`}
                >
                  <img
                    src={attachment.url}
                    alt={attachment.name}
                    loading="lazy"
                    onload={() => {
                      if (nearBottom()) void bottom();
                    }}
                  />
                </button>{/each}{#if message.body}<p>{message.body}</p>{/if}<time
                datetime={message.createdAt}
              >
                {time(message.createdAt)}
              </time>
            </div>
          </div>
        </div>
      {/each}
      {#each pending as item (item.id)}<div class="message own">
          <div class="message-content">
            <span class="sender">{item.anonymous ? 'Vous · Anonyme' : 'Vous'}</span>
            <div class="bubble pending">
              {#if item.preview}<img
                  class="pending-image"
                  src={item.preview}
                  alt="Pièce jointe en cours d’envoi"
                />{/if}
              <p>{item.body}</p>
              {#if item.failed}<button
                  class="retry"
                  onclick={() => deliver(item)}
                  disabled={item.sending || !canSend}
                >
                  Échec de l’envoi · Réessayer
                </button>{:else}<span class="sending">Envoi en cours…</span>{/if}
            </div>
          </div>
        </div>{/each}
    {/if}
  </div>
  {#if newMessages}<button class="new-messages" onclick={bottom}>Nouveaux messages</button>{/if}
  {#if error}<div class="chat-error" role="alert">
      <span>{error}</span><button
        aria-label="Fermer le message d’erreur"
        onclick={() => (error = '')}
      >
        ×
      </button>
    </div>{/if}
  {#if canSend}
    <form class="composer" onsubmit={send}>
      {#if conversation.kind === 'group'}
        <label class="anonymous-option">
          <input type="checkbox" bind:checked={anonymous} />
          <span>Envoyer anonymement</span>
        </label>
      {:else if conversation.kind === 'press'}
        <label class="anonymous-option">
          <input type="checkbox" checked disabled />
          <span>Envoyer anonymement</span>
        </label>
      {/if}
      {#if preview}<div class="attachment-preview">
          <img src={preview} alt="Aperçu de la pièce jointe" /><span>{file?.name}</span><button
            type="button"
            onclick={clearFile}
            aria-label="Retirer l’image"
          >
            ×
          </button>
        </div>{/if}
      <div class="composer-row">
        <input
          class="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          bind:this={fileInput}
          onchange={chooseFile}
          tabindex="-1"
          aria-label="Choisir une image"
        /><button
          type="button"
          class="attach"
          onclick={() => fileInput?.click()}
          aria-label="Joindre une image"
          title="Joindre une image"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8" cy="8" r="1.5" /><path
              d="m3 17 5-5 4 4 4-6 5 7"
            />
          </svg>
        </button><textarea
          aria-label="Votre message"
          placeholder="Écrivez votre message…"
          bind:value={draft}
          rows="1"
          maxlength="5000"
          onkeydown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.isComposing &&
              window.matchMedia('(min-width: 681px)').matches
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}></textarea><button
          type="submit"
          class="send"
          disabled={busy || (!draft.trim() && !file)}
          aria-label="Envoyer le message"
        >
          Envoyer
        </button>
      </div>
    </form>
  {:else}
    <p class="read-only">Boîte de réception de la presse · Lecture seule</p>
  {/if}
</section>
{#if zoom}<dialog bind:this={dialog} onclose={() => (zoom = null)} aria-label="Image agrandie">
    <button
      class="close-lightbox"
      onclick={() => {
        dialog?.close();
        zoom = null;
      }}
    >
      Fermer ×
    </button><img src={zoom.url} alt={zoom.name} />
  </dialog>{/if}

<style>
  .chat {
    position: relative;
    display: flex;
    flex-direction: column;
    height: calc(100dvh - 220px);
    min-height: 480px;
    max-height: 1000px;
    max-width: 900px;
    margin: 20px auto 0;
    border-top: 1px solid #d5d5cd;
  }
  .chat-header {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 24px 0;
    border-bottom: 1px solid #deded7;
  }
  .chat-symbol {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    background: var(--accent);
    font-size: 1.1rem;
    letter-spacing: -0.05em;
    font-weight: 650;
    flex-shrink: 0;
  }
  .chat-header h1 {
    font-size: 1.24rem;
    font-weight: 550;
    letter-spacing: -0.035em;
    margin: 0;
  }
  .messages {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 18px 24px;
    scrollbar-width: thin;
  }
  .day {
    text-align: center;
    font-size: 0.66rem;
    color: #808075;
    margin: 24px 0;
  }
  .message {
    display: flex;
    margin: 0 0 20px;
  }
  .message.own {
    justify-content: flex-end;
  }
  .message-content {
    max-width: 78%;
    min-width: 80px;
  }
  .sender {
    display: block;
    font-size: 0.7rem;
    font-weight: 550;
    margin: 0 0 7px;
    color: #5e5e56;
  }
  .own .sender {
    text-align: right;
  }
  .bubble {
    background: #edede7;
    padding: 14px 16px 10px;
    border-radius: 0 12px 12px 12px;
  }
  .own .bubble {
    background: color-mix(in srgb, var(--accent) 18%, #f9f9f6);
    border-radius: 12px 0 12px 12px;
  }
  .bubble p {
    font-size: 0.94rem;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin: 0 0 6px;
  }
  .bubble time {
    font-size: 0.6rem;
    color: #727565;
    display: block;
    text-align: right;
  }
  .image-button {
    display: block;
    padding: 0;
    border: 0;
    background: none;
    max-width: 320px;
    margin-bottom: 8px;
  }
  .image-button img {
    display: block;
    width: 100%;
    max-height: 340px;
    object-fit: cover;
  }
  .chat-empty {
    display: grid;
    place-content: center;
    height: 100%;
    text-align: center;
    color: #818177;
  }
  .chat-empty p {
    font-size: 0.85rem;
  }
  .empty {
    text-align: center;
    padding: 40px;
    font-size: 0.85rem;
    color: #747469;
  }
  .older {
    display: block;
    margin: 14px auto;
    border: 0;
    background: transparent;
    padding: 12px 20px;
    font-size: 0.75rem;
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .composer {
    flex-shrink: 0;
    border-top: 1px solid #d5d5cd;
    padding: 18px 0 8px;
  }
  .read-only {
    flex-shrink: 0;
    margin: 0;
    padding: 20px 0 12px;
    border-top: 1px solid #d5d5cd;
    color: #5e5e56;
    font-size: 0.8125rem;
    text-align: center;
  }
  .composer-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .anonymous-option {
    display: flex;
    align-items: center;
    gap: 9px;
    width: fit-content;
    min-height: 36px;
    margin-bottom: 8px;
    color: #5e5e56;
    font-size: 0.8125rem;
    cursor: pointer;
  }
  .anonymous-option input {
    width: 17px;
    height: 17px;
    min-height: 0;
    padding: 0;
    margin: 0;
    accent-color: var(--accent);
  }
  .anonymous-option:has(input:disabled) {
    cursor: default;
  }
  .attach {
    background: none;
    padding: 12px;
    border: 0;
    min-height: 44px;
    display: grid;
    place-items: center;
  }
  .composer textarea {
    border: 0;
    background: #efefe9;
    resize: none;
    min-height: 48px;
    max-height: 130px;
    line-height: 1.5;
    padding: 13px 15px;
    font-size: 0.9rem;
  }
  .send {
    background: #1c1c19;
    color: #fff;
    padding: 15px 20px;
    min-height: 48px;
    border: 0;
    font-size: 0.8rem;
  }
  .attachment-preview {
    display: flex;
    align-items: center;
    gap: 15px;
    padding: 0 10px 15px;
    font-size: 0.75rem;
  }
  .attachment-preview img {
    width: 62px;
    height: 62px;
    object-fit: cover;
  }
  .attachment-preview span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .attachment-preview button {
    border: 0;
    background: none;
    font-size: 1.5rem;
    padding: 10px;
    margin-left: auto;
  }
  .chat-error {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.8rem;
    color: #9c3c2a;
    padding: 10px;
    background: #fff0e8;
  }
  .chat-error button {
    border: 0;
    background: none;
    padding: 8px 14px;
  }
  .pending {
    opacity: 0.7;
  }
  .pending-image {
    max-width: 180px;
    max-height: 180px;
  }
  .sending,
  .retry {
    font-size: 0.7rem;
  }
  .retry {
    background: transparent;
    border: 0;
    text-decoration: underline;
    padding: 12px 0 0;
    color: #983b2d;
  }
  .new-messages {
    position: absolute;
    bottom: 90px;
    left: 50%;
    transform: translateX(-50%);
    border: 1px solid color-mix(in srgb, var(--accent) 45%, #f9f9f6);
    background: color-mix(in srgb, var(--accent) 10%, #f9f9f6);
    padding: 12px 20px;
    font-size: 0.75rem;
    white-space: nowrap;
  }
  dialog {
    border: 0;
    background: #141412;
    padding: 50px 20px 20px;
    max-width: 95vw;
    max-height: 95dvh;
  }
  dialog::backdrop {
    background: #111e;
  }
  dialog img {
    display: block;
    max-width: calc(95vw - 40px);
    max-height: calc(95dvh - 70px);
    object-fit: contain;
  }
  .close-lightbox {
    position: absolute;
    top: 5px;
    right: 12px;
    background: none;
    border: 0;
    color: white;
    padding: 10px;
    min-height: 44px;
    font-size: 0.8rem;
  }
  @media (max-width: 680px) {
    .chat {
      height: calc(100dvh - 200px);
      min-height: 320px;
      margin-top: 10px;
    }
    .chat-header {
      padding: 14px 0;
      gap: 12px;
    }
    .chat-header h1 {
      font-size: 1.06rem;
    }
    .chat-symbol {
      width: 40px;
      height: 40px;
      font-size: 0.95rem;
    }
    .messages {
      padding-left: 0;
      padding-right: 0;
    }
    .message-content {
      max-width: 85%;
    }
    .bubble {
      padding: 12px 14px 8px;
    }
    .composer {
      padding-top: 12px;
    }
    .composer-row {
      gap: 6px;
    }
    .attach {
      padding: 8px;
    }
    .send {
      padding: 13px 12px;
      font-size: 0.72rem;
    }
    .composer textarea {
      font-size: 1rem;
    }
    .image-button {
      max-width: 240px;
    }
  }
  .bubble p,
  .composer textarea {
    font-size: 1rem;
  }
  .sender {
    font-size: 0.8125rem;
  }
  .bubble time,
  .day {
    font-size: 0.75rem;
  }
  .send,
  .older,
  .retry {
    font-size: 0.875rem;
  }
  @media (max-width: 680px) {
    .chat {
      height: calc(100dvh - 180px - var(--demo-offset, 0px) - env(safe-area-inset-bottom));
    }
    .send {
      font-size: 0.8125rem;
    }
  }
</style>
