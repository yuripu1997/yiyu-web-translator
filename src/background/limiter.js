export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** 每个引擎一个：限制并发数，并保证相邻请求的启动间隔。 */
export class Limiter {
  constructor({ concurrency = 2, minInterval = 0 } = {}) {
    this.concurrency = Math.max(1, concurrency);
    this.minInterval = minInterval;
    this.active = 0;
    this.queue = [];
    this.lastStart = 0;
    // 限流时临时放慢
    this.penaltyUntil = 0;
  }

  slowDown(ms = 1500) {
    this.penaltyUntil = Math.max(this.penaltyUntil, Date.now() + ms);
  }

  run(task, signal) {
    return new Promise((resolve, reject) => {
      const entry = { task, signal, resolve, reject };
      const onAbort = () => {
        const index = this.queue.indexOf(entry);
        if (index !== -1) {
          this.queue.splice(index, 1);
          reject(signal.reason);
        }
      };
      if (signal?.aborted) return reject(signal.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      entry.cleanup = () => signal?.removeEventListener("abort", onAbort);
      this.queue.push(entry);
      this.#next();
    });
  }

  async #next() {
    if (this.active >= this.concurrency || !this.queue.length) return;
    const entry = this.queue.shift();
    entry.cleanup();
    this.active += 1;
    try {
      const wait = Math.max(this.lastStart + this.minInterval, this.penaltyUntil) - Date.now();
      if (wait > 0) await sleep(wait, entry.signal);
      this.lastStart = Date.now();
      entry.resolve(await entry.task());
    } catch (error) {
      entry.reject(error);
    } finally {
      this.active -= 1;
      this.#next();
    }
  }
}
