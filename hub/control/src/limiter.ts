//  Limits by key and time (a person's or an address's tries in an hour),
//  in memory

//  A few attempts per address or account in a window, in memory
export class Limiter {
    hits = new Map<string, number[]>();
    private swept = -Infinity;
    max: number;
    windowMs: number;
    now: () => number;
    constructor(max: number, windowMs: number, now: () => number) {
        this.max = max;
        this.windowMs = windowMs;
        this.now = now;
    }
    allow(key: string): boolean {
        const since = this.now() - this.windowMs;
        //  keys not heard from lately let go, or anyone could fill this
        if (this.hits.size > 5000 && this.now() - this.swept > Math.min(this.windowMs, 60_000)) {
            this.swept = this.now();
            for (const [k, times] of this.hits) {
                if (!times.some(t => t > since)) {
                    this.hits.delete(k);
                }
            }
        }
        const recent = (this.hits.get(key) ?? []).filter(t => t > since);
        if (recent.length >= this.max) {
            this.hits.set(key, recent);
            return false;
        }
        recent.push(this.now());
        this.hits.set(key, recent);
        return true;
    }
}
