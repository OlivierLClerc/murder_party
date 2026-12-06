import { test, expect, type Page } from '@playwright/test';

const adminTabs = (page: Page) =>
  page.getByRole('navigation', { name: 'Administration de la partie' });
const gameSelect = (page: Page) => page.getByLabel('Partie en cours');

async function enterAdmin(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await expect(page.getByRole('heading', { name: 'En coulisses.' })).toBeVisible();
}

test('create, rename and switch games keeps each participant list separate', async ({ page }) => {
  await enterAdmin(page);
  await expect(page.locator('.participant-row')).toHaveCount(9);
  const firstGame = await gameSelect(page).inputValue();
  await page.getByRole('button', { name: '+ Nouvelle partie' }).click();
  await page.getByLabel('Nom de la nouvelle partie').fill('Soirée de vérification');
  await page.getByRole('button', { name: 'Créer la partie', exact: true }).click();
  await expect(gameSelect(page)).not.toHaveValue(firstGame);
  await expect(page.getByRole('heading', { name: 'La liste est encore ouverte.' })).toBeVisible();
  const newGame = await gameSelect(page).inputValue();
  await page.getByRole('button', { name: 'Renommer', exact: true }).click();
  await page.getByLabel('Nom de la partie', { exact: true }).fill('Soirée renommée');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(gameSelect(page).locator('option:checked')).toHaveText('Soirée renommée');
  await gameSelect(page).selectOption(firstGame);
  await expect(page.locator('.participant-row')).toHaveCount(9);
  await gameSelect(page).selectOption(newGame);
  await expect(page.locator('.participant-row')).toHaveCount(0);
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
  await page.getByLabel('Prénom', { exact: true }).fill('Ari');
  await page.getByLabel('Sexe', { exact: true }).fill('X');
  await page.getByLabel('Âge', { exact: true }).fill('29');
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
  await page
    .getByLabel('Choisir un portrait')
    .setInputFiles({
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
  await expect(page.getByLabel('Âge', { exact: true })).toHaveValue('29');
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

test('participant assignment, codes, revocation and removal update the overview and inbox', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enterAdmin(page);
  const camille = page
    .locator('.participant-row')
    .filter({ has: page.getByText('Camille', { exact: true }) });
  await camille.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByRole('combobox', { name: 'Personnage', exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un participant', exact: true }).click();
  await page.getByLabel('Prénom réel', { exact: true }).fill('Zoé');
  await page
    .getByRole('combobox', { name: 'Personnage', exact: true })
    .selectOption({ label: 'SEO YUN' });
  await page.getByRole('button', { name: 'Ajouter et générer un code' }).click();
  const generated = page.getByLabel('Code personnel généré', { exact: true });
  await expect(generated).toHaveValue(/^DEMO-/);
  const firstCode = await generated.inputValue();
  await page.getByRole('button', { name: 'Copier le code', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Code copié', exact: true })).toBeVisible();
  const zoe = page
    .locator('.participant-row')
    .filter({ has: page.getByText('Zoé', { exact: true }) });
  await expect(zoe).toContainText('SEO YUN');
  await zoe.getByRole('button', { name: 'Nouveau code', exact: true }).click();
  await expect(generated).not.toHaveValue(firstCode);
  await zoe.getByRole('button', { name: 'Révoquer', exact: true }).click();
  await expect(zoe).toContainText('Accès révoqué');
  await expect(generated).toHaveCount(0);
  await zoe.getByRole('button', { name: 'Nouveau code', exact: true }).click();
  await expect(zoe).not.toContainText('Accès révoqué');
  await zoe.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Prénom réel', { exact: true }).fill('Zoé bis');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await adminTabs(page)
    .getByRole('button', { name: /Messagerie/ })
    .click();
  await expect(page.locator('.inbox-row').filter({ hasText: 'Zoé bis' })).toHaveCount(1);
  await adminTabs(page)
    .getByRole('button', { name: /Participants/ })
    .click();
  const renamed = page
    .locator('.participant-row')
    .filter({ has: page.getByText('Zoé bis', { exact: true }) });
  await renamed.getByRole('button', { name: 'Retirer', exact: true }).click();
  await renamed.getByRole('button', { name: 'Confirmer le retrait', exact: true }).click();
  await expect(renamed).toHaveCount(0);
  await adminTabs(page)
    .getByRole('button', { name: /Messagerie/ })
    .click();
  await expect(page.locator('.inbox-row').filter({ hasText: 'Zoé bis' })).toHaveCount(0);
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
