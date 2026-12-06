import { mkdir, writeFile } from 'node:fs/promises';
const css = await fetch(
  'https://fonts.googleapis.com/css2?family=DM+Sans:wght@100..1000&display=swap',
  {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    },
  },
).then((r) => r.text());
const url = [...css.matchAll(/url\((https:[^)]+)\)/g)].at(-1)?.[1];
if (!url) throw new Error('Font URL missing');
await mkdir('public/fonts', { recursive: true });
const response = await fetch(url);
if (!response.ok) throw new Error('Font download failed');
await writeFile('public/fonts/dm-sans.woff2', Buffer.from(await response.arrayBuffer()));
const license = await fetch(
  'https://raw.githubusercontent.com/google/fonts/main/ofl/dmsans/OFL.txt',
);
if (!license.ok) throw new Error('License download failed');
await writeFile('public/fonts/OFL.txt', await license.text());
console.log('DM Sans and its license downloaded.');
