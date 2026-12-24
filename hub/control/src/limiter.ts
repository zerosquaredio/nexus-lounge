//  At most so many in a while, each person, address or place apart: in
//  memory, and forgotten once the while is over

export class Limiter {
    private readonly times = new Map<string, number[]>();
    private swept = -Infinity;
    private readonly max: number;
    private readonly windowMs: number;
    private readonly now: () => number;

    constructor(max: number, windowMs: number, now: () => number) {
        this.max = max;
        this.windowMs = windowMs;
        this.now = now;
    }

    //  One more by |key|, if there is room for it
    allow(key: string): boolean {
        if (this.full(key)) {
            return false;
        }
        this.add(key);
        return true;
    }

    //  Whether |key| has had its share; |max|: where a setting says it
    full(key: string, max = this.max): boolean {
        return this.count(key) >= max;
    }

    //  How many |key| has had lately
    count(key: string): number {
        const since = this.now() - this.windowMs;
        const had = this.times.get(key);
        const recent = had?.filter(t => t > since) ?? [];
        if (!recent.length) {
            this.times.delete(key);
        } else if (recent.length !== had!.length) {
            this.times.set(key, recent);
        }
        return recent.length;
    }

    //  One counted, room or not
    add(key: string): void {
        this.sweep();
        const had = this.times.get(key);
        if (had) {
            had.push(this.now());
        } else {
            this.times.set(key, [this.now()]);
        }
    }

    //  Those not heard from lately let go, or anyone could fill this
    private sweep(): void {
        const now = this.now();
        if (this.times.size < 500 || now - this.swept < Math.min(this.windowMs, 60_000)) {
            return;
        }
        this.swept = now;
        for (const key of [...this.times.keys()]) {
            this.count(key);
        }
    }

    //  how many are remembered
    get size(): number {
        return this.times.size;
    }
}
