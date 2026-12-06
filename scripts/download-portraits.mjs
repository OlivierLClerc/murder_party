import { mkdir, writeFile } from 'node:fs/promises';
const ids = [
  '1500648767791-00dcc994a43e',
  '1524504388940-b1c1722653e1',
  '1506794778202-cad84cf45f1d',
  '1534528741775-53994a69daeb',
  '1535713875002-d1d0cf377fde',
  '1524250502761-1ac6f2e30d43',
  '1501196354995-cbb51c65aaea',
  '1521119989659-a83eee488004',
  '1517841905240-472988babdf9',
];
await mkdir('public/portraits', { recursive: true });
await Promise.all(
  ids.map(async (id, index) => {
    const response = await fetch(
      `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&h=1200&q=85`,
    );
    if (!response.ok) throw new Error(`${id}: ${response.status}`);
    await writeFile(
      `public/portraits/${String(index + 1).padStart(2, '0')}.jpg`,
      Buffer.from(await response.arrayBuffer()),
    );
    console.log(`Portrait ${index + 1} downloaded`);
  }),
);
