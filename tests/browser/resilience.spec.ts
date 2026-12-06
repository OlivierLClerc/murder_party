import { test, expect, type Page } from '@playwright/test';

const STATE_KEY = 'entracte.demo.v1';
async function enterPlayer(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Découvrir mon personnage' }).click();
  await expect(page.getByRole('heading', { name: 'SEO YUN', exact: true })).toBeVisible();
}
async function enterGM(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
}

test('a failed local send can be retried once without duplicate persisted messages', async ({
  page,
}) => {
  await enterPlayer(page);
  await page.getByRole('button', { name: /Le groupe/ }).click();
  const body = `Retry unique ${crypto.randomUUID()}`;
  await page.evaluate(
    ({ key, body }) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (this: Storage, target: string, value: string) {
        if (
          this === localStorage &&
          target === key &&
          JSON.parse(value).messages?.some((message: { body: string }) => message.body === body)
        ) {
          // Fail exactly the first persistence attempt for this message; all other writes are unaffected.
          Storage.prototype.setItem = original;
          throw new DOMException('Simulated one-off storage failure', 'QuotaExceededError');
        }
        original.call(this, target, value);
      };
    },
    { key: STATE_KEY, body },
  );
  await page.getByRole('textbox', { name: 'Votre message' }).fill(body);
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.getByRole('button', { name: 'Échec de l’envoi · Réessayer' })).toBeVisible();
  expect(
    await page.evaluate(
      ({ key, body }) =>
        JSON.parse(localStorage.getItem(key)!).messages.filter(
          (message: { body: string }) => message.body === body,
        ).length,
      { key: STATE_KEY, body },
    ),
  ).toBe(0);
  await page.getByRole('button', { name: 'Échec de l’envoi · Réessayer' }).click();
  await expect(page.locator('.bubble').filter({ hasText: body })).toHaveCount(1);
  await expect(page.locator('.bubble.pending')).toHaveCount(0);
  expect(
    await page.evaluate(
      ({ key, body }) =>
        JSON.parse(localStorage.getItem(key)!).messages.filter(
          (message: { body: string }) => message.body === body,
        ).length,
      { key: STATE_KEY, body },
    ),
  ).toBe(1);
  await page.reload();
  await page.getByRole('button', { name: /Le groupe/ }).click();
  await expect(page.locator('.bubble').filter({ hasText: body })).toHaveCount(1);
});

test('malicious character Markdown is inert in the editor preview and the player sheet', async ({
  page,
  context,
}) => {
  await enterPlayer(page);
  const gm = await context.newPage();
  await enterGM(gm);
  await gm
    .getByRole('navigation', { name: 'Administration de la partie' })
    .getByRole('button', { name: /Personnages/ })
    .click();
  await gm.getByRole('button', { name: 'Modifier SEO YUN', exact: true }).click();
  const payload = [
    '**Texte sûr conservé**',
    '<script>globalThis.__markdownExecuted = true</script>',
    '<img src="/xss-probe" onerror="globalThis.__markdownExecuted = true">',
    '<svg onload="globalThis.__markdownExecuted = true"></svg>',
    '<iframe srcdoc="<script>parent.__markdownExecuted=true</script>"></iframe>',
    '<a href="javascript:globalThis.__markdownExecuted=true">Lien interdit</a>',
    '<p onclick="globalThis.__markdownExecuted=true">Paragraphe conservé</p>',
  ].join('\n\n');
  const unwantedRequests: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/xss-probe')) unwantedRequests.push(request.url());
  });
  await gm.getByLabel('Contexte', { exact: true }).fill(payload);
  await gm.getByRole('button', { name: 'Aperçu de la fiche' }).click();
  const preview = gm.locator('.character-sheet #contexte .rich-text');
  await expect(preview.locator('strong')).toHaveText('Texte sûr conservé');
  await expect(
    preview.locator(
      'script,img,svg,iframe,math,object,embed,a,[onclick],[onload],[onerror],[href]',
    ),
  ).toHaveCount(0);
  await preview.getByText('Paragraphe conservé', { exact: true }).click();
  expect(
    await gm.evaluate(
      () => (globalThis as typeof globalThis & { __markdownExecuted?: boolean }).__markdownExecuted,
    ),
  ).toBeUndefined();
  await gm.getByRole('button', { name: 'Revenir à l’éditeur' }).click();
  await gm.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
  await expect(gm.getByRole('status')).toContainText('La fiche a été enregistrée.');
  const sheet = page.locator('.character-sheet #contexte .rich-text');
  await expect(sheet.locator('strong')).toHaveText('Texte sûr conservé');
  await expect(
    sheet.locator('script,img,svg,iframe,math,object,embed,a,[onclick],[onload],[onerror],[href]'),
  ).toHaveCount(0);
  await sheet.getByText('Paragraphe conservé', { exact: true }).click();
  expect(
    await page.evaluate(
      () => (globalThis as typeof globalThis & { __markdownExecuted?: boolean }).__markdownExecuted,
    ),
  ).toBeUndefined();
  expect(unwantedRequests).toEqual([]);
  await gm.close();
});

test('revoking a participant in another demo tab clears the cached confidential sheet', async ({
  page,
  context,
}) => {
  await enterPlayer(page);
  await expect(page.locator('.character-sheet')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { name: 'Tes informations confidentielles' }),
  ).toBeAttached();
  const gm = await context.newPage();
  await enterGM(gm);
  const camille = gm
    .locator('.character-tile')
    .filter({ has: gm.getByRole('heading', { name: 'SEO YUN', exact: true }) });
  await camille.getByRole('button', { name: 'Gérer l’accès', exact: true }).click();
  await camille.getByRole('button', { name: 'Révoquer', exact: true }).click();
  await expect(camille).toContainText('Accès révoqué');
  await expect(page.getByRole('button', { name: 'Découvrir mon personnage' })).toBeVisible();
  await expect(page.locator('.character-sheet')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Votre accès n’est plus actif.');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Découvrir mon personnage' })).toBeVisible();
  await expect(page.locator('.character-sheet')).toHaveCount(0);
  await gm.close();
});
