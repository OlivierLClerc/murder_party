import { describe, expect, it } from 'vitest';
import {
  defaultGameRules,
  gameRules,
  normalizeGameRules,
  validateStoredGameRules,
} from '../src/lib/rules';

describe('shared game rules', () => {
  it('uses fresh defaults and preserves explicitly empty rulebooks', () => {
    const defaults = defaultGameRules();
    expect(defaults.map((section) => [section.title, section.content])).toEqual([
      ['Pitch', ''],
      ['Corruption', ''],
      ['Objectifs', ''],
    ]);
    defaults[0].content = 'Draft';
    expect(defaultGameRules()[0].content).toBe('');
    const legacy = { id: 'game', name: 'Partie', createdAt: '' };
    expect(gameRules(legacy)).toEqual(defaultGameRules());
    expect(gameRules({ ...legacy, rules: [] })).toEqual([]);
    const saved = [{ id: 'custom', title: 'Règle', content: 'Texte' }];
    gameRules({ ...legacy, rules: saved })[0].content = 'Draft';
    expect(saved[0].content).toBe('Texte');
  });

  it('normalizes titles, preserves Markdown and returns independent sections', () => {
    const input = [
      { id: 'custom_01-uuid', title: '  Ma règle \n', content: '  **Texte**\n\n- Détail\n' },
    ];
    const sections = normalizeGameRules(input);
    expect(sections).toEqual([{ ...input[0], title: 'Ma règle' }]);
    sections[0].content = 'Changed';
    expect(input[0].content).toBe('  **Texte**\n\n- Détail\n');
    expect(normalizeGameRules([])).toEqual([]);
    expect(
      normalizeGameRules([{ id: 'unicode', title: '🎃'.repeat(120), content: '🎃'.repeat(50000) }]),
    ).toHaveLength(1);
  });

  it('validates loaded rules without changing the saved comparison snapshot', () => {
    const stored = [{ content: '  Texte\n', title: ' Titre ', id: 'external' }];
    const copied = validateStoredGameRules(stored);
    expect(copied).toEqual(stored);
    expect(JSON.stringify(copied)).toBe(
      JSON.stringify([{ id: 'external', title: ' Titre ', content: '  Texte\n' }]),
    );
    copied[0].content = 'Draft';
    expect(stored[0].content).toBe('  Texte\n');
    expect(() => validateStoredGameRules([{ ...stored[0], id: 'invalid id' }])).toThrow();
  });

  it('rejects invalid structure, ambiguous ids and oversized sections', () => {
    const section = { id: 'valid', title: 'Titre', content: '' };
    const invalid = [
      null,
      {},
      [null],
      [{ ...section, extra: true }],
      [{ ...section, id: '' }],
      [{ ...section, id: 'has space' }],
      [{ ...section, id: 'a'.repeat(101) }],
      [section, { ...section }],
      [{ ...section, title: ' \n\t' }],
      [{ ...section, title: '🎃'.repeat(121) }],
      [{ ...section, content: 42 }],
      [{ ...section, content: 'x'.repeat(50001) }],
      Array.from({ length: 51 }, (_, index) => ({ ...section, id: `rule-${index}` })),
    ];
    for (const input of invalid) expect(() => normalizeGameRules(input)).toThrow();
  });

  it('limits total UTF-8 size even when every individual section is valid', () => {
    const section = { title: 'Texte', content: '🎃'.repeat(50000) };
    const withinLimit = Array.from({ length: 5 }, (_, index) => ({
      ...section,
      id: `rule-${index}`,
    }));
    expect(normalizeGameRules(withinLimit)).toHaveLength(5);
    expect(() => normalizeGameRules([...withinLimit, { ...section, id: 'sixth' }])).toThrow('1 Mo');
  });
});
