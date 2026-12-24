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
export const WorthSeeing = { medium: 0.1, high: 0.04 };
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
