import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const resumeHint =
  'La reprise est ambiguë. Vérifiez la partie dans l’administration ou choisissez un autre DEMO_GAME_NAME ; aucun contenu existant ne sera remplacé.';

export function uniqueSeedGame(games) {
  if (games.length > 1) throw new Error(`Plusieurs parties portent ce nom. ${resumeHint}`);
  return games[0] || null;
}

/** Match fixtures before making any changes. Existing sheets and access codes stay untouched. */
export function planSeedResume(names, firstNames, characters, participants, progress = null) {
  if (
    characters.some((c) => !names.includes(c.name)) ||
    participants.some((p) => !firstNames.includes(p.first_name))
  ) {
    throw new Error(
      `La partie contient des personnages ou participants non reconnus. ${resumeHint}`,
    );
  }
  const plan = names.map((name, index) => {
    const matches = characters.filter((c) => c.name === name);
    const people = participants.filter((p) => p.first_name === firstNames[index]);
    if (matches.length > 1 || people.length > 1)
      throw new Error(`Identités de démonstration en double. ${resumeHint}`);
    const character = matches[0] || null;
    const participant = people[0] || null;
    if (
      (participant && (!character || participant.character_id !== character.id)) ||
      (character &&
        participants.some((p) => p.character_id === character.id && p.id !== participant?.id))
    ) {
      throw new Error(`L’affectation d’un personnage a changé. ${resumeHint}`);
    }
    return { name, firstName: firstNames[index], character, participant };
  });
  for (const saved of progress?.participants || []) {
    const item = plan.find((p) => p.participant?.id === saved.participantId);
    if (!item || saved.character !== item.name || saved.firstName !== item.firstName) {
      throw new Error(
        `Le fichier de codes ne correspond plus aux participants de cette partie. ${resumeHint}`,
      );
    }
  }
  return plan;
}

export function assertProgressScope(progress, game, projectUrl) {
  if (!progress) return;
  if (
    !game ||
    progress.gameId !== game.id ||
    (progress.projectUrl && progress.projectUrl !== projectUrl)
  ) {
    throw new Error(
      'Le fichier .local/seed-access.json appartient à une autre partie ou à un autre projet. Conservez-le dans un endroit privé avant de le déplacer pour initialiser cette partie.',
    );
  }
}

export function retainSeedCredential(progress, entry) {
  const existing = progress.participants.find((p) => p.participantId === entry.participantId);
  if (existing) {
    if (
      existing.firstName !== entry.firstName ||
      existing.character !== entry.character ||
      (entry.code && existing.code && entry.code !== existing.code)
    ) {
      throw new Error(
        'Une entrée du fichier de codes est incompatible avec la reprise. Aucun code enregistré n’a été remplacé.',
      );
    }
    return progress;
  }
  return { ...progress, participants: [...progress.participants, entry] };
}

export async function readSeedProgress(path) {
  let raw;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const value = JSON.parse(raw);
    if (
      !value ||
      typeof value.gameId !== 'string' ||
      typeof value.gameName !== 'string' ||
      !Array.isArray(value.participants)
    )
      throw new Error();
    const ids = new Set();
    for (const entry of value.participants) {
      if (
        !entry ||
        typeof entry.participantId !== 'string' ||
        typeof entry.firstName !== 'string' ||
        typeof entry.character !== 'string' ||
        (entry.code !== undefined && entry.code !== null && typeof entry.code !== 'string') ||
        ids.has(entry.participantId)
      )
        throw new Error();
      ids.add(entry.participantId);
    }
    return value;
  } catch {
    // A JSON parser error can contain a fragment of a saved access code.
    throw new Error(
      'Le fichier .local/seed-access.json est illisible ou ambigu. Conservez une copie privée et corrigez-le avant de reprendre ; il n’a pas été modifié.',
    );
  }
}

/** Flush each received code before the next network operation; replace the progress file atomically. */
export async function writeSeedProgress(path, progress) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(progress, null, 2), 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, path);
  } catch {
    // Retain the completed private temporary file: it may hold the only copy of a new code.
    throw new Error(
      `La sauvegarde n’a pas pu être finalisée. Les codes reçus sont conservés dans ${temporary}. Déplacez ce fichier vers ${path} avant de reprendre.`,
    );
  }
}
