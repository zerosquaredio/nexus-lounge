//  How much each node sends a room through the hub (resource_node.md §1.2):
//  the bytes the hub serves listeners there for a node's own tracks, over
//  the last hour and since the hub started. Kept while the hub runs; never
//  what was sent, only how much.

export const HourMs = 60 * 60_000;

export class NodeStats {
    private sent = new Map<string, { total: number; recent: { at: number; bytes: number }[] }>();
    private now: () => number;

    constructor(now: () => number = Date.now) {
        this.now = now;
    }

    //  |bytes| sent for |node| to someone in |zone|
    record(node: string, zone: string, bytes: number): void {
        const key = `${node} ${zone}`;
        const s = this.sent.get(key) ?? { total: 0, recent: [] };
        const at = this.now();
        s.total += bytes;
        s.recent = s.recent.filter(x => at - x.at < HourMs);
        s.recent.push({ at, bytes });
        this.sent.set(key, s);
    }

    //  What |node| sent to |zone|: in the last hour, and since the hub started
    of(node: string, zone: string): { hour: number; total: number } {
        const s = this.sent.get(`${node} ${zone}`);
        const at = this.now();
        return { hour: (s?.recent ?? []).filter(x => at - x.at < HourMs).reduce((a, x) => a + x.bytes, 0), total: s?.total ?? 0 };
    }
}

//  Bytes in words: 340 KB, 12.3 MB
export function bytesWords(n: number): string {
    return n < 1024 * 1024 ? `${Math.max(0, Math.round(n / 1024))} KB` : `${Math.round((n / 1024 / 1024) * 10) / 10} MB`;
}
