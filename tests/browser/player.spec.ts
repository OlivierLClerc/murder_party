import { test, expect } from '@playwright/test';

test('player profile, navigation, reload, formatted content and responsive layout', async ({
  page,
}) => {
  const exceptions: string[] = [];
  page.on('pageerror', (e) => exceptions.push(e.message));
  await page.goto('/');
  await expect(page.getByText('DÉMONSTRATION LOCALE', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Découvrir mon personnage' }).click();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Tes informations confidentielles' }),
  ).toBeAttached();
  await page.screenshot({
    path: 'test-results/profile-desktop.png',
    fullPage: true,
    animations: 'disabled',
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Le groupe' }).click();
  await expect(page.getByRole('heading', { name: 'La conversation' })).toBeVisible();
  await expect(page.locator('.sender').filter({ hasText: 'Alex' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Essai de message joueur');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.locator('.bubble').filter({ hasText: 'Essai de message joueur' })).toHaveCount(
    1,
  );
  await page.getByRole('button', { name: 'Le maître du jeu' }).click();
  await expect(page.getByRole('heading', { name: 'Le maître du jeu' })).toBeVisible();
  await expect(page.getByText('Essai de message joueur', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mon personnage' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: 'test-results/profile-mobile.png',
    fullPage: true,
    animations: 'disabled',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expect(page.getByRole('button', { name: 'Le groupe' })).toBeInViewport();
  await page.getByRole('button', { name: 'Le groupe' }).click();
  await expect(page.getByRole('button', { name: 'Envoyer le message' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/chat-mobile.png', fullPage: true });
  expect(exceptions).toEqual([]);
});

test('two demo tabs exchange messages, unread indicators, image preview and full screen', async ({
  context,
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Découvrir mon personnage' }).click();
  const gm = await context.newPage();
  await gm.goto('/');
  await gm.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await gm
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('button', { name: /^Messagerie/ })
    .click();
  await gm
    .getByRole('textbox', { name: 'Votre message' })
    .fill('Message reçu dans un autre onglet');
  await gm.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.getByRole('button', { name: /Le groupe/ }).locator('.unread')).toBeVisible();
  await page.getByRole('button', { name: /Le groupe/ }).click();
  await expect(page.getByText('Message reçu dans un autre onglet', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Le groupe/ }).locator('.unread')).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles('public/portraits/01.jpg');
  await expect(page.getByAltText('Aperçu de la pièce jointe')).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(gm.locator('.image-button')).toHaveCount(1);
  await gm.locator('.image-button').click();
  await expect(gm.getByRole('dialog', { name: 'Image agrandie' })).toBeVisible();
  await gm.keyboard.press('Escape');
  await expect(gm.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: /Le groupe/ }).click();
  await expect(page.locator('.image-button')).toHaveCount(1);
  await gm.close();
});
