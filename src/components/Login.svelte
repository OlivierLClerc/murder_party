<script lang="ts">
  import type { Repository, Role } from '../lib/types';
  import BrandLogo from './BrandLogo.svelte';
  let { repository, onLogin }: { repository: Repository; onLogin: () => Promise<void> } = $props();
  let admin = $state(false);
  let code = $state('');
  let email = $state('');
  let password = $state('');
  let busy = $state(false);
  let error = $state('');
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = '';
    try {
      if (admin) await repository.loginGM(email, password);
      else await repository.loginCode(code.trim());
      await onLogin();
    } catch (e) {
      error = e instanceof Error ? e.message : 'La connexion a échoué. Réessayez.';
    } finally {
      busy = false;
    }
  }
  async function demo(role: Role) {
    busy = true;
    error = '';
    try {
      await repository.loginDemo(role);
      await onLogin();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Impossible d’ouvrir la démonstration.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="login-page">
  <main class="login-main">
    <div class="login-content">
      <header class="login-header">
        <h1><a href={import.meta.env.BASE_URL}>Pumpkin<span>'</span>Pop</a></h1>
        <BrandLogo kind="login" />
      </header>

      {#if repository.mode === 'demo'}
        <div class="demo-panel" aria-busy={busy}>
          <p class="demo-label">DÉMONSTRATION LOCALE</p>
          <p class="demo-description">
            Explorez une partie fictive. Les données restent dans ce navigateur.
          </p>
          <div class="demo-actions">
            <button class="login-submit" disabled={busy} onclick={() => demo('player')}>
              Découvrir mon personnage
            </button>
            <button class="demo-secondary" disabled={busy} onclick={() => demo('gm')}>
              Ouvrir l’espace MJ
            </button>
          </div>
        </div>
      {:else}
        <form onsubmit={submit} aria-busy={busy}>
          {#if admin}
            <p class="form-title">Accès maître du jeu</p>
            <label class="field">
              <span class="field-label">Adresse e-mail</span>
              <span class="input-frame">
                <input
                  type="email"
                  autocomplete="username"
                  placeholder="Adresse e-mail"
                  bind:value={email}
                  required
                  disabled={busy}
                />
              </span>
            </label>
            <label class="field">
              <span class="field-label">Mot de passe</span>
              <span class="input-frame">
                <input
                  type="password"
                  autocomplete="current-password"
                  placeholder="Mot de passe"
                  bind:value={password}
                  required
                  disabled={busy}
                />
              </span>
            </label>
          {:else}
            <label class="field code-field">
              <span class="field-label">Votre code personnel</span>
              <span class="input-frame code-frame">
                <svg class="lock-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="5.5" y="10.5" width="13" height="10" rx="1.5" />
                  <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.5v2" />
                </svg>
                <input
                  class="access-input"
                  placeholder="Votre code personnel"
                  type="password"
                  autocomplete="current-password"
                  bind:value={code}
                  required
                  maxlength="100"
                  spellcheck="false"
                  autocapitalize="none"
                  aria-describedby="code-note"
                  disabled={busy}
                />
              </span>
            </label>
            <p class="form-note" id="code-note">Le code remis par votre maître du jeu.</p>
          {/if}
          <button type="submit" class="login-submit" disabled={busy}>
            {busy ? 'Connexion…' : 'Entrer'}
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 12h14m-5-5 5 5-5 5" />
            </svg>
          </button>
        </form>
        <button
          class="admin-toggle"
          disabled={busy}
          onclick={() => {
            admin = !admin;
            error = '';
          }}
        >
          {admin ? 'Retour à l’accès participant' : 'Accès maître du jeu'}
        </button>
      {/if}
      {#if error}<p class="login-error" role="alert">{error}</p>{/if}
    </div>
  </main>
</div>

<style>
  .login-page {
    min-height: 100dvh;
    color: #f0eeea;
    background: #0c0c0c;
    color-scheme: dark;
  }

  .login-main {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: max(48px, env(safe-area-inset-top)) 24px max(48px, env(safe-area-inset-bottom));
  }

  .login-content {
    width: 100%;
    max-width: 380px;
    text-align: center;
  }

  .login-header {
    margin-bottom: 56px;
  }

  h1 {
    margin: 0;
    color: #e8812e;
    font-size: clamp(2.4rem, 8vw, 3.1rem);
    font-weight: 650;
    line-height: 1.15;
    letter-spacing: -0.065em;
  }

  h1 a {
    color: inherit;
    text-decoration: none;
  }

  h1 span {
    color: #185d27;
  }

  form {
    display: grid;
    gap: 16px;
  }

  .form-title {
    margin: 0 0 8px;
    color: #b6b1aa;
    font-size: 0.875rem;
  }

  .field {
    display: grid;
    gap: 9px;
    margin: 0;
    text-align: left;
  }

  .field-label {
    color: #b6b1aa;
    font-size: 0.75rem;
    font-weight: 400;
  }

  .code-field .field-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .input-frame {
    --corner: 12px;
    display: flex;
    align-items: center;
    position: relative;
    isolation: isolate;
    min-height: 62px;
    background: #57534f;
    clip-path: polygon(
      var(--corner) 0,
      100% 0,
      100% calc(100% - var(--corner)),
      calc(100% - var(--corner)) 100%,
      0 100%,
      0 var(--corner)
    );
    transition: background 160ms ease;
  }

  .input-frame::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: 1px;
    background: #111110;
    clip-path: inherit;
  }

  .input-frame:focus-within {
    background: var(--accent, #e8812e);
  }

  .input-frame input {
    width: 100%;
    min-width: 0;
    min-height: 60px;
    border: 0;
    border-radius: 0;
    padding: 18px 20px;
    background: transparent;
    color: #f0eeea;
    box-shadow: none;
    font-size: 1rem;
    font-weight: 400;
    outline: none;
  }

  .input-frame input::placeholder {
    color: #aaa59e;
    opacity: 1;
  }

  .input-frame input:autofill {
    box-shadow: 0 0 0 100px #111110 inset;
    -webkit-text-fill-color: #f0eeea;
  }

  .code-frame input {
    padding-left: 52px;
  }

  .lock-icon {
    position: absolute;
    left: 19px;
    width: 19px;
    height: 19px;
    color: #aaa59e;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .form-note {
    margin: -1px 0 7px;
    color: #a09a92;
    font-size: 0.75rem;
    line-height: 1.6;
  }

  .login-submit,
  .demo-secondary {
    width: 100%;
    min-height: 49px;
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 13px;
    padding: 13px 20px;
    border: 1px solid var(--accent, #e8812e);
    border-radius: 0;
    background: var(--accent, #e8812e);
    color: #17110b;
    font-size: 0.875rem;
    font-weight: 650;
    transition: filter 160ms ease;
  }

  .login-submit:hover:not(:disabled) {
    filter: brightness(1.09);
  }

  .login-submit svg {
    width: 17px;
    height: 17px;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .admin-toggle {
    min-height: 44px;
    margin-top: 20px;
    padding: 10px 12px;
    border: 0;
    background: transparent;
    color: #aaa59e;
    font-size: 0.75rem;
    font-weight: 400;
    text-underline-offset: 4px;
  }

  .admin-toggle:hover:not(:disabled) {
    color: #f0eeea;
    text-decoration: underline;
  }

  button:focus-visible,
  h1 a:focus-visible {
    outline: 2px solid var(--accent, #e8812e);
    outline-offset: 5px;
  }

  button:disabled {
    opacity: 0.55;
    cursor: wait;
  }

  .demo-label {
    margin: 0;
    color: var(--accent, #e8812e);
    font-size: 0.65rem;
    font-weight: 650;
    letter-spacing: 0.14em;
    line-height: 1.6;
  }

  .demo-description {
    margin: 15px 0 28px;
    color: #aaa59e;
    font-size: 0.85rem;
    line-height: 1.7;
  }

  .demo-actions {
    display: grid;
    gap: 12px;
  }

  .demo-secondary {
    border-color: #57534f;
    background: transparent;
    color: #d7d2ca;
    font-weight: 400;
  }

  .demo-secondary:hover:not(:disabled) {
    border-color: #aaa59e;
  }

  .login-error {
    margin: 24px 0 0;
    padding: 13px 16px;
    border: 1px solid #734637;
    background: #261b17;
    color: #f0ad91;
    font-size: 0.85rem;
    line-height: 1.6;
    text-align: left;
    overflow-wrap: anywhere;
  }

  @media (max-width: 420px) {
    .login-main {
      padding-inline: 24px;
    }

    .login-header {
      margin-bottom: 44px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .input-frame,
    .login-submit {
      transition: none;
    }
  }
</style>
