import { describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertProgressScope,
  planSeedResume,
  readSeedProgress,
  retainSeedCredential,
  uniqueSeedGame,
  writeSeedProgress,
} from '../scripts/lib/seed-progress.mjs';

const names = ['SEO HAN', 'YUNA SEO'];
const firstNames = ['Alex', 'Léa'];
const character = { id: 'character-a', name: names[0] };
const participant = { id: 'participant-a', first_name: firstNames[0], character_id: character.id };
const progress = () => ({
  gameId: 'game-a',
  gameName: '[DÉMO] ENTRACTE',
  projectUrl: 'https://project.supabase.co',
  participants: [] as {
    participantId: string;
    firstName: string;
    character: string;
    code?: string;
  }[],
});

describe('resuming a demonstration seed', () => {
  it('reuses the existing partial character without replacing its content', () => {
    const existing = { ...character, context: 'Content edited by the GM' };
    const plan = planSeedResume(names, firstNames, [existing], []);
    expect(plan[0].character).toBe(existing);
    expect(plan[0].participant).toBeNull();
    expect(plan[1].character).toBeNull();
    expect(existing.context).toBe('Content edited by the GM');
  });

  it('rejects duplicate names, ambiguous games and changed assignments', () => {
    expect(() => uniqueSeedGame([{ id: 'one' }, { id: 'two' }])).toThrow('Plusieurs parties');
    expect(() =>
      planSeedResume(names, firstNames, [character, { ...character, id: 'duplicate' }], []),
    ).toThrow('double');
    expect(() =>
      planSeedResume(
        names,
        firstNames,
        [character],
        [participant, { ...participant, id: 'duplicate' }],
      ),
    ).toThrow('double');
    expect(() =>
      planSeedResume(names, firstNames, [character], [{ ...participant, character_id: 'changed' }]),
    ).toThrow('affectation');
    expect(() =>
      planSeedResume(names, firstNames, [{ ...character, name: 'Renamed' }], []),
    ).toThrow('non reconnus');
    expect(() =>
      assertProgressScope(progress(), { id: 'different' }, progress().projectUrl),
    ).toThrow('autre partie');
  });

  it('preserves recorded access codes and refuses to replace them or recreate removed participants', () => {
    const entry = {
      participantId: participant.id,
      firstName: firstNames[0],
      character: names[0],
      code: 'test-existing-code',
    };
    const saved = retainSeedCredential(progress(), entry);
    expect(retainSeedCredential(saved, { ...entry, code: undefined })).toBe(saved);
    expect(() => retainSeedCredential(saved, { ...entry, code: 'test-other-code' })).toThrow(
      'remplacé',
    );
    expect(() => planSeedResume(names, firstNames, [character], [], saved)).toThrow(
      'ne correspond plus',
    );
    expect(
      planSeedResume(names, firstNames, [character], [participant], saved)[0].participant,
    ).toBe(participant);
  });

  it('retains the first received code when incrementally saving subsequent progress', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'entracte-seed-test-'));
    const path = join(directory, 'seed-access.json');
    try {
      expect(await readSeedProgress(path)).toBeNull();
      let saved = retainSeedCredential(progress(), {
        participantId: 'one',
        firstName: 'Alex',
        character: names[0],
        code: 'test-first-code',
      });
      await writeSeedProgress(path, saved);
      saved = retainSeedCredential(saved, {
        participantId: 'two',
        firstName: 'Léa',
        character: names[1],
        code: 'test-second-code',
      });
      await writeSeedProgress(path, saved);
      expect(
        (await readSeedProgress(path)).participants.map((p: { code: string }) => p.code),
      ).toEqual(['test-first-code', 'test-second-code']);
      await writeFile(path, '{"code":"test-secret-fragment"');
      await expect(readSeedProgress(path)).rejects.toThrow('illisible');
      try {
        await readSeedProgress(path);
      } catch (error) {
        expect((error as Error).message).not.toContain('test-secret-fragment');
      }
    } finally {
      for (const file of await readdir(directory)) await rm(join(directory, file));
      await rmdir(directory);
    }
  });
});
