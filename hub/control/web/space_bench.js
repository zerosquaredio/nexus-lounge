//  How fast this device draws the 3D view: the detail stepped down when it can't
//  keep up, and the bench that measures each.

import { Group } from '../vendor/three/build/three.module.js';
import { clone as cloneModel } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { overTotal } from './detail_guess.js';
import { DetailNames } from './space_common.js';

//  What a room may draw at each Detail before its heaviest looks are drawn
//  as their low versions (build_asset_levels.md §7): about three quarters
//  of what a recent phone held at 60 fps on the bench (1,700 to 1,800 draw
//  calls, 1.3 million triangles). Provisional, until more devices are tried
const RoomLimits = {
    low: { calls: 600, triangles: 300_000 },
    medium: { calls: 1000, triangles: 700_000 },
    high: { calls: 1400, triangles: 1_000_000 },
};

export class Benching {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
    }

    //  Each frame's gap, for stepping down when frames slow: where the
    //  person hasn't chosen a Detail, every three seconds, once settled
    //  after a redraw; and every two, the room's total against its
    //  Detail's (RoomLimits)
    adapt(now, gap) {
        if (this.v.bench || 'debug' === this.v.detail || now < this.v.settleUntil) {
            this.v.gaps.length = 0;
            this.v.adaptAt = now;
            return;
        }
        this.v.gaps.push(gap);
        this.v.cameNow ||= this.v.firsts > 0 || this.v.bettering > 0 || now < this.v.cameAt + 1500;
        if (now - this.v.adaptAt < 3000) {
            return;
        }
        this.v.adaptAt = now;
        const gaps = this.v.gaps.sort((a, b) => a - b);
        this.v.gaps = [];
        if (gaps.length < 20) {
            return;
        }
        //  the screen's own pace, as the quick frames show it (a phone
        //  saving power may hold every page to 30)
        const quick = gaps[Math.floor(gaps.length * 0.1)];
        this.v.pace = Math.min(this.v.pace || Infinity, quick);
        const slow = gaps.slice(Math.floor(gaps.length * 0.95));
        const slowest = slow.reduce((s, g) => s + g, 0) / slow.length;
        //  while models come, reading each and putting it on holds up a few
        //  frames on any device: judged by the middling frame then, as one
        //  that can't keep up is slow in all of them
        const middling = gaps[Math.floor(gaps.length / 2)];
        //  (a headset's frames come at its own pace, 72 a second and more: slow
        //  below 50)
        const isSlow = this.v.vr.on ? middling > 20 : this.v.cameNow ? middling > Math.max(30, this.v.pace * 1.25) : slowest > Math.max(20, this.v.pace * 1.25);
        this.v.cameNow = false;
        this.v.slowWindows = isSlow ? this.v.slowWindows + 1 : 0;
        if (this.v.slowWindows >= 2 && !this.v.detailChosen && 'low' !== this.v.detail) {
            this.v.slowWindows = 0;
            //  (in a headset, twice as much is drawn: not this device's measure)
            if ('medium' === this.v.detail && this.v.map.foundSlow && !this.v.vr.on) {
                this.v.map.foundSlow();
            }
            this.v.detail = 'high' === this.v.detail ? 'medium' : 'low';
            this.v.detailButton.textContent = 'Detail: ' + DetailNames[this.v.detail];
            this.v.say(`Frames were slow here, so the view now draws less (Detail: ${DetailNames[this.v.detail]}). Detail changes it.`);
            this.v.applyDetail();
            return;
        }
        this.roomCheck();
    }

    //  The room against its Detail's total: over it, the heaviest looks
    //  with a low version are drawn as that instead, as many as it takes
    //  (overTotal), until the room is within it or none is left (the room
    //  as a whole, build_asset_levels.md §7). Kept until the room changes;
    //  not where the person chose the Detail
    roomCheck() {
        const limit = RoomLimits[this.v.detail];
        const drawn = this.v.roomDrawn;
        if (!limit || !drawn || this.v.detailChosen) {
            return;
        }
        //  (those lowered before, on things that came or got better since;
        //  and their low versions on before more is judged)
        this.v.wearing.lighten();
        if (this.v.lowering.size || (drawn.calls <= limit.calls && drawn.triangles <= limit.triangles)) {
            return;
        }
        const worn = new Map();
        this.v.scene.traverse(o => {
            const look = o.userData.wornLook;
            //  (not the place's own ground and sky, seen all round)
            if (look && look.low && !this.v.lowered.has(look.sha256) && !this.v.wearing.isShell(o)) {
                const had = worn.get(look.sha256) || { look, weight: 0 };
                had.weight += o.userData.wornTriangles || 0;
                worn.set(look.sha256, had);
            }
        });
        for (const sha256 of overTotal(worn, drawn, limit)) {
            this.v.lowered.add(sha256);
        }
        this.v.wearing.lighten();
    }

    //  ── The bench (build_asset_levels.md §7) ──────────────────────────

    //  How this device draws this room at each Detail, as the room is and
    //  with a crowd of a dozen figures (copies of someone drawn here):
    //  frame rate, the slowest frames, each frame's own work, draw calls,
    //  triangles, textures; then, as a screen's refresh caps the frame
    //  rate, the largest crowd each Detail holds, to show the headroom.
    //  |long|: instead, High with the crowd for three minutes, for a device
    //  slowing as it warms. Shown here to copy; nothing is sent anywhere
    async runBench(long = false) {
        //  the long run's button stops it, at the end of the half minute
        if (this.v.bench) {
            this.v.benchStop = true;
            return;
        }
        const was = this.v.detail;
        this.v.benchStop = false;
        for (const b of [this.v.benchButton, this.v.longBenchButton, this.v.detailButton]) {
            b.disabled = true;
        }
        if (long) {
            this.v.longBenchButton.disabled = false;
            this.v.longBenchButton.textContent = 'Stop';
        }
        this.v.bench = { sampling: false };
        const rows = [];
        const limits = [];
        const windows = [];
        try {
            if (long) {
                await this.benchDetail('high');
                const extra = this.benchCrowd(12);
                for (let i = 0; i < 6 && !this.v.benchStop; i++) {
                    this.v.fps.textContent = `bench: High, crowded, ${i * 30} of 180 seconds…`;
                    windows.push({ from: i * 30, ...(await this.benchMeasure(30_000)) });
                }
                if (extra) {
                    this.v.scene.remove(extra);
                }
            } else {
                for (const crowd of [false, true]) {
                    for (const detail of this.v.details().filter(d => 'debug' !== d)) {
                        await this.benchDetail(detail, crowd ? 'crowded' : '');
                        const extra = crowd ? this.benchCrowd(12) : null;
                        if (crowd && !extra) {
                            rows.push({ detail, crowd, none: true });
                            continue;
                        }
                        await this.benchWait(500);
                        rows.push({ detail, crowd, ...(await this.benchMeasure(5000)), ...this.textureFigures() });
                        if (extra) {
                            this.v.scene.remove(extra);
                        }
                    }
                }
                //  the headroom: the crowd doubled until the slowest frames
                //  pass 20 ms (about 50 fps)
                for (const detail of this.v.details().filter(d => 'debug' !== d)) {
                    await this.benchDetail(detail, 'finding the limit');
                    let held = null;
                    let slipped = null;
                    for (const n of [12, 24, 48, 96, 192]) {
                        const extra = this.benchCrowd(n);
                        if (!extra) {
                            break;
                        }
                        this.v.fps.textContent = `bench: ${DetailNames[detail]}, a crowd of ${n}…`;
                        await this.benchWait(1000);
                        const m = await this.benchMeasure(3000);
                        this.v.scene.remove(extra);
                        if (m.slowest > 20) {
                            slipped = { n, ...m };
                            break;
                        }
                        held = { n, ...m };
                    }
                    limits.push({ detail, held, slipped });
                }
            }
        } finally {
            this.v.bench = null;
            this.v.detail = was;
            this.v.applyDetail();
            for (const b of [this.v.benchButton, this.v.longBenchButton, this.v.detailButton]) {
                b.disabled = false;
            }
            this.v.longBenchButton.textContent = 'Long bench';
        }
        this.showBench(long ? { windows } : { rows, limits });
    }

    benchWait(ms) {
        return new Promise(done => setTimeout(done, ms));
    }

    //  The view at |detail|, everything drawn again and its looks read
    async benchDetail(detail, how = '') {
        this.v.detail = detail;
        this.v.applyDetail();
        this.v.fps.textContent = `bench: ${DetailNames[detail]}${how ? ', ' + how : ''}…`;
        await this.benchWait(1500);
    }

    //  The frames over |ms|: their rate, the mean of the slowest 5%, each
    //  frame's own work (the scene moved and drawn, on the processor; the
    //  graphics chip's time isn't seen), its draw calls and triangles
    async benchMeasure(ms) {
        this.v.bench = { sampling: true, gaps: [], work: 0, calls: 0, triangles: 0, n: 0 };
        await this.benchWait(ms);
        const b = this.v.bench;
        this.v.bench = { sampling: false };
        const gaps = b.gaps.slice(1).sort((x, y) => x - y);
        const mean = gaps.reduce((s, g) => s + g, 0) / (gaps.length || 1);
        const slow = gaps.slice(Math.floor(gaps.length * 0.95));
        const n = b.n || 1;
        return {
            fps: Math.round(1000 / mean),
            slowest: Math.round(slow.reduce((s, g) => s + g, 0) / (slow.length || 1)),
            work: Math.round((b.work / n) * 10) / 10,
            calls: Math.round(b.calls / n),
            triangles: Math.round(b.triangles / n),
        };
    }

    //  |n| copies of those drawn here, on a grid round the room's middle,
    //  unanimated; null if nobody is drawn (in first person, oneself isn't)
    benchCrowd(n) {
        const people = [...this.v.movers.values()].filter(m => m.key.startsWith('["person"'));
        if (!people.length) {
            return null;
        }
        const crowd = new Group();
        const across = Math.ceil(Math.sqrt(n));
        for (let i = 0; i < n; i++) {
            const from = people[i % people.length].group;
            //  copied without what the view keeps on each part (a mixer,
            //  a path), which three.js would copy as JSON and can't
            const kept = [];
            from.traverse(o => {
                kept.push([o, o.userData]);
                o.userData = {};
            });
            let copy;
            try {
                copy = cloneModel(from);
            } finally {
                for (const [o, data] of kept) {
                    o.userData = data;
                }
            }
            const gap = across > 6 ? 0.7 : 1.2;
            copy.position.set(((i % across) - (across - 1) / 2) * gap, from.position.y, (Math.floor(i / across) - (across - 1) / 2) * gap);
            crowd.add(copy);
        }
        this.v.scene.add(crowd);
        return crowd;
    }

    //  The textures drawn now: how many, and their memory on the card,
    //  uncompressed (four bytes a pixel, a third more for mipmaps), with
    //  the sun's shadow map
    textureFigures() {
        const seen = new Map();
        const add = t => {
            if (!t || !t.isTexture || seen.has(t.uuid)) {
                return;
            }
            const img = t.image || {};
            const w = img.width || img.videoWidth || 0;
            const h = img.height || img.videoHeight || 0;
            seen.set(t.uuid, w * h * 4 * (t.generateMipmaps ? 4 / 3 : 1));
        };
        this.v.scene.traverseVisible(o => {
            for (const m of [].concat(o.material || [])) {
                for (const v of Object.values(m)) {
                    add(v);
                }
            }
        });
        let bytes = [...seen.values()].reduce((s, b) => s + b, 0);
        if (this.v.sun && this.v.sun.visible && this.v.renderer.shadowMap.enabled) {
            bytes += this.v.sun.shadow.mapSize.x * this.v.sun.shadow.mapSize.y * 4;
        }
        return { textures: seen.size, textureMB: Math.round(bytes / 1024 / 104.8576) / 10 };
    }

    //  What this device says of itself, for reading the figures: none of it
    //  leaves this page
    deviceFacts() {
        const gl = this.v.renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const nav = navigator;
        return [
            `graphics: ${(info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || 'not said'}`,
            `largest texture: ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}; WebGL ${this.v.renderer.capabilities.isWebGL2 ? 2 : 1}`,
            `view: ${this.v.canvas.width} by ${this.v.canvas.height} pixels (pixel ratio ${Math.round((window.devicePixelRatio || 1) * 100) / 100})`,
            `touch screen: ${window.matchMedia?.('(pointer: coarse)').matches ? 'yes' : 'no'}; cores: ${nav.hardwareConcurrency || '?'}${nav.deviceMemory ? `; memory: about ${nav.deviceMemory} GB` : ''}`,
        ];
    }

    //  The figures, over the view, with a button to copy them
    showBench({ rows, limits, windows }) {
        const pad = (s, n) => String(s).padStart(n);
        const lines = [
            `Bench, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, in ${String((this.v.map.zone() || {}).id || 'this room').replace(/^zone:/, '')}`,
            ...this.deviceFacts(),
            '',
        ];
        if (windows) {
            lines.push('High, a crowd of 12, three minutes', 'From (s)   fps  slowest 5% (ms)  work (ms)');
            for (const w of windows) {
                lines.push(`${pad(w.from, 8)} ${pad(w.fps, 5)}  ${pad(w.slowest, 15)}  ${pad(w.work, 9)}`);
            }
            if (windows.length < 6) {
                lines.push('(stopped early)');
            }
        } else {
            lines.push('Detail  crowd   fps  slowest 5% (ms)  work (ms)  draw calls  triangles  textures  texture MB');
            for (const r of rows) {
                lines.push(
                    r.none
                        ? `${DetailNames[r.detail].padEnd(7)} yes     nobody drawn here to copy (leave first person)`
                        : `${DetailNames[r.detail].padEnd(7)} ${(r.crowd ? 'yes' : 'no').padEnd(5)} ${pad(r.fps, 5)}  ${pad(r.slowest, 15)}  ${pad(r.work, 9)}  ${pad(r.calls, 10)}  ${pad(r.triangles, 9)}  ${pad(r.textures, 8)}  ${pad(r.textureMB, 10)}`
                );
            }
            lines.push('', 'The largest crowd held (slowest frames 20 ms or less), doubling from 12 to 192');
            lines.push('Detail  held   draw calls  triangles  slipped at');
            for (const l of limits) {
                const h = l.held;
                lines.push(
                    `${DetailNames[l.detail].padEnd(7)} ${pad(h ? (l.slipped ? h.n : h.n + '+') : 'none', 5)}  ${pad(h ? h.calls : '-', 10)}  ${pad(h ? h.triangles : '-', 9)}  ${l.slipped ? `${l.slipped.n} (${l.slipped.slowest} ms)` : '-'}`
                );
            }
        }
        lines.push(
            '',
            "The frame rate stops at the screen's own (often 60), so the slowest frames say more: under 17 ms holds 60 fps, under 33 ms 30. Work is each frame's own on the processor, apart from waiting for the screen."
        );
        const text = lines.join('\n');
        if (!this.v.benchPanel) {
            this.v.benchPanel = document.createElement('div');
            this.v.benchPanel.className = 'bench';
            this.v.view.append(this.v.benchPanel);
        }
        const panel = this.v.benchPanel;
        panel.textContent = '';
        const pre = document.createElement('pre');
        pre.textContent = text;
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Copy';
        copy.addEventListener('click', () => {
            navigator.clipboard?.writeText(text).then(
                () => (copy.textContent = 'Copied'),
                () => (copy.textContent = 'Select the text to copy it')
            );
        });
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Close';
        close.addEventListener('click', () => {
            panel.hidden = true;
            this.v.canvas.focus();
        });
        panel.append(pre, copy, close);
        panel.hidden = false;
    }
}
