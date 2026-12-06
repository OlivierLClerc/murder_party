import { test, expect, type Page } from '@playwright/test';

const adminTabs = (page: Page) =>
  page.getByRole('navigation', { name: 'Administration de la partie' });
const gameSelect = (page: Page) => page.getByLabel('Partie en cours');

async function enterAdmin(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
}

test('create, rename and switch games keeps each character list separate', async ({ page }) => {
  await enterAdmin(page);
  await expect(page.locator('.character-tile')).toHaveCount(11);
  const firstGame = await gameSelect(page).inputValue();
  await page.getByRole('button', { name: '+ Nouvelle partie' }).click();
  await page.getByLabel('Nom de la nouvelle partie').fill('Soirée de vérification');
  await page.getByRole('button', { name: 'Créer la partie', exact: true }).click();
  await expect(gameSelect(page)).not.toHaveValue(firstGame);
  await expect(page.getByRole('heading', { name: 'Aucun personnage', exact: true })).toBeVisible();
  const newGame = await gameSelect(page).inputValue();
  await page.getByRole('button', { name: 'Renommer', exact: true }).click();
  await page.getByLabel('Nom de la partie', { exact: true }).fill('Soirée renommée');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(gameSelect(page).locator('option:checked')).toHaveText('Soirée renommée');
  await gameSelect(page).selectOption(firstGame);
  await expect(page.locator('.character-tile')).toHaveCount(11);
  await gameSelect(page).selectOption(newGame);
  await expect(page.locator('.character-tile')).toHaveCount(0);
});

