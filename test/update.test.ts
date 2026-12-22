import { describe, expect, it } from 'vitest';
import { compareVersions, isNewer, parseVersion } from '../src/renderer/src/lib/update';

describe('版本比较', () => {
  it('解析 v 前缀与预发布标签', () => {
    expect(parseVersion('v1.4.0')).toEqual({ main: [1, 4, 0], pre: null });
    expect(parseVersion('1.4.0-beta.2')).toEqual({ main: [1, 4, 0], pre: 'beta.2' });
    expect(parseVersion('1.4.0+build')).toEqual({ main: [1, 4, 0], pre: null });
  });

  it('按数字段比较，段落数不同也能比', () => {
    expect(compareVersions('1.4.0', '1.3.9')).toBe(1);
    expect(compareVersions('1.4', '1.4.0')).toBe(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('2.0.0', '10.0.0')).toBe(-1);
  });

  it('正式版高于同号预发布版', () => {
    expect(compareVersions('1.5.0', '1.5.0-beta.1')).toBe(1);
    expect(compareVersions('1.5.0-beta.1', '1.5.0')).toBe(-1);
    expect(compareVersions('1.5.0-beta.2', '1.5.0-beta.1')).toBe(1);
  });

  it('非法段落按 0 处理，不抛错', () => {
    expect(compareVersions('x.y.z', '0.0.0')).toBe(0);
    expect(isNewer('1.4.1', '1.4.0')).toBe(true);
    expect(isNewer('1.4.0', '1.4.0')).toBe(false);
  });
});