import type { Game, RuleSection } from './types';

export const MAX_RULE_SECTIONS = 50;
export const MAX_RULES_BYTES = 1024 * 1024;

export function defaultGameRules(): RuleSection[] {
  return [
    { id: 'pitch', title: 'Pitch', content: '' },
    { id: 'corruption', title: 'Corruption', content: '' },
    { id: 'objectifs', title: 'Objectifs', content: '' },
  ];
}

/** Preserve an intentionally empty rulebook and keep editor drafts independent. */
export function gameRules(game: Game): RuleSection[] {
  return (game.rules ?? defaultGameRules()).map((section) => ({ ...section }));
}

/** Preserve stored values for compare-and-swap while making key order predictable. */
export function validateStoredGameRules(input: unknown): RuleSection[] {
  normalizeGameRules(input);
  return (input as RuleSection[]).map(({ id, title, content }) => ({ id, title, content }));
}

export function normalizeGameRules(input: unknown): RuleSection[] {
  if (!Array.isArray(input) || input.length > MAX_RULE_SECTIONS)
    throw new Error('Les règles doivent contenir au maximum 50 sections.');
  const ids = new Set<string>();
  const sections = input.map((value, index): RuleSection => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`La section ${index + 1} est invalide.`);
    if (
      Object.keys(value).length !== 3 ||
      !['id', 'title', 'content'].every((key) => Object.hasOwn(value, key))
    )
      throw new Error(
        `La section ${index + 1} doit contenir uniquement un identifiant, un titre et un contenu.`,
      );
    const { id, title, content } = value;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || ids.has(id))
      throw new Error(
        `L’identifiant de la section ${index + 1} est invalide ou utilisé plusieurs fois.`,
      );
    if (typeof title !== 'string' || !title.trim() || [...title.trim()].length > 120)
      throw new Error(
        `Le titre de la section ${index + 1} doit contenir entre 1 et 120 caractères.`,
      );
    if (typeof content !== 'string' || [...content].length > 50000)
      throw new Error(
        `Le contenu de la section ${index + 1} doit être un texte de 50 000 caractères maximum.`,
      );
    ids.add(id);
    return { id, title: title.trim(), content };
  });
  // PostgreSQL's jsonb text adds a space after each colon and comma.
  const jsonBytes =
    new TextEncoder().encode(JSON.stringify(sections)).byteLength +
    Math.max(0, 6 * sections.length - 1);
  if (jsonBytes > MAX_RULES_BYTES)
    throw new Error('L’ensemble des règles doit tenir dans 1 Mo de texte.');
  return sections;
}
