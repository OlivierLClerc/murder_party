import type { Character } from './types';

export function freshCharacter(gameId: string): Character {
  return {
    id: crypto.randomUUID(),
    gameId,
    name: '',
    firstName: '',
    sex: '',
    age: 25,
    portrait: '',
    accent: '#d5e894',
    context: '',
    dayOf: '',
    relations: [],
    secrets: [],
    objectives: [],
  };
}
