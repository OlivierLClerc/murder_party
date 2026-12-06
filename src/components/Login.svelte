<script lang="ts">
  import type { Repository, Role } from '../lib/types';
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
  <header class="login-header">
    <a class="wordmark" href={import.meta.env.BASE_URL}>
      ENTRACTE<span class="brand-period">.</span>
    </a><span>UNE SOIRÉE, PLUSIEURS VISAGES.</span>
  </header>
  <main class="login-main">
    <div class="login-art">
      <div class="image-backdrop"></div>
      <img
        src={`${import.meta.env.BASE_URL}portraits/01.jpg`}
        alt="Portrait éditorial de démonstration"
      /><span class="art-label">LE PREMIER RÔLE, C’EST VOUS.</span>
      <div class="art-title">UN<br />AUTRE<br /><em>VISAGE.</em></div>
    </div>
    <div class="login-content">
      <p class="eyebrow">VOTRE ESPACE PERSONNEL</p>
      <h1>Entrez <br />dans le jeu<span>.</span></h1>
      <p class="intro">Votre personnage, vos échanges. <br />Tout commence ici.</p>
      {#if repository.mode === 'demo'}
        <div class="demo-panel">
          <span class="demo-label">DÉMONSTRATION LOCALE</span>
          <p>
            Explorez une partie fictive. Les données restent dans ce navigateur ; aucune connexion
            Supabase n’est active.
          </p>
          <div class="demo-actions">
            <button class="primary" disabled={busy} onclick={() => demo('player')}>
              Découvrir mon personnage
            </button><button class="secondary" disabled={busy} onclick={() => demo('gm')}>
              Ouvrir l’espace MJ
            </button>
          </div>
        </div>
      {:else}
        <form onsubmit={submit}>
          {#if admin}<label class="field">
              Adresse e-mail<input
                type="email"
                autocomplete="username"
                bind:value={email}
                required
              />
            </label><label class="field">
              Mot de passe<input
                type="password"
                autocomplete="current-password"
                bind:value={password}
                required
              />
            </label>
          {:else}<label class="field">
              Votre code personnel<input
                class="access-input"
                placeholder="Votre code (10 caractères)"
                type="password"
                autocomplete="current-password"
                bind:value={code}
                required
                maxlength="100"
                spellcheck="false"
                autocapitalize="none"
              />
            </label>
            <p class="form-note">Le code vous a été remis par votre maître du jeu.</p>{/if}
          <button type="submit" class="primary login-submit" disabled={busy}>
            {busy ? 'Connexion…' : 'Entrer'}
          </button>
        </form>
        <button
          class="admin-toggle"
          onclick={() => {
            admin = !admin;
            error = '';
          }}
        >
          {admin ? 'Retour à l’accès participant' : 'Accès maître du jeu'}
        </button>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
  </main>
  <footer class="login-footer">
    <span>VOTRE SOIRÉE. VOTRE HISTOIRE.</span><span>ENTRACTE — ESPACE PRIVÉ</span>
  </footer>
</div>

<style>
  .login-page {
    max-width: 1600px;
    padding: 0 5.5vw;
    margin: auto;
  }
  .login-header {
    height: 116px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .login-header > span {
    font-size: 0.64rem;
    letter-spacing: 0.16em;
    font-weight: 500;
  }
  .login-main {
    display: grid;
    grid-template-columns: 1.1fr 1fr;
    gap: 12%;
    min-height: calc(100dvh - 200px);
    align-items: center;
    padding: 40px 30px 60px 20px;
  }
  .login-art {
    position: relative;
    margin-left: 32px;
    isolation: isolate;
    max-width: 520px;
  }
  .image-backdrop {
    position: absolute;
    z-index: -1;
    inset: -24px 34px 28px -32px;
    background: #d5e894;
  }
  .login-art img {
    display: block;
    width: 100%;
    aspect-ratio: 3/3.7;
    object-fit: cover;
    filter: saturate(0.55);
  }
  .art-label {
    position: absolute;
    top: 20px;
    left: 20px;
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.11em;
    color: white;
    text-shadow: 0 1px 5px #000;
  }
  .art-title {
    position: absolute;
    bottom: 24px;
    left: -44px;
    font-size: clamp(2.5rem, 5.4vw, 6rem);
    font-weight: 750;
    line-height: 0.9;
    letter-spacing: -0.06em;
    color: #fff;
    mix-blend-mode: difference;
  }
  .art-title em {
    font-style: normal;
  }
  .login-content {
    max-width: 430px;
  }
  .eyebrow {
    font-size: 0.67rem;
    letter-spacing: 0.16em;
    font-weight: 600;
    margin-bottom: 24px;
  }
  h1 {
    font-size: clamp(3rem, 4.7vw, 5.2rem);
    line-height: 1.04;
    letter-spacing: -0.065em;
    font-weight: 550;
    margin: 0 0 25px;
  }
  h1 span {
    color: #879855;
  }
  .intro {
    color: #73736c;
    font-size: 1rem;
    line-height: 1.75;
    margin-bottom: 38px;
  }
  .demo-panel {
    border-top: 1px solid #d7d7d0;
    padding-top: 24px;
  }
  .demo-label {
    font-size: 0.65rem;
    letter-spacing: 0.13em;
    font-weight: 650;
  }
  .demo-panel p {
    font-size: 0.85rem;
    line-height: 1.65;
    color: #62625c;
    margin: 12px 0 22px;
  }
  .demo-actions {
    display: grid;
    gap: 10px;
  }
  .demo-actions button {
    min-height: 51px;
    text-align: center;
  }
  .access-input {
    font-size: 1rem;
  }
  .form-note {
    font-size: 0.78rem;
    color: #73736c;
  }
  .login-submit {
    width: 100%;
    margin-top: 16px;
    height: 52px;
  }
  .admin-toggle {
    padding: 16px 0;
    font-size: 0.8rem;
    color: #65655e;
    text-decoration: underline;
    text-underline-offset: 4px;
    background: none;
    border: 0;
  }
  .login-footer {
    height: 70px;
    border-top: 1px solid #deded7;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.6rem;
    letter-spacing: 0.13em;
    color: #6a6a64;
  }
  @media (max-width: 850px) {
    .login-main {
      gap: 8%;
      padding-left: 0;
      padding-right: 0;
    }
    .login-art {
      margin-left: 20px;
    }
    .art-title {
      left: -25px;
    }
    .login-content {
      max-width: 390px;
    }
  }
  @media (max-width: 620px) {
    .login-page {
      padding: 0 24px;
    }
    .login-header {
      height: 88px;
    }
    .login-header > span {
      display: none;
    }
    .login-main {
      display: block;
      padding: 15px 0 35px;
    }
    .login-art {
      margin: 0 0 35px 14px;
      max-width: none;
    }
    .login-art img {
      aspect-ratio: 1.6;
      object-position: center 38%;
    }
    .image-backdrop {
      inset: -10px 24px 16px -14px;
    }
    .art-label {
      display: none;
    }
    .art-title {
      font-size: 2.8rem;
      left: -13px;
      bottom: 13px;
    }
    .login-content {
      max-width: none;
    }
    .eyebrow {
      font-size: 0.62rem;
      margin-bottom: 15px;
    }
    h1 {
      font-size: 3.2rem;
    }
    h1 br {
      display: none;
    }
    .intro {
      font-size: 0.92rem;
      margin-bottom: 24px;
    }
    .intro br {
      display: none;
    }
    .login-footer {
      font-size: 0.55rem;
      gap: 20px;
      line-height: 1.5;
    }
    .login-footer span:last-child {
      text-align: right;
    }
  }
</style>
