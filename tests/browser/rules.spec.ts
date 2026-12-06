import { test, expect, type Page } from '@playwright/test';

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const rulesButton = (page: Page) => navigation(page).getByRole('button', { name: 'Règles du jeu' });
const sectionTitles = (page: Page) => page.locator('.rules-content h2');

async function enterGM(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
}

async function enterPlayer(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Découvrir mon personnage' }).click();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
}

test('GM publishes the three rule sections and players receive formatted updates without editing', async ({
  page,
  context,
}) => {
  await enterPlayer(page);
  await rulesButton(page).click();
  await expect(sectionTitles(page)).toHaveText(['Pitch', 'Corruption', 'Objectifs']);
  await expect(page.getByRole('button', { name: 'Modifier les règles' })).toHaveCount(0);

  const gm = await context.newPage();
  await enterGM(gm);
  await rulesButton(gm).click();
  await gm.getByRole('button', { name: 'Modifier les règles' }).click();
  await expect(gm.getByRole('group')).toHaveCount(3);
  const contents = gm.getByRole('textbox', { name: 'Contenu', exact: true });
  await contents.nth(0).fill('Bienvenue dans **la partie**.\n\nUne nouvelle soirée commence.');
  await contents.nth(1).fill('Les accords restent *secrets*.');
  await contents.nth(2).fill('- Rencontrer les autres\n- Réunir les indices');
  await gm.getByRole('button', { name: 'Enregistrer les règles', exact: true }).click();
  await expect(gm.getByRole('status')).toHaveText('Les règles ont été enregistrées.');
  await expect(page.locator('.rules-content strong')).toHaveText('la partie');
  await expect(page.locator('.rules-content em')).toHaveText('secrets');
  await expect(page.locator('.rules-content li')).toHaveText([
    'Rencontrer les autres',
    'Réunir les indices',
  ]);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modifier les règles' })).toHaveCount(0);
  await page.reload();
  await rulesButton(page).click();
  await expect(page.locator('.rules-content strong')).toHaveText('la partie');
});

