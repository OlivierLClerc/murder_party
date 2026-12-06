import type { Character } from './types';

export const DEFAULT_ACCENT = '#e8812e';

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
