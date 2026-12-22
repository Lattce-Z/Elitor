// 自动保存调度器（纯逻辑，不依赖 React / Electron，可用假定时器单测）。
// 规则（v1，用户确认）：
//   - 默认开启，仅对已有真实路径的标签生效；未命名标签不自动保存
//   - 编辑停止 delayMs 后落盘（防抖），同一标签串行写
//   - 保存期间又有新输入：等当前保存完成后重新防抖保存最新内容
//   - 失败/取消：保留待保存内容，不自动死循环重试；下次编辑或手动 flush 时再试

export const AUTOSAVE_KEY = 'elitor.autosave';
export const AUTOSAVE_DELAY_KEY = 'elitor.autosave.delay';
export const AUTOSAVE_DELAY_MS = 1500;
/** 设置页提供的防抖时长档位（毫秒） */
export const AUTOSAVE_DELAY_OPTIONS = [800, 1500, 3000, 5000];

export type SaveResult = 'saved' | 'canceled' | 'error';

export interface AutoSaveOptions {
  delayMs?: number;
  save: (tabId: number, content: string) => Promise<SaveResult>;
}

export class AutoSaveScheduler {
  private delayMs: number;
  private readonly save: AutoSaveOptions['save'];
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly inFlight = new Map<number, Promise<void>>();
  private readonly pending = new Map<number, string>();
  private disposed = false;

  constructor(options: AutoSaveOptions) {
    this.delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
    this.save = options.save;
  }

  /**
   * 修改防抖时长（设置页）。已排队的待保存内容按新时长重新计时，
   * 正在写入的标签不受影响（完成后仍按最新时长重新防抖）。
   */
  setDelay(delayMs: number): void {
    if (this.disposed || !Number.isFinite(delayMs) || delayMs < 0) return;
    if (delayMs === this.delayMs) return;
    this.delayMs = delayMs;
    for (const [tabId, content] of [...this.pending]) {
      if (this.inFlight.has(tabId)) continue;
      this.schedule(tabId, content);
    }
  }

  schedule(tabId: number, content: string): void {
    if (this.disposed) return;
    this.pending.set(tabId, content);
    this.clearTimer(tabId);
    this.timers.set(
      tabId,
      setTimeout(() => {
        this.timers.delete(tabId);
        void this.start(tabId);
      }, this.delayMs),
    );
  }

  cancel(tabId: number): void {
    this.clearTimer(tabId);
    this.pending.delete(tabId);
  }

  cancelAll(): void {
    for (const tabId of [...this.timers.keys()]) this.clearTimer(tabId);
    this.pending.clear();
  }

  hasPending(): boolean {
    return this.pending.size > 0 || this.timers.size > 0 || this.inFlight.size > 0;
  }

  /** 立即保存某个标签待保存的内容（不等防抖）；没有待保存内容时直接返回 */
  async flush(tabId: number): Promise<void> {
    this.clearTimer(tabId);
    await this.start(tabId);
    await this.inFlight.get(tabId);
  }

  /** 立即冲刷所有标签的待保存内容（窗口失焦/关闭前） */
  async flushAll(): Promise<void> {
    // 先把已排队的定时器转成立即保存
    for (const tabId of [...this.timers.keys()]) {
      this.clearTimer(tabId);
      await this.start(tabId);
    }
    await Promise.all([...this.inFlight.values()]);
    // 处理保存期间又新排队的内容（最多若干轮，失败的不在这里无限重试）
    for (let round = 0; round < 3; round++) {
      const ids = [...this.pending.keys()].filter((id) => !this.inFlight.has(id));
      if (ids.length === 0) break;
      for (const id of ids) {
        this.clearTimer(id);
        await this.start(id);
      }
      await Promise.all([...this.inFlight.values()]);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelAll();
  }

  private clearTimer(tabId: number): void {
    const t = this.timers.get(tabId);
    if (t !== undefined) {
      clearTimeout(t);
      this.timers.delete(tabId);
    }
  }

  private async start(tabId: number): Promise<void> {
    if (this.disposed) return;
    if (this.inFlight.has(tabId)) return; // 进行中保存完成后会处理 pending
    const content = this.pending.get(tabId);
    if (content === undefined) return;
    this.pending.delete(tabId);

    const task = (async () => {
      let result: SaveResult;
      try {
        result = await this.save(tabId, content);
      } catch {
        result = 'error';
      }
      if (result === 'saved') {
        if (!this.disposed && this.pending.has(tabId)) {
          // 保存期间又有新内容：重新防抖
          this.schedule(tabId, this.pending.get(tabId)!);
        }
      } else if (!this.pending.has(tabId)) {
        // 保留最新内容供下次编辑或手动 flush；不自动重试
        this.pending.set(tabId, content);
      }
    })();

    this.inFlight.set(tabId, task);
    try {
      await task;
    } finally {
      this.inFlight.delete(tabId);
    }
  }
}
