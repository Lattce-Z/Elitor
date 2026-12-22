// 设置页的纯数据：默认视图与自动保存时长。
// 自动保存开关（elitor.autosave）与目录开合（elitor.outline.open）沿用原有 key，
// 这里只补 1.4 新增的两项；读取一律带容错，存储不可用或值损坏时回落到默认值。

import {
  AUTOSAVE_DELAY_KEY,
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_DELAY_OPTIONS,
} from './autosave';
import type { ViewMode } from './documents';

export const DEFAULT_VIEW_KEY = 'elitor.defaultView';

const VIEWS: readonly ViewMode[] = ['wysiwyg', 'source', 'split'];

export function normalizeViewMode(value: unknown): ViewMode {
  return VIEWS.includes(value as ViewMode) ? (value as ViewMode) : 'wysiwyg';
}

export function loadDefaultView(): ViewMode {
  try {
    return normalizeViewMode(localStorage.getItem(DEFAULT_VIEW_KEY));
  } catch {
    return 'wysiwyg';
  }
}

export function saveDefaultView(view: ViewMode): void {
  try {
    localStorage.setItem(DEFAULT_VIEW_KEY, normalizeViewMode(view));
  } catch {
    /* 存储不可用则忽略 */
  }
}

/** 只接受设置页提供的档位，其他值（含损坏数据）回落到默认 1.5s */
export function normalizeAutoSaveDelay(ms: number): number {
  return Number.isFinite(ms) && AUTOSAVE_DELAY_OPTIONS.includes(ms)
    ? ms
    : AUTOSAVE_DELAY_MS;
}

export function loadAutoSaveDelay(): number {
  try {
    return normalizeAutoSaveDelay(Number(localStorage.getItem(AUTOSAVE_DELAY_KEY)));
  } catch {
    return AUTOSAVE_DELAY_MS;
  }
}

export function saveAutoSaveDelay(ms: number): void {
  try {
    localStorage.setItem(AUTOSAVE_DELAY_KEY, String(normalizeAutoSaveDelay(ms)));
  } catch {
    /* 存储不可用则忽略 */
  }
}