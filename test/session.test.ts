import { describe, expect, it } from 'vitest';
import { SESSION_VERSION, buildSession, crashDraftTabs, parseSession } from '../src/renderer/src/lib/session';
import { createTab } from '../src/renderer/src/lib/documents';

describe('会话数据', () => {
  it('parseSession 接受合法结构', () => {
    const s = parseSession({
      version: SESSION_VERSION,
      activeIndex: 1,
      tabs: [
        { path: 'C:\\a.md', name: 'a.md', view: 'source' },
        { path: null, name: '未命名.md', view: 'wysiwyg', draft: '草稿内容' },
      ],
    });
    expect(s).not.toBeNull();
    expect(s!.activeIndex).toBe(1);
    expect(s!.tabs).toHaveLength(2);
    expect(s!.tabs[1].draft).toBe('草稿内容');
  });

  it('结构非法时整体返回 null', () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession('x')).toBeNull();
    expect(parseSession({ version: 999, tabs: [] })).toBeNull();
    expect(parseSession({ version: SESSION_VERSION, tabs: 'nope' })).toBeNull();
    expect(parseSession({ version: SESSION_VERSION, tabs: [] })).toBeNull();
  });

  it('跳过非法标签、修正活动下标', () => {
    const s = parseSession({
      version: SESSION_VERSION,
      activeIndex: 9,
      tabs: [
        { path: null, name: '', view: 'wysiwyg' },
        { path: '', name: 'x.md', view: 'source' },
        { path: '/a.md', name: 'a.md', view: 'unknown' },
        { path: '/b.md', name: 'b.md', view: 'split' },
      ],
    });
    expect(s!.tabs).toHaveLength(1);
    expect(s!.tabs[0].name).toBe('b.md');
    expect(s!.activeIndex).toBe(0);
  });

  it('空草稿视为无草稿', () => {
    const s = parseSession({
      version: SESSION_VERSION,
      tabs: [{ path: null, name: 'n.md', view: 'wysiwyg', draft: '' }],
    });
    expect(s!.tabs[0].draft).toBeUndefined();
  });

  it('buildSession 记录活动下标，脏标签才带草稿', () => {
    const tabs = [
      createTab(3, { path: '/a.md', name: 'a.md', content: 'A', view: 'source' }),
      createTab(7, { path: null, name: '未命名.md', content: 'B', modified: true }),
    ];
    const s = buildSession(tabs, 7);
    expect(s.activeIndex).toBe(1);
    expect(s.tabs[0].draft).toBeUndefined();
    expect(s.tabs[1].draft).toBe('B');
    expect(s.tabs[1].view).toBe('wysiwyg');
  });

  it('buildSession(includeDrafts=false) 不写草稿（正常退出）', () => {
    const tabs = [createTab(1, { path: null, content: 'X', modified: true })];
    const s = buildSession(tabs, 1, false);
    expect(s.tabs[0].draft).toBeUndefined();
  });

  it('crashDraftTabs 只保留带草稿的标签（从文件启动时只恢复崩溃残留）', () => {
    const parsed = parseSession({
      version: SESSION_VERSION,
      activeIndex: 0,
      tabs: [
        { path: 'C:\\clean.md', name: 'clean.md', view: 'wysiwyg' },
        { path: 'C:\\dirty.md', name: 'dirty.md', view: 'source', draft: '# 改了没存' },
        { path: null, name: '未命名.md', view: 'wysiwyg', draft: '临时记录' },
      ],
    })!;
    const drafts = crashDraftTabs(parsed);
    expect(drafts.map((t) => t.name)).toEqual(['dirty.md', '未命名.md']);
  });
});