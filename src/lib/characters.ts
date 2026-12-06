import type { Character } from './types';

export const DEFAULT_ACCENT = '#e8812e';

export function displayAccent(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) && !['#d5e894', '#dce8ae'].includes(value.toLowerCase())
    ? value
    : DEFAULT_ACCENT;
}

export function freshCharacter(gameId: string): Character {
  return {
    id: crypto.randomUUID(),
    gameId,
    name: '',
    firstName: '',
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
