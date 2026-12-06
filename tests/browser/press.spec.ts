import { test, expect, type Page } from '@playwright/test';

async function enterParticipant(page: Page, firstName: string) {
  await page.goto('/');
  await page.evaluate(async (name) => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    await repository.loginDemo('gm');
    const snapshot = await repository.load();
    const participant = snapshot.participants.find(
      (value: { firstName: string }) => value.firstName === name,
    );
    await repository.loginDemo('player', participant.id);
  }, firstName);
  await page.reload();
  await expect(page.getByRole('button', { name: /^La presse/ })).toBeVisible();
}

test('group anonymity is optional and anonymous retries retain their original choice', async ({
  context,
  page,
}) => {
  await enterParticipant(page, 'Camille');
  await page.getByRole('button', { name: /^Le groupe/ }).click();
  await page.getByRole('checkbox', { name: 'Envoyer anonymement' }).check();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'entracte.demo.v1' && value.includes('Message sans signature')) {
        Storage.prototype.setItem = original;
        throw new DOMException('Simulated storage error', 'QuotaExceededError');
      }
      original.call(this, key, value);
    };
  });
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Message sans signature');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.getByRole('button', { name: 'Échec de l’envoi · Réessayer' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Envoyer anonymement' }).uncheck();
  await page.getByRole('button', { name: 'Échec de l’envoi · Réessayer' }).click();
  await expect(page.locator('.bubble.pending')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Message avec signature');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  const other = await context.newPage();
  await enterParticipant(other, 'Alex');
  await other.getByRole('button', { name: /^Le groupe/ }).click();
  await expect(
    other.locator('.message').filter({ hasText: 'Message sans signature' }).locator('.sender'),
  ).toHaveText('Anonyme');
  await expect(
    other.locator('.message').filter({ hasText: 'Message avec signature' }).locator('.sender'),
  ).toHaveText('Camille');
});

test('press tips remain private and the press inbox is read-only, including after a role change', async ({
  context,
  page,
}) => {
  await enterParticipant(page, 'Camille');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  expect(await nav.getByRole('button').allTextContents()).toEqual(
    expect.arrayContaining(['Mon personnage', 'La presse']),
  );
  await page.getByRole('button', { name: /^La presse/ }).click();
  await expect(page.getByRole('heading', { name: 'La presse', exact: true })).toBeVisible();
  const anonymousOption = page.getByRole('checkbox', { name: /anonyme/i });
  await expect(anonymousOption).toBeChecked();
  await expect(anonymousOption).toBeDisabled();
  await page
    .getByRole('textbox', { name: 'Votre message' })
    .fill('Information réservée à la presse');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.getByText('Information réservée à la presse', { exact: true })).toBeVisible();

  const other = await context.newPage();
  await enterParticipant(other, 'Alex');
  await other.getByRole('button', { name: /^La presse/ }).click();
  await expect(other.getByText('Information réservée à la presse', { exact: true })).toHaveCount(0);

  const press = await context.newPage();
  await enterParticipant(press, 'Presse 1');
  await press.getByRole('button', { name: /^La presse/ }).click();
  await expect(press.getByText('Information réservée à la presse', { exact: true })).toBeVisible();
  await expect(press.locator('.sender')).toHaveText('Anonyme');
  await expect(press.getByRole('textbox', { name: 'Votre message' })).toHaveCount(0);
  await expect(press.getByRole('button', { name: 'Joindre une image' })).toHaveCount(0);
  await press.setViewportSize({ width: 320, height: 740 });
  expect(await press.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(press.getByRole('button', { name: /^La presse/ })).toBeInViewport();

  const gm = await context.newPage();
  await gm.goto('/');
  await gm.getByRole('button', { name: 'Ouvrir l’espace MJ' }).click();
  await gm.evaluate(async () => {
    const path = '/src/lib/repository.ts';
    const { repository } = await import(path);
    const snapshot = await repository.load();
    if (
      snapshot.conversations.some((conversation: { kind: string }) => conversation.kind === 'press')
    )
      throw new Error('GM sees press inbox');
    const character = snapshot.characters.find(
      (value: { name: string }) => value.name === 'PRESS 01',
    );
    await repository.saveCharacter({ ...character, isPress: false });
  });
  await expect(press.getByRole('textbox', { name: 'Votre message' })).toBeVisible();
  await expect(press.getByText('Information réservée à la presse', { exact: true })).toHaveCount(0);
});
