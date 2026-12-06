import type { Character } from './types';

export const DEFAULT_ACCENT = '#e8812e';
export const MAX_ROLE_DESCRIPTION_LENGTH = 2000;

export function validateRoleDescription(value: unknown): string {
  if (typeof value !== 'string' || [...value].length > MAX_ROLE_DESCRIPTION_LENGTH)
    throw new Error('Le rôle doit être un texte de 2 000 caractères maximum.');
  return value;
}

export function freshCharacter(gameId: string): Character {
  return {
    id: crypto.randomUUID(),
    gameId,
    name: '',
    firstName: '',
    roleDescription: '',
    sex: '',
    age: 25,
    portrait: '',
    accent: DEFAULT_ACCENT,
    isPress: false,
    context: '',
    dayOf: '',
    relations: [],
    secrets: [],
    objectives: [],
  };
}
