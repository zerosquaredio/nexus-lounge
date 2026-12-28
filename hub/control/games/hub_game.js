//  Given to every game an arcade's terminal runs (src/arcade.ts), as
//  hub_game.js, which its page asks for before any script of its own. The
//  game runs in a sandboxed frame no page can look into, so this, inside it,
//  hands its picture out to the hub's page (web/arcade_play.js), which casts
//  it to the wall:
//
//    to the page    frame { bitmap }        the picture, at the size and rate asked
//                   rate  { fps, quiet }    how the game itself runs, each second,
//                                           and for how many the player did nothing
//                   save  { kept, text }    what it put in localStorage, and what
//                                           it has said, where it's a game of
//                                           words: lines, [kind, words]
//    from the page  size  { width, height, fps }   and on: false for no pictures
//                   taken                   the last frame is drawn: send another
//                   pause { on }            the player stepped away, or is back
//                   again                   begin again: a page that knows how
//                                           hears 'gameagain' and stops it, any
//                                           other is loaded anew
//
//  The picture is the game's canvases with its words and pictures drawn over
//  them (scores and menus are often the page's own text, which a canvas
//  hasn't got). It costs the game no more than a copy on the graphics card.
//  Frames are left out, never queued, when anything after is slower.
//
//  A sandboxed frame has no localStorage: it's given one here, kept by the
//  page for the player, in their own browser, or on the game's server where
//  it's the room's own. A game of words tells what it says by
//  gameText.say(lines), for screens to show as text; gameText.was is what had
//  been said when it was left.

