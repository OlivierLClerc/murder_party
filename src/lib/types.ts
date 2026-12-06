export type Role = 'gm' | 'player';
export interface Identity {
  userId: string;
  role: Role;
  firstName: string;
}
export interface Game {
  id: string;
  name: string;
  createdAt: string;
  rules?: RuleSection[];
}
export interface RuleSection {
  id: string;
  title: string;
  content: string;
}
export interface Relation {
  id: string;
  name: string;
  description: string;
}
export interface Secret {
  id: string;
  description: string;
}
export interface Objective {
  id: string;
  description: string;
  points: number;
}
export interface Character {
  id: string;
  gameId: string;
  name: string;
  firstName: string;
  roleDescription?: string;
  sex: string;
  age: number;
  portrait: string;
  accent: string;
  isPress?: boolean;
  context: string;
  dayOf: string;
  relations: Relation[];
  secrets: Secret[];
  objectives: Objective[];
}
export interface Participant {
  id: string;
  gameId: string;
  userId: string;
  firstName: string;
  characterId: string | null;
  active: boolean;
}
export interface Attachment {
  id: string;
  path: string;
  url: string;
  name: string;
  mimeType: string;
  size: number;
}
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  isAnonymous?: boolean;
  isOwn?: boolean;
  body: string;
  createdAt: string;
  attachments: Attachment[];
}
export interface Conversation {
  id: string;
  gameId: string;
  kind: 'group' | 'private' | 'press';
  title: string;
  participantId: string | null;
  lastMessage: string;
  lastMessageAt: string | null;
  unread: number;
}
export interface Snapshot {
  identity: Identity;
  games: Game[];
  game: Game | null;
  participants: Participant[];
  characters: Character[];
  conversations: Conversation[];
}
export type ConnectionState = 'connected' | 'connecting' | 'offline';
export interface Repository {
  readonly mode: 'demo' | 'supabase';
  getIdentity(): Promise<Identity | null>;
  loginCode(code: string): Promise<void>;
  loginGM(email: string, password: string): Promise<void>;
  loginDemo(role: Role, participantId?: string): Promise<void>;
  logout(): Promise<void>;
  load(gameId?: string): Promise<Snapshot>;
  messages(conversationId: string, before?: string): Promise<Message[]>;
  refreshMessageImages?(messages: Message[]): Promise<Message[]>;
  sendMessage(
    conversationId: string,
    body: string,
    file?: File,
    id?: string,
    options?: { anonymous?: boolean },
  ): Promise<void>;
  markRead(conversationId: string, through: string): Promise<void>;
  subscribe(
    gameId: string,
    onChange: () => void,
    onState: (state: ConnectionState) => void,
  ): () => void;
  createGame(name: string): Promise<Game>;
  renameGame(id: string, name: string): Promise<void>;
  saveGameRules(
    gameId: string,
    sections: RuleSection[],
    expectedSections?: RuleSection[],
  ): Promise<void>;
  saveCharacter(character: Character): Promise<void>;
  deleteCharacter(id: string): Promise<void>;
  uploadPortrait(gameId: string, characterId: string, file: File): Promise<string>;
  saveParticipant(
    gameId: string,
    data: { id?: string; firstName: string; characterId: string | null },
  ): Promise<{ code?: string }>;
  removeParticipant(id: string): Promise<void>;
  accessCode(id: string, action: 'regenerate' | 'revoke'): Promise<string | null>;
}
