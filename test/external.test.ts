import { describe, expect, it } from 'vitest';
import { isDiskChanged, statStamp } from '../src/renderer/src/lib/external';

describe('外部修改检测', () => {
  it('stat -> 标记，非法值返回 null', () => {
    expect(statStamp({ mtimeMs: 100, size: 12 })).toBe('100:12');
    expect(statStamp(null)).toBeNull();
    expect(statStamp({ mtimeMs: Number.NaN, size: 1 })).toBeNull();
  });

  it('mtime 或 size 变化都算磁盘被改过', () => {
    expect(isDiskChanged('100:12', { mtimeMs: 101, size: 12 })).toBe(true);
    expect(isDiskChanged('100:12', { mtimeMs: 100, size: 13 })).toBe(true);
    expect(isDiskChanged('100:12', { mtimeMs: 100, size: 12 })).toBe(false);
  });

  it('没有基准或读不到 stat 时不误报', () => {
    expect(isDiskChanged(null, { mtimeMs: 100, size: 12 })).toBe(false);
    expect(isDiskChanged('100:12', null)).toBe(false);
  });
});