test('rule sections can be added, moved, removed and saved empty independently for each game', async ({
  page,
}) => {
  await enterGM(page);
  const firstGame = await page.getByLabel('Partie en cours').inputValue();
  await rulesButton(page).click();
  await page.getByRole('button', { name: 'Modifier les règles' }).click();
  await page.getByRole('button', { name: 'Ajouter une section' }).click();
  await page
    .getByRole('textbox', { name: 'Titre de la section', exact: true })
    .nth(3)
    .fill('Contacts utiles');
  await page
    .getByRole('textbox', { name: 'Contenu', exact: true })
    .nth(3)
    .fill('Adressez-vous au maître du jeu.');
  await page.getByRole('button', { name: 'Monter la section 4', exact: true }).click();
  await page.getByRole('button', { name: 'Monter la section 3', exact: true }).click();
  await page.getByRole('button', { name: 'Supprimer la section 1', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer les règles', exact: true }).click();
  await expect(sectionTitles(page)).toHaveText(['Contacts utiles', 'Corruption', 'Objectifs']);
  await page.reload();
  await rulesButton(page).click();
  await expect(sectionTitles(page)).toHaveText(['Contacts utiles', 'Corruption', 'Objectifs']);

  await navigation(page).getByRole('button', { name: 'Administration', exact: true }).click();
  await page.getByRole('button', { name: '+ Nouvelle partie' }).click();
  await page.getByLabel('Nom de la nouvelle partie').fill('Partie sans règles');
  await page.getByRole('button', { name: 'Créer la partie', exact: true }).click();
  await expect(page.getByLabel('Partie en cours')).not.toHaveValue(firstGame);
  const secondGame = await page.getByLabel('Partie en cours').inputValue();
  await rulesButton(page).click();
  await expect(sectionTitles(page)).toHaveText(['Pitch', 'Corruption', 'Objectifs']);
  await page.getByRole('button', { name: 'Modifier les règles' }).click();
  for (let index = 0; index < 3; index++) {
    await page.getByRole('button', { name: 'Supprimer la section 1', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Enregistrer les règles', exact: true }).click();
  await expect(page.getByText('Le maître du jeu n’a pas encore ajouté de règles.')).toBeVisible();
  await expect(sectionTitles(page)).toHaveCount(0);
  await page.reload();
  await page.getByLabel('Partie en cours').selectOption(secondGame);
  await rulesButton(page).click();
  await expect(sectionTitles(page)).toHaveCount(0);
  await expect(page.getByText('Le maître du jeu n’a pas encore ajouté de règles.')).toBeVisible();
  await navigation(page).getByRole('button', { name: 'Administration', exact: true }).click();
  await page.getByLabel('Partie en cours').selectOption(firstGame);
  await rulesButton(page).click();
  await expect(sectionTitles(page)).toHaveText(['Contacts utiles', 'Corruption', 'Objectifs']);
});

for (const pauseRefresh of [false, true]) {
  test(`an outdated rules draft cannot replace another GM publication${pauseRefresh ? ' when refresh is delayed' : ''}`, async ({
    page,
    context,
  }) => {
    await enterGM(page);
    await rulesButton(page).click();
    await page.getByRole('button', { name: 'Modifier les règles' }).click();
    const firstDraft = page.getByRole('textbox', { name: 'Contenu', exact: true }).first();
    await firstDraft.fill('Brouillon à conserver avant de fusionner.');

    const otherGM = await context.newPage();
    await enterGM(otherGM);
    await rulesButton(otherGM).click();
    await otherGM.getByRole('button', { name: 'Modifier les règles' }).click();
    if (pauseRefresh) {
      await page.evaluate(async () => {
        const path = '/src/lib/repository.ts';
        const { repository } = await import(path);
        const previous = await repository.load();
        // Simulate a delayed subscription refresh while the persistent store still changes.
        repository.load = async () => structuredClone(previous);
      });
    }
    await otherGM
      .getByRole('textbox', { name: 'Contenu', exact: true })
      .first()
      .fill('Version publiée par le second MJ.');
    await otherGM.getByRole('button', { name: 'Enregistrer les règles', exact: true }).click();
    await expect(otherGM.getByRole('status')).toHaveText('Les règles ont été enregistrées.');

    await page.getByRole('button', { name: 'Enregistrer les règles', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Les règles ont changé');
    await expect(firstDraft).toHaveValue('Brouillon à conserver avant de fusionner.');
    await expect(page.getByRole('form', { name: 'Modifier les règles du jeu' })).toBeVisible();
    await page.reload();
    await rulesButton(page).click();
    await expect(page.locator('.rules-content')).toContainText('Version publiée par le second MJ.');
    await expect(page.locator('.rules-content')).not.toContainText('Brouillon à conserver');
  });
}

test('a late update from the previous game cannot cancel an in-flight game selection', async ({
  page,
}) => {
  await enterGM(page);
  const firstGame = await page.getByLabel('Partie en cours').inputValue();
  await page.getByRole('button', { name: '+ Nouvelle partie' }).click();
  await page.getByLabel('Nom de la nouvelle partie').fill('Partie à chargement différé');
  await page.getByRole('button', { name: 'Créer la partie', exact: true }).click();
  await expect(page.getByLabel('Partie en cours')).not.toHaveValue(firstGame);
  const secondGame = await page.getByLabel('Partie en cours').inputValue();
  await page.getByLabel('Partie en cours').selectOption(firstGame);
  await expect(page.locator('.participant-row')).toHaveCount(11);

  await page.evaluate(async (targetGame) => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    const originalLoad = repository.load.bind(repository);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const probe = { blocked: false, release: () => release() };
    (globalThis as typeof globalThis & { __gameSelectionRace?: typeof probe }).__gameSelectionRace =
      probe;
    repository.load = async (id?: string) => {
      if (id === targetGame) {
        probe.blocked = true;
        await pending;
      }
      return originalLoad(id);
    };
  }, secondGame);
  await page.getByLabel('Partie en cours').selectOption(secondGame);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __gameSelectionRace?: { blocked: boolean } })
            .__gameSelectionRace?.blocked,
      ),
    )
    .toBe(true);
  await page.evaluate(async (previousGame) => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    // This emits the old subscription callback while the new game's load is unresolved.
    await repository.renameGame(previousGame, 'Ancienne partie mise à jour');
    (
      globalThis as typeof globalThis & { __gameSelectionRace: { release: () => void } }
    ).__gameSelectionRace.release();
  }, firstGame);
  await expect(page.getByRole('heading', { name: 'Aucun participant', exact: true })).toBeVisible();
  await expect(page.getByLabel('Partie en cours')).toHaveValue(secondGame);
  await expect(page.getByLabel('Partie en cours').locator('option:checked')).toHaveText(
    'Partie à chargement différé',
  );
});

test('player and GM rules navigation fits phones, intermediate tablets and desktop', async ({
  page,
  context,
}) => {
  await enterPlayer(page);
  await rulesButton(page).click();
  const gm = await context.newPage();
  await enterGM(gm);
  await rulesButton(gm).click();
  await expect(navigation(page).getByRole('button')).toHaveCount(5);
  await expect(navigation(gm).getByRole('button')).toHaveCount(3);
  for (const width of [320, 390, 700, 768, 900, 1280]) {
    for (const current of [page, gm]) {
      await current.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => current.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      for (const button of await navigation(current).getByRole('button').all()) {
        await expect(button).toBeInViewport();
      }
      await expect
        .poll(() =>
          navigation(current).evaluate((nav) =>
            [...nav.querySelectorAll('.unread')].every((badge) => {
              const rect = badge.getBoundingClientRect();
              return rect.top >= 0 && rect.bottom <= innerHeight;
            }),
          ),
        )
        .toBe(true);
    }
    if (width === 320 || width === 700) {
      await page.screenshot({ path: `test-results/rules-player-${width}.png`, fullPage: true });
      await gm.screenshot({ path: `test-results/rules-gm-${width}.png`, fullPage: true });
    }
  }
});
