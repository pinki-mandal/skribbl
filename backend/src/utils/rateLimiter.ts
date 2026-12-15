/**
 * Sliding-window per-socket rate limiter for Socket.IO events.
 */
export class SocketRateLimiter {
  private readonly timestampsByKey: Map<string, number[]> = new Map();

  public allow(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (this.timestampsByKey.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      this.timestampsByKey.set(key, recent);
      return false;
    }

    recent.push(now);
    this.timestampsByKey.set(key, recent);
    return true;
  }

  public clearSocket(socketId: string): void {
    for (const key of this.timestampsByKey.keys()) {
      if (key.startsWith(`${socketId}:`)) {
        this.timestampsByKey.delete(key);
      }
    }
  }
}
