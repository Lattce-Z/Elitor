import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoSaveScheduler, type SaveResult } from '../src/renderer/src/lib/autosave';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AutoSaveScheduler 防抖与串行', () => {
  it('连续编辑只保存最后一次内容，且要等防抖时间', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'a');
    vi.advanceTimersByTime(500);
    s.schedule(1, 'ab');
    vi.advanceTimersByTime(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(1, 'ab');
    expect(s.hasPending()).toBe(false);
    s.dispose();
  });

  it('不同标签各自独立调度', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'one');
    s.schedule(2, 'two');
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledWith(1, 'one');
    expect(save).toHaveBeenCalledWith(2, 'two');
    s.dispose();
  });

  it('保存期间的新输入在完成后重新防抖保存最新内容', async () => {
    let resolveFirst!: (r: SaveResult) => void;
    const save = vi
      .fn<(id: number, content: string) => Promise<SaveResult>>()
      .mockImplementationOnce(
        () =>
          new Promise<SaveResult>((r) => {
            resolveFirst = r;
          }),
      )
      .mockResolvedValue('saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });

    s.schedule(1, 'v1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith(1, 'v1');

    // 第一次保存还没返回时用户继续输入
    s.schedule(1, 'v2');
    await vi.advanceTimersByTimeAsync(1000);
    // 进行中，不会并发第二次保存
    expect(save).toHaveBeenCalledTimes(1);
    expect(s.hasPending()).toBe(true);

    resolveFirst('saved');
    await vi.advanceTimersByTimeAsync(0);
    // 完成后按防抖重新保存 v2
    await vi.advanceTimersByTimeAsync(999);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(1, 'v2');
    expect(s.hasPending()).toBe(false);
    s.dispose();
  });
});

describe('AutoSaveScheduler 失败、取消与冲刷', () => {
  it('保存失败后保留 pending，不自动重试，flush 时再试', async () => {
    const save = vi
      .fn<(id: number, content: string) => Promise<SaveResult>>()
      .mockResolvedValueOnce('error')
      .mockResolvedValueOnce('saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'v1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(s.hasPending()).toBe(true);

    // 超过很多个防抖周期也不会自己重试
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(1);

    await s.flush(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(s.hasPending()).toBe(false);
    s.dispose();
  });

  it('save 抛异常按失败处理', async () => {
    const save = vi
      .fn<(id: number, content: string) => Promise<SaveResult>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'v1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.hasPending()).toBe(true);
    await s.flush(1);
    expect(s.hasPending()).toBe(false);
    s.dispose();
  });

  it('cancel 取消待保存内容（关闭标签）', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'v1');
    s.cancel(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).not.toHaveBeenCalled();
    expect(s.hasPending()).toBe(false);
    s.dispose();
  });

  it('flushAll 立即保存所有待保存标签，不等防抖', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'one');
    s.schedule(2, 'two');
    await s.flushAll();
    expect(save).toHaveBeenCalledTimes(2);
    expect(s.hasPending()).toBe(false);
    // 防抖定时器已清掉，不会再触发
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
    s.dispose();
  });

  it('dispose 后不再调度保存', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'v1');
    s.dispose();
    s.schedule(1, 'v2');
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).not.toHaveBeenCalled();
  });

  it('修改防抖时长后，已排队内容按新时长重新计时', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => 'saved');
    const s = new AutoSaveScheduler({ delayMs: 1000, save });
    s.schedule(1, 'v1');
    vi.advanceTimersByTime(600);
    s.setDelay(3000);
    // 旧计时被清掉，再等 1000ms 不会触发
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
    // 新时长从重排时刻算起：再过 1400ms 仍不够，满 3000ms 才保存
    await vi.advanceTimersByTimeAsync(1400);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(1, 'v1');
    s.dispose();
  });
});