test('character editor persists portrait, ordered entries and informational points', async ({
  page,
}) => {
  await enterAdmin(page);
  await adminTabs(page)
    .getByRole('button', { name: /Personnages/ })
    .click();
  await page.getByRole('button', { name: 'Créer un personnage' }).click();
  await page.getByLabel('Nom du personnage', { exact: true }).fill('ARI TEST');
  await page
    .getByLabel('Rôle', { exact: true })
    .fill('Archiviste de la ville\nGardienne des documents anciens.');
  await page
    .getByLabel('Contexte', { exact: true })
    .fill('Lorem **ipsum** dolor sit amet.\n\nConsectetur adipiscing elit.');
  await page.getByLabel('Le jour J', { exact: true }).fill('Lorem ipsum dolor sit amet.');

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d5e894';
    ctx.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Choisir un portrait').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });

  await page.getByRole('button', { name: '+ Ajouter une relation' }).click();
  await page.getByLabel('Personnage', { exact: true }).nth(0).fill('Relation alpha');
  await page.getByLabel('Relation', { exact: true }).nth(0).fill('Lorem alpha.');
  await page.getByRole('button', { name: '+ Ajouter une relation' }).click();
  await page.getByLabel('Personnage', { exact: true }).nth(1).fill('Relation bêta');
  await page.getByLabel('Relation', { exact: true }).nth(1).fill('Lorem bêta.');
  await page.getByRole('button', { name: 'Monter la relation 2', exact: true }).click();
  await expect(page.getByLabel('Personnage', { exact: true }).first()).toHaveValue('Relation bêta');

  await page.getByRole('button', { name: '+ Ajouter une information' }).click();
  await page.getByLabel('Information 1', { exact: true }).fill('Lorem secret alpha.');
  await page.getByRole('button', { name: '+ Ajouter une information' }).click();
  await page.getByLabel('Information 2', { exact: true }).fill('Lorem secret bêta.');
  await page.getByRole('button', { name: 'Monter l’information 2', exact: true }).click();
  await expect(page.getByLabel('Information 1', { exact: true })).toHaveValue('Lorem secret bêta.');

  await page.getByRole('button', { name: '+ Ajouter un objectif' }).click();
  await page.getByLabel('Objectif 1', { exact: true }).fill('Lorem objectif alpha.');
  await page.getByLabel('Points', { exact: true }).nth(0).fill('2');
  await page.getByRole('button', { name: '+ Ajouter un objectif' }).click();
  await page.getByLabel('Objectif 2', { exact: true }).fill('Lorem objectif bêta.');
  await page.getByLabel('Points', { exact: true }).nth(1).fill('5');
  await page.getByRole('button', { name: 'Monter l’objectif 2', exact: true }).click();
  await page.getByRole('button', { name: 'Aperçu de la fiche' }).click();
  await expect(page.locator('.character-sheet h1')).toHaveText('ARI TEST');
  await expect(page.locator('.character-sheet .relation h3').first()).toHaveText('Relation bêta');
  await expect(page.locator('.character-sheet .objectives .points').first()).toHaveText('5 points');
  await expect(page.locator('.character-sheet #contexte strong')).toHaveText('ipsum');
  await page.getByRole('button', { name: 'Revenir à l’éditeur' }).click();
  await page.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('La fiche a été enregistrée.');
  await page.getByRole('button', { name: 'Modifier ARI TEST', exact: true }).click();
  await expect(page.getByLabel('Rôle', { exact: true })).toHaveValue(
    'Archiviste de la ville\nGardienne des documents anciens.',
  );
  await expect(page.getByLabel('Personnage', { exact: true }).first()).toHaveValue('Relation bêta');
  await expect(page.getByLabel('Points', { exact: true }).first()).toHaveValue('5');
  await expect(page.getByAltText('Portrait du personnage')).toHaveAttribute(
    'src',
    /^data:image\/jpeg/,
  );
  await page.getByRole('button', { name: 'Retirer la relation 1', exact: true }).click();
  await page.getByRole('button', { name: 'Retirer l’information 1', exact: true }).click();
  await page.getByRole('button', { name: 'Retirer l’objectif 1', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  const tile = page
    .locator('.character-tile')
    .filter({ has: page.getByRole('heading', { name: 'ARI TEST', exact: true }) });
  await tile.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await tile.getByRole('button', { name: 'Supprimer la fiche', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Modifier ARI TEST', exact: true })).toHaveCount(0);
});

test('character cards manage existing players, assignments, codes, revocation and removal', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enterAdmin(page);
  await expect(adminTabs(page).getByRole('button', { name: /Participants/ })).toHaveCount(0);
  const seo = page
    .locator('.character-tile')
    .filter({ has: page.getByRole('heading', { name: 'SEO YUN', exact: true }) });
  await seo.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await expect(seo.getByLabel('Prénom réel', { exact: true })).toHaveValue('Camille');
  await expect(
    seo
      .getByRole('combobox', { name: 'Personnage', exact: true })
      .getByRole('option', { name: 'MIN JAE', exact: true }),
  ).toBeDisabled();
  await seo.getByRole('combobox', { name: 'Personnage', exact: true }).selectOption('');
  await seo.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(seo).toContainText('Non attribué');
  const unassigned = page.locator('.unassigned-access');
  await expect(unassigned.locator('.unassigned-player')).toBeHidden();
  await unassigned.locator('summary').click();
  await expect(unassigned).toContainText('Camille');
  await unassigned.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await unassigned.getByLabel('Prénom réel', { exact: true }).fill('Camille bis');
  await unassigned.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  await seo.getByRole('button', { name: 'Attribuer un joueur', exact: true }).click();
  await seo
    .getByRole('combobox', { name: 'Joueur', exact: true })
    .selectOption({ label: 'Camille bis' });
  await seo.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(seo).toContainText('Camille bis');
  await expect(page.locator('.unassigned-access')).toHaveCount(0);
  await seo.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await seo.getByRole('combobox', { name: 'Personnage', exact: true }).selectOption('');
  await seo.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await seo.getByRole('button', { name: 'Attribuer un joueur', exact: true }).click();
  await seo.getByLabel('Prénom réel', { exact: true }).fill('Zoé');
  await expect(
    seo.getByRole('combobox', { name: 'Personnage', exact: true }).locator('option:checked'),
  ).toHaveText('SEO YUN');
  await seo.getByRole('button', { name: 'Créer l’accès', exact: true }).click();
  const generated = page.getByLabel('Code personnel généré', { exact: true });
  await expect(generated).toHaveValue(/^DEMO-/);
  const firstCode = await generated.inputValue();
  await page.getByRole('button', { name: 'Copier le code', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Code copié', exact: true })).toBeVisible();
  await expect(seo).toContainText('Zoé');
  await seo.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await seo.getByRole('button', { name: 'Nouveau code', exact: true }).click();
  await expect(generated).not.toHaveValue(firstCode);
  await seo.getByRole('button', { name: 'Révoquer', exact: true }).click();
  await expect(seo).toContainText('Accès révoqué');
  await expect(generated).toHaveCount(0);
  await seo.getByRole('button', { name: 'Nouveau code', exact: true }).click();
  await expect(seo).not.toContainText('Accès révoqué');
  await seo.getByLabel('Prénom réel', { exact: true }).fill('Zoé bis');
  await seo.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await adminTabs(page)
    .getByRole('button', { name: /Messagerie/ })
    .click();
  await expect(page.locator('.inbox-row').filter({ hasText: 'Zoé bis' })).toHaveCount(1);
  await expect(page.locator('.inbox-row').filter({ hasText: 'Camille bis' })).toHaveCount(1);
  await adminTabs(page)
    .getByRole('button', { name: /Personnages/ })
    .click();
  await seo.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await seo.getByRole('button', { name: 'Nouveau code', exact: true }).click();
  await expect(generated).toBeVisible();
  await seo.getByRole('button', { name: 'Retirer', exact: true }).click();
  await seo.getByRole('button', { name: 'Confirmer le retrait', exact: true }).click();
  await expect(seo).toContainText('Non attribué');
  await expect(generated).toHaveCount(0);
  await expect(page.locator('.character-tile')).toHaveCount(11);
  await adminTabs(page)
    .getByRole('button', { name: /Messagerie/ })
    .click();
  await expect(page.locator('.inbox-row').filter({ hasText: 'Zoé bis' })).toHaveCount(0);
  await expect(page.locator('.inbox-row').filter({ hasText: 'Camille bis' })).toHaveCount(1);
});

test('a pending access creation cannot submit twice and its one-time code survives a refresh failure', async ({
  page,
}) => {
  await enterAdmin(page);
  const seo = page
    .locator('.character-tile')
    .filter({ has: page.getByRole('heading', { name: 'SEO YUN', exact: true }) });
  await seo.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await seo.getByRole('combobox', { name: 'Personnage', exact: true }).selectOption('');
  await seo.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await seo.getByRole('button', { name: 'Attribuer un joueur', exact: true }).click();
  await seo.getByLabel('Prénom réel', { exact: true }).fill('Joueur différé');
  await page.evaluate(async () => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    const save = repository.saveParticipant.bind(repository);
    const load = repository.load.bind(repository);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const probe = {
      calls: 0,
      release: () => release(),
      restore: () => {
        repository.load = load;
      },
    };
    (globalThis as typeof globalThis & { __accessCreation?: typeof probe }).__accessCreation =
      probe;
    repository.saveParticipant = async (...args: Parameters<typeof save>) => {
      probe.calls++;
      await gate;
      const result = await save(...args);
      repository.load = async () => {
        throw new Error('Simulated refresh failure');
      };
      return result;
    };
  });
  await seo.getByRole('button', { name: 'Créer l’accès', exact: true }).click();
  await expect(seo.getByRole('button', { name: 'Enregistrement…', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Partie en cours')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Créer un personnage', exact: true }),
  ).toBeDisabled();
  await seo.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  expect(
    await page.evaluate(
      () =>
        (globalThis as typeof globalThis & { __accessCreation: { calls: number } }).__accessCreation
          .calls,
    ),
  ).toBe(1);
  await page.evaluate(() =>
    (
      globalThis as typeof globalThis & { __accessCreation: { release: () => void } }
    ).__accessCreation.release(),
  );
  await expect(page.locator('.admin').getByRole('alert')).toContainText(
    'Simulated refresh failure',
  );
  const code = page.getByLabel('Code personnel généré', { exact: true });
  await expect(code).toHaveValue(/^DEMO-/);
  await expect(code).toBeInViewport();
  await page.evaluate(() =>
    (
      globalThis as typeof globalThis & { __accessCreation: { restore: () => void } }
    ).__accessCreation.restore(),
  );
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(seo).toContainText('Joueur différé');
  expect(
    await page.evaluate(async () => {
      const path = '/src/lib/repository.ts';
      const { repository } = await import(path);
      return (await repository.load()).participants.filter(
        (person: { firstName: string }) => person.firstName === 'Joueur différé',
      ).length;
    }),
  ).toBe(1);
});

test('admin and character editor fit narrow phones, tablets and desktop', async ({ page }) => {
  await enterAdmin(page);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 900 });
  const firstCard = page
    .locator('.character-tile')
    .filter({ has: page.getByRole('heading', { name: 'SEO YUN', exact: true }) });
  await firstCard.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.screenshot({ path: 'test-results/admin-access-mobile.png', fullPage: true });
  await firstCard.getByRole('button', { name: 'Fermer', exact: true }).click();
  await adminTabs(page)
    .getByRole('button', { name: /Personnages/ })
    .click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.getByRole('button', { name: 'Modifier SEO YUN', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.screenshot({ path: 'test-results/admin-editor-mobile.png', fullPage: true });
});
