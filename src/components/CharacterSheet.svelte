<script lang="ts">
  import type { Character } from '../lib/types';
  import RichText from './RichText.svelte';
  let { character }: { character: Character } = $props();
  let accent = $derived(/^#[0-9a-f]{6}$/i.test(character.accent) ? character.accent : '#d5e894');
</script>

<article class="character-sheet" style:--character-accent={accent}>
  <div class="portrait-column">
    <figure class="portrait-frame">
      {#if character.portrait}<img
          class="portrait"
          src={character.portrait}
          alt={`Portrait de ${character.name}`}
          fetchpriority="high"
        />
      {:else}<div class="portrait-placeholder">{character.name.slice(0, 1)}</div>{/if}
      <figcaption><span>ENTRACTE / PROFIL</span><span>PERSONNEL & CONFIDENTIEL</span></figcaption>
    </figure>
    <div class="portrait-caption">
      <span>Dans la peau de</span><strong>{character.firstName || character.name}</strong>
    </div>
  </div>
  <div class="dossier">
    <header class="character-heading">
      <p class="eyebrow">VOTRE PERSONNAGE</p>
      <h1>{character.name}</h1>
      <dl class="identity">
        <div>
          <dt>Sexe</dt>
          <dd>{character.sex || '—'}</dd>
        </div>
        <div>
          <dt>Âge</dt>
          <dd>{character.age} ans</dd>
        </div>
        <div>
          <dt>Prénom</dt>
          <dd>{character.firstName || '—'}</dd>
        </div>
      </dl>
    </header>
    <nav class="sheet-index" aria-label="Sections de la fiche">
      <a href="#contexte">Contexte</a><a href="#jour-j">Le jour J</a><a href="#relations">
        Relations
      </a><a href="#confidentiel">Confidentiel</a><a href="#objectifs">Objectifs</a>
    </nav>
    <section id="contexte">
      <h2>Contexte</h2>
      <RichText text={character.context} />
    </section>
    <section id="jour-j">
      <h2>Le jour J</h2>
      <RichText text={character.dayOf} />
    </section>
    <section id="relations">
      <h2>Tes relations</h2>
      <div class="relations">
        {#each character.relations as relation (relation.id)}<div class="relation">
            <h3>{relation.name}</h3>
            <RichText text={relation.description} />
          </div>{:else}<p class="muted">Aucune relation renseignée.</p>{/each}
      </div>
    </section>
    <section id="confidentiel" class="confidential">
      <p class="eyebrow">POUR VOUS UNIQUEMENT</p>
      <h2>Tes informations confidentielles</h2>
      <ul class="detail-list">
        {#each character.secrets as secret (secret.id)}<li>
            <RichText text={secret.description} />
          </li>{:else}<li class="muted">Aucune information renseignée.</li>{/each}
      </ul>
    </section>
    <section id="objectifs">
      <h2>Tes objectifs</h2>
      <ul class="objectives">
        {#each character.objectives as objective (objective.id)}<li>
            <RichText text={objective.description} /><span class="points">
              {objective.points}
              {objective.points === 1 ? 'point' : 'points'}
            </span>
          </li>{:else}<li class="muted">Aucun objectif renseigné.</li>{/each}
      </ul>
    </section>
    <footer class="sheet-footer">ENTRACTE<span>La suite vous appartient.</span></footer>
  </div>
</article>

<style>
  .character-sheet {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    gap: clamp(40px, 7vw, 110px);
    padding: 48px 0 0;
    max-width: 1340px;
    margin: auto;
  }
  .portrait-column {
    align-self: start;
    position: sticky;
    top: 150px;
    padding: 18px 0 0 24px;
  }
  .portrait-frame {
    margin: 0;
    position: relative;
  }
  .portrait-frame::before {
    content: '';
    position: absolute;
    z-index: -1;
    background: var(--character-accent);
    inset: -20px 28px 30px -24px;
  }
  .portrait,
  .portrait-placeholder {
    display: block;
    width: 100%;
    aspect-ratio: 3/4;
    object-fit: cover;
    background: #e7e7e4;
  }
  .portrait-placeholder {
    display: grid;
    place-items: center;
    font-size: 8rem;
    font-weight: 700;
  }
  figcaption {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 0.63rem;
    font-weight: 600;
    letter-spacing: 0.13em;
    margin-top: 15px;
  }
  .portrait-caption {
    padding-top: 38px;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: 0.82rem;
  }
  .portrait-caption span {
    color: #777;
  }
  .portrait-caption strong {
    text-transform: uppercase;
    letter-spacing: 0.09em;
    font-weight: 500;
  }
  .character-heading {
    padding-top: 0;
  }
  .eyebrow {
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.15em;
    margin: 0 0 20px;
  }
  h1 {
    font-size: clamp(3.4rem, 5.4vw, 6.4rem);
    line-height: 0.96;
    letter-spacing: -0.065em;
    text-transform: uppercase;
    margin: 0 0 38px;
    font-weight: 650;
    overflow-wrap: anywhere;
  }
  .identity {
    display: flex;
    gap: clamp(25px, 4vw, 65px);
    margin: 0 0 32px;
  }
  .identity dt {
    font-size: 0.75rem;
    color: #767676;
    margin-bottom: 6px;
  }
  .identity dd {
    margin: 0;
    font-size: 0.9rem;
    font-weight: 500;
  }
  .sheet-index {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 22px;
    border-top: 1px solid #dcdcd7;
    padding: 20px 0 12px;
  }
  .sheet-index a {
    font-size: 0.75rem;
    text-decoration: none;
    color: #63635f;
    padding: 4px 0;
  }
  .sheet-index a:hover {
    color: #000;
    text-decoration: underline;
  }
  section {
    padding-top: 42px;
    scroll-margin-top: 150px;
    font-size: 0.95rem;
    line-height: 1.85;
    color: #53534e;
  }
  h2 {
    font-size: 1.42rem;
    letter-spacing: -0.035em;
    font-weight: 550;
    margin: 0 0 18px;
    color: #151515;
    line-height: 1.3;
  }
  h3 {
    font-weight: 600;
    font-size: 0.78rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin: 0 0 6px;
    color: #151515;
  }
  .relation + .relation {
    margin-top: 24px;
  }
  .confidential {
    border-top: 1px solid #dcdcd7;
    margin-top: 44px;
  }
  .confidential .eyebrow {
    font-size: 0.63rem;
    margin-bottom: 12px;
  }
  .detail-list {
    padding-left: 18px;
  }
  .detail-list li {
    padding-left: 10px;
    margin-bottom: 15px;
  }
  .objectives {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .objectives li {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    align-items: baseline;
    padding: 16px 0;
    border-top: 1px solid #e1e1dc;
  }
  .points {
    flex: 0 0 auto;
    color: #1c1c19;
    font-size: 0.78rem;
    font-weight: 600;
  }
  .sheet-footer {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    padding: 56px 0 40px;
    margin-top: 30px;
    border-top: 1px solid #deded9;
    font-size: 0.65rem;
    letter-spacing: 0.12em;
    font-weight: 650;
  }
  .sheet-footer span {
    font-weight: 400;
    letter-spacing: 0;
    color: #777;
  }
  @media (min-width: 1500px) {
    .portrait-column {
      top: 170px;
    }
  }
  @media (max-width: 900px) {
    .character-sheet {
      gap: 35px;
    }
    .portrait-column {
      top: 140px;
    }
    h1 {
      font-size: 3.8rem;
    }
    .identity {
      gap: 24px;
    }
    figcaption span:last-child {
      display: none;
    }
  }
  @media (max-width: 680px) {
    .character-sheet {
      display: flex;
      flex-direction: column;
      padding-top: 22px;
      gap: 30px;
    }
    .portrait-column {
      position: static;
      padding: 12px 0 0 16px;
    }
    .portrait-frame::before {
      inset: -13px 20px 25px -16px;
    }
    .portrait {
      aspect-ratio: 4/4.7;
      object-position: center 38%;
    }
    figcaption {
      font-size: 0.6rem;
    }
    figcaption span:last-child {
      display: block;
      font-size: 0.52rem;
    }
    .portrait-caption {
      display: none;
    }
    .eyebrow {
      font-size: 0.65rem;
      margin-bottom: 14px;
    }
    h1 {
      font-size: clamp(3.6rem, 15vw, 5.6rem);
      margin-bottom: 26px;
    }
    .identity {
      gap: 44px;
      margin-bottom: 24px;
    }
    .sheet-index {
      column-gap: 22px;
    }
    .sheet-index a {
      font-size: 0.78rem;
      min-height: 32px;
      display: flex;
      align-items: center;
    }
    section {
      padding-top: 32px;
      scroll-margin-top: 90px;
      font-size: 1rem;
    }
    h2 {
      font-size: 1.5rem;
    }
    .sheet-footer {
      padding-bottom: 30px;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .character-sheet {
      animation: appear 0.5s ease both;
    }
    @keyframes appear {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
  }
  section {
    font-size: 1rem;
  }
  .sheet-index a {
    font-size: 0.875rem;
  }
</style>
