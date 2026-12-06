import { test, expect, type Page } from '@playwright/test';

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const personalSections = (page: Page) => page.locator('.character-sheet .dossier > section');

async function enterGM(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
}

test('a multiline role updates the player sheet as plain text, preserves identity and can be cleared', async ({
  page,
  context,
}) => {
  const unexpectedRequests: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/role-injection-probe')) unexpectedRequests.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Découvrir mon personnage' }).click();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
  const originalSections = await personalSections(page).allTextContents();
  const gm = await context.newPage();
  await enterGM(gm);
  await gm.getByRole('button', { name: 'Modifier SEO YUN', exact: true }).click();
  const role = gm.getByRole('textbox', { name: 'Rôle', exact: true });
  await expect(role).toHaveAttribute('maxlength', '2000');
  await expect(gm.getByLabel('Prénom', { exact: true })).toHaveCount(0);
  await expect(gm.getByLabel('Sexe', { exact: true })).toHaveCount(0);
  await expect(gm.getByLabel('Âge', { exact: true })).toHaveCount(0);
  await expect(gm.getByRole('checkbox', { name: 'Membre de la presse' })).not.toBeChecked();
  const description =
    'Diplomate de la ville\n<img src="/role-injection-probe" onerror="globalThis.__roleExecuted=true">';
  await role.fill(description);
  await gm.getByRole('button', { name: 'Aperçu de la fiche' }).click();
  await expect(
    gm.locator('.character-heading').getByText(description, { exact: true }),
  ).toBeVisible();
  await expect(gm.locator('.character-heading img, .character-heading script')).toHaveCount(0);
  await gm.getByRole('button', { name: 'Revenir à l’éditeur' }).click();
  await gm.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  await expect(gm.getByRole('status')).toContainText('La fiche a été enregistrée.');
  await expect(
    page.locator('.character-heading').getByText(description, { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.character-heading img, .character-heading script')).toHaveCount(0);
  expect(await personalSections(page).allTextContents()).toEqual(originalSections);
  expect(
    await page.evaluate(
      () => (globalThis as typeof globalThis & { __roleExecuted?: boolean }).__roleExecuted,
    ),
  ).toBeUndefined();
  expect(unexpectedRequests).toEqual([]);
  await page.reload();
  await expect(
    page.locator('.character-heading').getByText(description, { exact: true }),
  ).toBeVisible();

  await navigation(page)
    .getByRole('button', { name: /^Le groupe/ })
    .click();
  await page
    .getByRole('textbox', { name: 'Votre message' })
    .fill('Message signé après la modification du rôle.');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await navigation(gm)
    .getByRole('button', { name: /^Messagerie/ })
    .click();
  await expect(
    gm
      .locator('.message')
      .filter({ hasText: 'Message signé après la modification du rôle.' })
      .locator('.sender'),
  ).toHaveText('Camille');

  await navigation(gm).getByRole('button', { name: 'Administration', exact: true }).click();
  await gm.getByRole('button', { name: 'Modifier SEO YUN', exact: true }).click();
  await expect(role).toHaveValue(description);
  await expect(gm.getByRole('checkbox', { name: 'Membre de la presse' })).not.toBeChecked();
  await role.fill('');
  await navigation(page).getByRole('button', { name: 'Mon personnage', exact: true }).click();
  await gm.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  await expect(gm.getByRole('status')).toContainText('La fiche a été enregistrée.');
  await expect(
    page.locator('.character-heading').getByText(description, { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
  await expect(
    page.locator('.character-heading').getByText(description, { exact: true }),
  ).toHaveCount(0);
  expect(await personalSections(page).allTextContents()).toEqual(originalSections);
  await gm.reload();
  await gm.getByRole('button', { name: 'Modifier SEO YUN', exact: true }).click();
  await expect(role).toHaveValue('');
});

test('changing a press character’s free-text role preserves its separate press permission', async ({
  page,
  context,
}) => {
  await enterGM(page);
  await page.getByRole('button', { name: 'Modifier PRESS 01', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Membre de la presse' })).toBeChecked();
  const role = 'Journaliste indépendante\nRédaction du journal local.';
  await page.getByRole('textbox', { name: 'Rôle', exact: true }).fill(role);
  await page.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('La fiche a été enregistrée.');
  await page.reload();
  await page.getByRole('button', { name: 'Modifier PRESS 01', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Rôle', exact: true })).toHaveValue(role);
  await expect(page.getByRole('checkbox', { name: 'Membre de la presse' })).toBeChecked();

  const press = await context.newPage();
  await press.goto('/');
  await press.evaluate(async () => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    await repository.loginDemo('gm');
    const snapshot = await repository.load();
    const participant = snapshot.participants.find(
      (person: { firstName: string }) => person.firstName === 'Presse 1',
    );
    await repository.loginDemo('player', participant.id);
  });
  await press.reload();
  await expect(press.locator('.character-heading').getByText(role, { exact: true })).toBeVisible();
  await navigation(press)
    .getByRole('button', { name: /^La presse/ })
    .click();
  await expect(press.getByRole('textbox', { name: 'Votre message' })).toHaveCount(0);
  await expect(
    press.getByText('Boîte de réception de la presse · Lecture seule', { exact: true }),
  ).toBeVisible();
});