(() => {
    'use strict';
    const nativeFrame = window.requestAnimationFrame.bind(window);
    const clock = performance.now.bind(performance);

    //  ── Stepped away from ─────────────────────────────────────────────
    //  Its frames wait, its sound stops, and its clock with them, so it goes
    //  on as though no time had passed
    let paused = false;
    let since = 0;
    let missed = 0;
    let waitingFrames = [];
    const sounds = new Set();
    let hushed = [];
    performance.now = () => (paused ? since : clock()) - missed;
    for (const name of ['AudioContext', 'webkitAudioContext']) {
        const Native = window[name];
        if (Native) {
            window[name] = class extends Native {
                constructor(...args) {
                    super(...args);
                    sounds.add(this);
                }
            };
        }
    }
    function pause(to) {
        if (to === paused) {
            return;
        }
        if (to) {
            since = clock();
            paused = true;
            hushed = [...[...sounds].filter(s => 'running' === s.state), ...[...document.querySelectorAll('audio, video')].filter(m => !m.paused)];
            hushed.forEach(s => (s.suspend ? s.suspend() : s.pause()));
            return;
        }
        missed += clock() - since;
        paused = false;
        hushed.forEach(s => (s.resume ? s.resume() : s.play())?.catch(() => {}));
        waitingFrames.splice(0).forEach(fn => window.requestAnimationFrame(fn));
    }

    //  ── When the player last did something ────────────────────────────
    let did = clock();
    for (const kind of ['keydown', 'keyup', 'pointerdown', 'pointermove', 'touchstart', 'wheel']) {
        window.addEventListener(kind, () => (did = clock()), { capture: true, passive: true });
    }
    const padMoved = () => [...(navigator.getGamepads?.() ?? [])].some(p => p && (p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.4)));

    //  ── Its storage: what was kept comes in the frame's name ──────────
    const MostKept = 64 * 1024;
    //  (and whether it's shown on a wall, for a page of words to be larger)
    let kept = new Map();
    let said = null;
    try {
        const told = JSON.parse(window.name || '{}');
        document.documentElement.toggleAttribute('data-wall', !!told.wall);
        //  (who plays, only where a game is the room's own, played by turns)
        if ('string' === typeof told.you) {
            document.documentElement.dataset.you = told.you;
        }
        kept = new Map(Object.entries(told.kept || {}));
        said = Array.isArray(told.text) ? told.text : null;
    } catch {
        //  nothing kept
    }
    let port = null;
    let saving = 0;
    const save = () => {
        clearTimeout(saving);
        saving = setTimeout(() => {
            const all = Object.fromEntries(kept);
            if (port && JSON.stringify(all).length <= MostKept) {
                port.postMessage({ type: 'save', kept: all, ...(said ? { text: said } : {}) });
            }
        }, 300);
    };
    window.gameText = {
        was: said || [],
        say: lines => {
            said = lines;
            save();
        },
    };
    const storage = {
        getItem: k => (kept.has(String(k)) ? kept.get(String(k)) : null),
        setItem: (k, v) => {
            kept.set(String(k), String(v));
            save();
        },
        removeItem: k => {
            kept.delete(String(k));
            save();
        },
        clear: () => {
            kept.clear();
            save();
        },
        key: n => [...kept.keys()][n] ?? null,
        get length() {
            return kept.size;
        },
    };
    for (const name of ['localStorage', 'sessionStorage']) {
        try {
            Object.defineProperty(window, name, { value: storage, configurable: true });
        } catch {
            //  the browser's own stays
        }
    }

    //  ── Its files, asked for so a canvas may show them: the frame's
    //  origin is no one's, so even its own pictures are another's ───────
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...src,
        set(url) {
            if (!this.crossOrigin && !/^(data|blob):/.test(String(url))) {
                this.crossOrigin = 'anonymous';
            }
            src.set.call(this, url);
        },
    });

    //  ── Whether WebGL drew in this frame: its picture is there to copy
    //  only till the frame is shown ─────────────────────────────────────
    let drew = false;
    let is3d = false;
    for (const type of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
        const p = window[type] && window[type].prototype;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
            const native = p && Object.prototype.hasOwnProperty.call(p, name) && p[name];
            if (native) {
                p[name] = function (...args) {
                    drew = is3d = true;
                    return native.apply(this, args);
                };
            }
        }
    }

    //  ── The picture ───────────────────────────────────────────────────
    let size = { width: 1280, height: 720, fps: 30 };
    let on = true;
    let waiting = false;
    let last = 0;
    let out = null;
    //  each canvas as it was last drawn, at the size sent
    const copies = new Map();
    //  the words and pictures over it, found again a few times a second
    let over = [];
    let looked = 0;
    const LookEvery = 180;
    const images = new Map();
    const image = url => {
        let i = images.get(url);
        if (!i) {
            i = new Image();
            i.src = url;
            images.set(url, i);
        }
        return i.complete && i.naturalWidth ? i : null;
    };
    const seen = colour => !!colour && 'transparent' !== colour && !/^rgba\(.*, 0\)$/.test(colour);

    //  What's shown over the game, in the order it's drawn, each a function
    //  drawing it in the page's own pixels
    function look() {
        const list = [];
        const range = document.createRange();
        const walk = (el, alpha) => {
            const cs = getComputedStyle(el);
            alpha *= Number(cs.opacity);
            if ('none' === cs.display || alpha < 0.03) {
                return;
            }
            const shown = 'visible' === cs.visibility;
            const r = shown ? el.getBoundingClientRect() : null;
            if (r && r.width > 0 && r.height > 0) {
                if ('CANVAS' === el.tagName) {
                    list.push(c => {
                        const pic = copies.get(el);
                        if (pic) {
                            c.globalAlpha = alpha;
                            c.drawImage(pic, r.left, r.top, r.width, r.height);
                        }
                    });
                    return;
                }
                if (seen(cs.backgroundColor)) {
                    list.push(c => {
                        c.globalAlpha = alpha;
                        c.fillStyle = cs.backgroundColor;
                        c.fillRect(r.left, r.top, r.width, r.height);
                    });
                }
                const url = 'IMG' === el.tagName ? el.currentSrc || el.src : (/^url\("(.+?)"\)/.exec(cs.backgroundImage) || [])[1];
                if (url) {
                    const fit = 'IMG' === el.tagName ? 'fill' : cs.backgroundSize;
                    list.push(c => {
                        const i = image(url);
                        if (!i) {
                            return;
                        }
                        //  (its own size unless told to fill, in the middle)
                        const k = 'cover' === fit ? Math.max(r.width / i.naturalWidth, r.height / i.naturalHeight) : 'contain' === fit ? Math.min(r.width / i.naturalWidth, r.height / i.naturalHeight) : 1;
                        const [w, h] = 'fill' === fit ? [r.width, r.height] : [i.naturalWidth * k, i.naturalHeight * k];
                        c.save();
                        c.beginPath();
                        c.rect(r.left, r.top, r.width, r.height);
                        c.clip();
                        c.globalAlpha = alpha;
                        c.drawImage(i, r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
                        c.restore();
                    });
                }
                const edge = parseFloat(cs.borderTopWidth);
                if (edge && 'none' !== cs.borderTopStyle && seen(cs.borderTopColor)) {
                    list.push(c => {
                        c.globalAlpha = alpha;
                        c.strokeStyle = cs.borderTopColor;
                        c.lineWidth = edge;
                        c.strokeRect(r.left + edge / 2, r.top + edge / 2, r.width - edge, r.height - edge);
                    });
                }
            }
            //  what's scrolled out of it isn't seen
            const cut = r && 'visible' !== cs.overflowY && el !== document.body;
            if (cut) {
                list.push(c => {
                    c.save();
                    c.beginPath();
                    c.rect(r.left, r.top, r.width, r.height);
                    c.clip();
                });
            }
            for (const n of el.childNodes) {
                if (1 === n.nodeType) {
                    walk(n, alpha);
                } else if (3 === n.nodeType && shown && n.data.trim()) {
                    //  a word at a time, each where the page put it
                    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                    const glow = /(rgba?\([^)]+\)) 0px 0px (\d+)/.exec(cs.textShadow);
                    for (const m of n.data.matchAll(/\S+/g)) {
                        range.setStart(n, m.index);
                        range.setEnd(n, m.index + m[0].length);
                        const w = range.getBoundingClientRect();
                        if (!w.width || w.bottom < 0 || w.top > innerHeight) {
                            continue;
                        }
                        const word = 'uppercase' === cs.textTransform ? m[0].toUpperCase() : m[0];
                        const colour = cs.color;
                        const space = cs.letterSpacing;
                        list.push(c => {
                            c.globalAlpha = alpha;
                            c.font = font;
                            c.letterSpacing = 'normal' === space ? '0px' : space;
                            c.textBaseline = 'middle';
                            c.fillStyle = colour;
                            c.shadowColor = glow ? glow[1] : 'transparent';
                            c.shadowBlur = glow ? Number(glow[2]) : 0;
                            c.fillText(word, w.left, w.top + w.height / 2);
                            c.shadowColor = 'transparent';
                        });
                    }
                }
            }
            if (cut) {
                list.push(c => c.restore());
            }
        };
        if (document.body) {
            walk(document.body, 1);
        }
        over = list;
    }

    //  Each canvas copied while it holds what was just drawn
    function copy() {
        for (const el of document.querySelectorAll('canvas')) {
            if (!el.width || !el.height) {
                continue;
            }
            let pic = copies.get(el);
            const w = Math.min(size.width, el.width);
            const h = Math.max(1, Math.round((w * el.height) / el.width));
            if (!pic || pic.width !== w || pic.height !== h) {
                pic = new OffscreenCanvas(w, h);
                copies.set(el, pic);
            }
            const c = pic.getContext('2d');
            c.clearRect(0, 0, w, h);
            c.drawImage(el, 0, 0, w, h);
        }
        for (const el of [...copies.keys()]) {
            if (!el.isConnected) {
                copies.delete(el);
            }
        }
    }

    function send(now) {
        last = now;
        if (now - looked > LookEvery) {
            looked = now;
            look();
        }
        if (!out || out.width !== size.width || out.height !== size.height) {
            out = new OffscreenCanvas(size.width, size.height);
        }
        const c = out.getContext('2d', { alpha: false });
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, out.width, out.height);
        //  the whole of the player's window, in the middle of the picture
        const k = Math.min(out.width / innerWidth, out.height / innerHeight);
        c.setTransform(k, 0, 0, k, (out.width - innerWidth * k) / 2, (out.height - innerHeight * k) / 2);
        for (const draw of over) {
            draw(c);
        }
        const bitmap = out.transferToImageBitmap();
        waiting = true;
        port.postMessage({ type: 'frame', bitmap }, [bitmap]);
    }

    //  (a little under the time between frames, so 60 gives a true 30)
    const due = now => port && on && !waiting && now - last >= 1000 / size.fps - 4;
    let frames = 0;
    let stamp = -1;
    window.requestAnimationFrame = fn =>
        nativeFrame(now => {
            if (stamp !== now) {
                stamp = now;
                frames++;
            }
            if (paused) {
                waitingFrames.push(fn);
                return;
            }
            fn(now - missed);
            if ((drew || !is3d) && due(now)) {
                copy();
                send(now);
            }
            drew = false;
        });
    //  nothing moving (a menu): sent now and then all the same
    setInterval(() => {
        const now = clock();
        if (now - last > 450 && due(now) && innerWidth) {
            send(now);
        }
    }, 250);
    setInterval(() => {
        if (port) {
            if (padMoved()) {
                did = clock();
            }
            port.postMessage({ type: 'rate', fps: frames, quiet: Math.round((clock() - did) / 1000) });
        }
        frames = 0;
    }, 1000);

    window.addEventListener('message', e => {
        if (port || e.source !== window.parent || !e.data || 'cyberspace-game' !== e.data.type || !e.ports[0]) {
            return;
        }
        //  the hub's, never the game's to hear
        e.stopImmediatePropagation();
        port = e.ports[0];
        port.onmessage = m => {
            const d = m.data || {};
            if ('taken' === d.type) {
                waiting = false;
            } else if ('size' === d.type) {
                size = { width: d.width, height: d.height, fps: d.fps };
                on = false !== d.on;
                waiting = false;
            } else if ('pause' === d.type) {
                pause(!!d.on);
            } else if ('again' === d.type) {
                pause(false);
                if (window.dispatchEvent(new Event('gameagain', { cancelable: true }))) {
                    location.reload();
                }
            }
        };
        save();
    });
})();
