import { describe, expect, it } from 'vitest';
import type { Message } from '../src/lib/types';
import {
  compareMessages,
  MESSAGE_PAGE_SIZE,
  messageCursor,
  parseMessageCursor,
  reconcileMessageHistory,
} from '../src/lib/messages';

function message(index: number, createdAt = '2026-12-06T12:00:00.123456+00:00'): Message {
  return {
    id: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    conversationId: 'conversation',
    senderId: 'sender',
    senderName: 'Camille',
    body: 'Lorem ipsum.',
    createdAt,
    attachments: [],
  };
}
function pageFetcher(records: Message[]) {
  const calls: (string | undefined)[] = [];
  return {
    calls,
    fetch: async (before?: string) => {
      calls.push(before);
      const cursor = before ? parseMessageCursor(before) : null;
      return records
        .filter(
          (row) =>
            !cursor ||
            row.createdAt < cursor.createdAt ||
            (row.createdAt === cursor.createdAt && cursor.id !== null && row.id < cursor.id),
        )
        .sort(compareMessages)
        .slice(-MESSAGE_PAGE_SIZE);
    },
  };
}

describe('message pagination and reconnect recovery', () => {
  it('preserves microseconds and includes an ID tie breaker', () => {
    const row = message(51);
    expect(parseMessageCursor(messageCursor(row))).toEqual({
      createdAt: row.createdAt,
      id: row.id,
    });
  });
  it('rejects filter grammar injection and malformed cursors before query construction', () => {
    for (const cursor of [
      'invalid',
      '2026-12-06T12:00:00Z|not-a-uuid',
      '2026-12-06T12:00:00Z),id.gt.0',
      `${messageCursor(message(1))}|extra`,
    ])
      expect(() => parseMessageCursor(cursor)).toThrow();
  });
  it('retrieves every message even when more than a page shares the same timestamp', async () => {
    const records = Array.from({ length: 121 }, (_, i) => message(i + 1));
    const { fetch } = pageFetcher(records);
    let rows = await fetch();
    let page = rows;
    while (page.length === MESSAGE_PAGE_SIZE) {
      page = await fetch(messageCursor(page[0]));
      rows = [...page, ...rows];
    }
    expect(rows.map((row) => row.id)).toEqual(records.map((row) => row.id));
  });
  it('closes a 125-message disconnect gap without losing older loaded history', async () => {
    const records = Array.from({ length: 175 }, (_, i) => message(i + 1));
    const { fetch, calls } = pageFetcher(records);
    const result = await reconcileMessageHistory(fetch, records.slice(0, 50));
    expect(result.messages.map((row) => row.id)).toEqual(records.map((row) => row.id));
    expect(calls).toHaveLength(3);
  });
  it('loads one page on first open and does not fetch unrelated old history during routine refresh', async () => {
    const records = Array.from({ length: 200 }, (_, i) => message(i + 1));
    const { fetch, calls } = pageFetcher(records);
    const initial = await reconcileMessageHistory(fetch, []);
    expect(initial.messages).toHaveLength(MESSAGE_PAGE_SIZE);
    expect(initial.reachedStart).toBe(false);
    expect(calls).toHaveLength(1);
    const refreshed = await reconcileMessageHistory(fetch, initial.messages);
    expect(refreshed.messages).toHaveLength(MESSAGE_PAGE_SIZE);
    expect(calls).toHaveLength(2);
  });
});
