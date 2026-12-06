import type { Repository } from './types';
import { createSupabaseRepository } from './supabase';

const url = import.meta.env.VITE_SUPABASE_URL || '';
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const demo = import.meta.env.VITE_DEMO_MODE === 'true' || (import.meta.env.DEV && (!url || !key));
let demoRepository: Promise<Repository> | undefined;
function getDemo(): Promise<Repository> {
  // Vite eliminates this import in production when VITE_DEMO_MODE is false.
  return (demoRepository ??= import('./demo').then((module) => module.createDemoRepository()));
}

function lazyDemo(): Repository {
  return {
    mode: 'demo',
    getIdentity: () => getDemo().then((repo) => repo.getIdentity()),
    loginCode: (code) => getDemo().then((repo) => repo.loginCode(code)),
    loginGM: (email, password) => getDemo().then((repo) => repo.loginGM(email, password)),
    loginDemo: (role, id) => getDemo().then((repo) => repo.loginDemo(role, id)),
    logout: () => getDemo().then((repo) => repo.logout()),
    load: (id) => getDemo().then((repo) => repo.load(id)),
    messages: (id, before) => getDemo().then((repo) => repo.messages(id, before)),
    sendMessage: (id, body, file, messageId, options) =>
      getDemo().then((repo) => repo.sendMessage(id, body, file, messageId, options)),
    markRead: (id, through) => getDemo().then((repo) => repo.markRead(id, through)),
    subscribe: (id, onChange, onState) => {
      let canceled = false;
      let cleanup: (() => void) | undefined;
      void getDemo().then((repo) => {
        if (!canceled) cleanup = repo.subscribe(id, onChange, onState);
      });
      return () => {
        canceled = true;
        cleanup?.();
      };
    },
    createGame: (name) => getDemo().then((repo) => repo.createGame(name)),
    renameGame: (id, name) => getDemo().then((repo) => repo.renameGame(id, name)),
    saveGameRules: (id, sections, expected) =>
      getDemo().then((repo) => repo.saveGameRules(id, sections, expected)),
    saveCharacter: (character) => getDemo().then((repo) => repo.saveCharacter(character)),
    deleteCharacter: (id) => getDemo().then((repo) => repo.deleteCharacter(id)),
    uploadPortrait: (gameId, characterId, file) =>
      getDemo().then((repo) => repo.uploadPortrait(gameId, characterId, file)),
    saveParticipant: (gameId, data) => getDemo().then((repo) => repo.saveParticipant(gameId, data)),
    removeParticipant: (id) => getDemo().then((repo) => repo.removeParticipant(id)),
    accessCode: (id, action) => getDemo().then((repo) => repo.accessCode(id, action)),
  };
}

function unconfigured(): Repository {
  const fail = async (): Promise<never> => {
    throw new Error(
      'Cette installation doit être configurée avec VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.',
    );
  };
  return {
    mode: 'supabase',
    getIdentity: fail,
    loginCode: fail,
    loginGM: fail,
    loginDemo: fail,
    logout: fail,
    load: fail,
    messages: fail,
    sendMessage: fail,
    markRead: fail,
    subscribe: (_id, _change, onState) => {
      onState('offline');
      return () => {};
    },
    createGame: fail,
    renameGame: fail,
    saveGameRules: fail,
    saveCharacter: fail,
    deleteCharacter: fail,
    uploadPortrait: fail,
    saveParticipant: fail,
    removeParticipant: fail,
    accessCode: fail,
  };
}

export const repository: Repository = demo
  ? lazyDemo()
  : url && key
    ? createSupabaseRepository(url, key)
    : unconfigured();
