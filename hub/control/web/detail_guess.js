//  What a device can likely take, worked out in the page before and while
//  the 3D view's models come (build_asset_levels.md §7). Nothing here is
//  sent anywhere: the view asks these, and draws accordingly.

//  A room whose better models would take longer than this (seconds) to come,
//  while one looks round among the light ones, stays with
//  those; and they're gone past again once it's under the second
export const LongestWait = 40;
const ShortEnough = 25;
//  How large a thing must look, its size over its distance, for its better
//  model to be fetched
export const WorthSeeing = { medium: 0.1, high: 0.04, ultra: 0.005 };
//  A better model saving less than this over the light one is fetched at once
const LightSaves = 200_000;
//  The speed isn't judged on less than this
const EnoughBytes = 1_000_000;
const EnoughMs = 200;

//  The Detail to start at, where the person hasn't chosen one, and whether
//  to stay with the light models. The browser's word is only ever taken as
//  a reason to start lower: Safari and Firefox say little of this, so no
//  word means Medium. |found|: what this device came down to before
export function firstDetail({ maxTexture, saveData, effectiveType, deviceMemory, found } = {}) {
    const small = (maxTexture > 0 && maxTexture < 4096) || (deviceMemory > 0 && deviceMemory <= 2);
    return {
        detail: small || 'low' === found ? 'low' : 'medium',
        light: true === saveData || ['slow-2g', '2g', '3g'].includes(effectiveType),
    };
}

//  Whether Ultra is offered: a computer (a mouse or the like, not a finger)
//  whose graphics take the largest pictures. A phone may say it takes them
//  too, and would run out of memory
export function offersUltra({ maxTexture, coarse } = {}) {
    return maxTexture >= 16384 && !coarse;
}

//  How many dots are drawn for each of the page's, a view |w| by |h| on a
//  screen of |screen| dots each: the screen's own, two at most; at Ultra,
//  twice the screen's each way (four drawn for each shown, so edges and
//  fine patterns are smooth), as far as MostDots
const MostDots = 16_600_000;
export function dotsFor(detail, screen, w, h) {
    const own = screen || 1;
    if ('ultra' !== detail) {
        return Math.min(2, own);
    }
    return Math.max(Math.min(2, own), Math.min(own * 2, Math.sqrt(MostDots / Math.max(1, w * h))));
}

//  How fast files come: their bytes over the time any was on its way, as
//  several come at once. Lately, not since the page opened
export class Meter {
    constructor() {
        this.open = 0;
        this.since = 0;
        this.bytes = 0;
        this.ms = 0;
    }

    begin(now) {
        if (0 === this.open++) {
            this.since = now;
        }
    }

    //  one come (or failed, or from the browser's cache: |bytes| 0)
    end(now, bytes) {
        this.bytes += bytes;
        this.open--;
        this.ms += now - this.since;
        this.since = now;
        if (this.bytes > 20 * EnoughBytes) {
            this.bytes /= 2;
            this.ms /= 2;
        }
    }

    //  bytes a second; null while too little has come to tell
    rate() {
        return this.bytes < EnoughBytes || this.ms < EnoughMs ? null : (this.bytes / this.ms) * 1000;
    }
}

//  Whether to stay with the light models, with |bytes| of better ones still
//  to come at |rate|, having stayed (|was|) or not so far
export function tooSlow(rate, bytes, was) {
    return null === rate ? was : bytes / rate > (was ? ShortEnough : LongestWait);
}

//  Whether |look|'s light version is worth showing before |want|, the one to
//  end with
export function lightFirst(look, want) {
    const low = look && look.low;
    if (!low || !want || want === low) {
        return false;
    }
    return !(want.bytes > 0 && low.bytes > 0) || want.bytes - low.bytes >= LightSaves;
}

//  How large a thing |radius| about its middle looks from |distance|
export function seenSize(radius, distance) {
    return (2 * radius) / Math.max(0.5, distance - radius);
}

//  Which looks to lower for a room that draws |drawn| ({ calls, triangles })
//  where |limit| is its most: of |worn| (by look: |weight|, its triangles
//  times how often it's here), the heaviest first, until they'd save
//  enough; one, where it's only draw calls that are over. None that'd save
//  too little to matter (WorthLowering of the limit)
const WorthLowering = 0.01;
export function overTotal(worn, drawn, limit) {
    let over = drawn.triangles - limit.triangles;
    const out = [];
    for (const [sha256, { weight }] of [...worn].sort((a, b) => b[1].weight - a[1].weight)) {
        if ((out.length && over <= 0) || weight < limit.triangles * WorthLowering) {
            break;
        }
        out.push(sha256);
        //  (a low version keeps about a tenth)
        over -= weight * 0.9;
    }
    return out;
}

//  How much of what nothing shows any more is kept, in bytes on the graphics
//  card, by Detail: the last place or two, for a quick way back, but not all
//  those visited (hub plan H53 step 4)
export const KeepSpare = { low: 48 * 1024 * 1024, medium: 160 * 1024 * 1024, high: 320 * 1024 * 1024, ultra: 1536 * 1024 * 1024 };
//  and nothing is let go sooner than this, as it may be about to be shown
export const SpareForMs = 10_000;

//  What a model holds on the graphics card, about: its pictures (packed
//  ones as they are, others four bytes a pixel, with their smaller sizes)
//  and its shapes
export function heldBytes(model) {
    const seen = new Set();
    let bytes = 0;
    const picture = t => {
        if (!t || !t.isTexture || seen.has(t.source || t)) {
            return;
        }
        seen.add(t.source || t);
        const image = t.image || {};
        bytes += t.isCompressedTexture ? (t.mipmaps || []).reduce((n, m) => n + (m.data ? m.data.byteLength : 0), 0) : ((image.width || 0) * (image.height || 0) * 16) / 3;
    };
    model.traverse(o => {
        const g = o.geometry;
        if (g && !seen.has(g)) {
            seen.add(g);
            for (const a of [...Object.values(g.attributes || {}), ...Object.values(g.morphAttributes || {}).flat(), g.index]) {
                const data = a && (a.isInterleavedBufferAttribute ? a.data : a);
                if (data && data.array && !seen.has(data)) {
                    seen.add(data);
                    bytes += data.array.byteLength;
                }
            }
        }
        for (const m of o.material ? [o.material].flat() : []) {
            Object.values(m).forEach(picture);
            Object.values(m.uniforms || {}).forEach(u => picture(u && u.value));
        }
    });
    return bytes;
}

//  Which of |idle| (by address: |since| when nothing has shown it, and its
//  |bytes|) to let go of at |now|, to keep no more than |keep|: those unused
//  longest first
export function toLetGo(idle, keep, now) {
    let held = [...idle.values()].reduce((n, i) => n + i.bytes, 0);
    const out = [];
    for (const [url, i] of [...idle].sort((a, b) => a[1].since - b[1].since)) {
        if (held <= keep || now - i.since < SpareForMs) {
            break;
        }
        out.push(url);
        held -= i.bytes;
    }
    return out;
}
