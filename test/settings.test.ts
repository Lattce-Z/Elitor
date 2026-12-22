import { describe, expect, it } from 'vitest';
import { normalizeAutoSaveDelay, normalizeViewMode } from '../src/renderer/src/lib/settings';
import { AUTOSAVE_DELAY_MS } from '../src/renderer/src/lib/autosave';

describe('设置值容错', () => {
  it('自动保存时长只接受设置页提供的档位', () => {
    expect(normalizeAutoSaveDelay(800)).toBe(800);
    expect(normalizeAutoSaveDelay(5000)).toBe(5000);
    expect(normalizeAutoSaveDelay(1234)).toBe(AUTOSAVE_DELAY_MS);
    expect(normalizeAutoSaveDelay(Number.NaN)).toBe(AUTOSAVE_DELAY_MS);
    expect(normalizeAutoSaveDelay(Number.POSITIVE_INFINITY)).toBe(AUTOSAVE_DELAY_MS);
  });

  it('默认视图值损坏时回落为所见即所得', () => {
    expect(normalizeViewMode('source')).toBe('source');
    expect(normalizeViewMode('split')).toBe('split');
    expect(normalizeViewMode('preview')).toBe('wysiwyg');
    expect(normalizeViewMode(null)).toBe('wysiwyg');
  });
});