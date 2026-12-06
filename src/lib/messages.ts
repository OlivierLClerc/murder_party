import type { Message } from './types';

export const MESSAGE_PAGE_SIZE = 50;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function messageCursor(message: Pick<Message, 'createdAt' | 'id'>): string {
  return `${message.createdAt}|${message.id}`;
}

export function parseMessageCursor(cursor: string): { createdAt: string; id: string | null } {
  const [createdAt, id, extra] = cursor.split('|');
  if (
    !timestamp.test(createdAt) ||
    !Number.isFinite(Date.parse(createdAt)) ||
    (id !== undefined && !uuid.test(id)) ||
    extra !== undefined
  )
    throw new Error('Repère de pagination invalide.');
  return { createdAt, id: id || null };
}

export function compareMessages(
  a: Pick<Message, 'createdAt' | 'id'>,
  b: Pick<Message, 'createdAt' | 'id'>,
): number {
  return a.createdAt < b.createdAt
    ? -1
    : a.createdAt > b.createdAt
      ? 1
      : a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0;
}

export function mergeMessages(previous: Message[], next: Message[]): Message[] {
  const records = new Map(previous.map((message) => [message.id, message]));
  next.forEach((message) => records.set(message.id, message));
  return [...records.values()].sort(compareMessages);
}

/** Close the entire disconnect gap, even if it exceeds one page, before marking any new data read. */
export async function reconcileMessageHistory(
  fetchPage: (before?: string) => Promise<Message[]>,
  existing: Message[],
  isCurrent: () => boolean = () => true,
): Promise<{ messages: Message[]; reachedStart: boolean }> {
  const known = new Set(existing.map((message) => message.id));
  let page = await fetchPage();
  let incoming = page;
  let reachedStart = page.length < MESSAGE_PAGE_SIZE;
  let previousCursor: string | undefined;
  while (
    existing.length &&
    !reachedStart &&
    !page.some((message) => known.has(message.id)) &&
    isCurrent()
  ) {
    const cursor = messageCursor(page[0]);
    if (cursor === previousCursor)
      throw new Error('La synchronisation des messages doit être relancée.');
    previousCursor = cursor;
    page = await fetchPage(cursor);
    incoming = mergeMessages(page, incoming);
    reachedStart = page.length < MESSAGE_PAGE_SIZE;
  }
  return { messages: mergeMessages(existing, incoming), reachedStart };
}
