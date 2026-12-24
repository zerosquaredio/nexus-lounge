//  A view someone made, run in a sandboxed frame (build_view_host.md, H42
//  step 2): the page hosts it, giving it the view API's calls as messages
//  over one channel (the `view` protocol, 1.0). The frame's origin is no
//  one's (sandboxed without allow-same-origin), so it can't read the
//  page, the hub's cookies or the viewer's session, and its own policy
//  lets it fetch nothing but its package's files; everything else it
//  gets from here.
//
//  To the view:
//    welcome    { protocol, you, acts, settings, saved }   once, after its hello
//    state      { state, zone, here, standing }              the live model as
//               this viewer has it, each time the map draws (at most 10 a second)
//    positions  { at: { <presence id>: { x, y, z, moving, facing } } }
//               where each person in the place shown is now (the map's
//               posAt), 15 times a second while anyone moves
//    speaking   { ids }                                      who is talking
//    refused    { ref, why }                                 an act it may not send
//    asset      { ref, ok, bytes | why }                     a file it asked for
//
//  From the view:
//    hello      { view: ["1.0"] }                            the versions it speaks
//    act        { ref, kind, body }   a space message as the viewer: only
//               the kinds its manifest's acts cover (view_api.js, actOf);
//               the hub checks it as always
//    open       { what: board | object | deck | iface | portal, id }
//    select     { id }               what the viewer picked, for the page's panels
//    coping     { fps, struggling }  how it's doing
//    save       { settings }         its own settings, kept for this viewer (64 KB)
//    asset      { ref, url }         one of the hub's files the state names
//               (/assets/<hash>: looks, boards' files, the library;
//               /node/files/<hash>: a node's),
//               fetched by the page as the viewer and handed over

import { actOf, viewApi } from './view_api.js';

export const ViewProtocol = '1.0';
//  the most a view's saved settings may be, as JSON (decision 7)
export const MostSaved = 64 * 1024;
//  the hub's files a view may ask for: by hash, from the hub itself
const AssetRe = /^\/(?:assets|node\/files)\/[0-9a-f]{64}$/;
const Opens = { board: 'openBoard', object: 'openObject', deck: 'openDeck', iface: 'openIface', portal: 'enterPortal' };

//  The view |listing| (as /views.json gives it) run in |box|, hosted by
//  |page| (the map page's window.hubMap); stop() takes it away
export function startFrame(box, page, listing, options = {}) {
    const api = viewApi(page);
    const acts = new Set(listing.acts || []);
    const frame = document.createElement('iframe');
    frame.className = 'view-frame';
    frame.title = listing.name;
    frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
    frame.setAttribute('allow', 'fullscreen; xr-spatial-tracking; gamepad');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.src = listing.url;
    box.replaceChildren(frame);

    const key = 'hub-view-saved:' + listing.hash;
    let channel = null;
    let port = null;
    let ready = false;
    let stopped = false;
    let stateTimer = null;
    let lastState = 0;
    let moving = false;
    const told = options.told || (() => {});

    const post = (message, transfer) => {
        if (port && !stopped) {
            port.postMessage(message, transfer || []);
        }
    };
    const saved = () => {
        try {
            return JSON.parse(localStorage.getItem(key) || '{}');
        } catch (e) {
            return {};
        }
    };
    const settings = () => ({
        detail: api.detail ? api.detail() : null,
        labels: api.labels ? api.labels() : 'all',
        labelSize: api.labelSize ? api.labelSize() : 1,
        wires: api.wires ? api.wires() : false,
        backdrop: api.backdrop ? api.backdrop() : null,
        coarse: !!api.coarse,
        reducedMotion: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
    });

    //  the state, as this viewer's stream has it; and where each person in
    //  the place shown is now
    function sendState() {
        stateTimer = null;
        lastState = performance.now();
        const zone = api.zone();
        const standing = api.standing();
        post({ type: 'state', state: api.state(), zone: zone ? zone.id : null, here: api.here(), standing: standing ? standing.id : null });
        sendPositions();
    }
    function stateSoon() {
        if (!ready || stateTimer) {
            return;
        }
        stateTimer = setTimeout(sendState, Math.max(0, 100 - (performance.now() - lastState)));
    }
    function sendPositions() {
        const zone = api.zone();
        const state = api.state();
        if (!zone || !state) {
            return;
        }
        const at = {};
        moving = false;
        for (const p of state.presence.values()) {
            if (p.place !== zone.id || !p.at) {
                continue;
            }
            const pos = api.posAt(p, zone);
            if (pos) {
                at[p.id] = { x: pos.x, y: pos.y || 0, z: pos.z, moving: !!pos.moving, facing: p.facing || 0 };
                moving = moving || !!pos.moving;
            }
        }
        post({ type: 'positions', at });
    }
    const positionsTimer = setInterval(() => {
        if (ready && moving) {
            sendPositions();
        }
    }, 1000 / 15);
    const speakingTimer = setInterval(() => {
        if (ready && api.speaking) {
            //  the page keeps who's talking by their id, true while they are
            const s = api.speaking() || {};
            post({ type: 'speaking', ids: Object.keys(s).filter(id => s[id]) });
        }
    }, 500);

    async function asset(ref, url) {
        if ('string' !== typeof url || !AssetRe.test(url)) {
            post({ type: 'asset', ref, ok: false, why: "not one of the hub's files" });
            return;
        }
        try {
            const r = await fetch(url, { credentials: 'same-origin', redirect: 'error' });
            if (!r.ok) {
                throw new Error('answered ' + r.status);
            }
            const bytes = await r.arrayBuffer();
            post({ type: 'asset', ref, ok: true, bytes }, [bytes]);
        } catch (e) {
            post({ type: 'asset', ref, ok: false, why: e.message });
        }
    }

    function heard(e) {
        const m = e.data || {};
        switch (m.type) {
            case 'hello':
                if (!Array.isArray(m.view) || !m.view.includes(ViewProtocol)) {
                    told('This view speaks a version of the view protocol this hub doesn\'t (' + ViewProtocol + ').');
                    return;
                }
                ready = true;
                post({ type: 'welcome', protocol: ViewProtocol, you: api.you(), acts: [...acts], settings: settings(), saved: saved() });
                sendState();
                return;
            case 'act': {
                //  its kind is checked below: one in the body would be another
                const { $type: _, ...body } = m.body && 'object' === typeof m.body ? m.body : {};
                const act = 'string' === typeof m.kind ? actOf(m.kind, body.op) : null;
                if (!act || !acts.has(act)) {
                    post({ type: 'refused', ref: m.ref, why: act ? 'this view didn\'t say it would ' + act : 'no view may send that' });
                    return;
                }
                api.send(m.kind, body);
                return;
            }
            case 'open': {
                const call = Opens[m.what];
                if (call && api[call] && 'string' === typeof m.id) {
                    const s = api.state();
                    const it = s && s.entities.get(m.id);
                    //  a board is opened by its entity, the rest by id
                    if ('portal' === m.what) {
                        api.enterPortal(m.id);
                    } else if (it) {
                        api[call]('board' === m.what ? it : m.id);
                    }
                }
                return;
            }
            case 'select':
                if ('string' === typeof m.id || null === m.id) {
                    api.select(m.id);
                }
                return;
            case 'coping':
                if (options.coping) {
                    options.coping(Number(m.fps) || 0, !!m.struggling);
                }
                return;
            case 'save': {
                let text = '';
                try {
                    text = JSON.stringify(m.settings || {});
                } catch (err) {
                    return;
                }
                if (text.length <= MostSaved) {
                    try {
                        localStorage.setItem(key, text);
                    } catch (err) {
                        //  this page only
                    }
                }
                return;
            }
            case 'asset':
                asset(m.ref, m.url);
                return;
        }
    }

    //  the channel handed over once the frame has loaded, and once only: a
    //  frame that goes on to another page isn't the view one opened
    frame.addEventListener('load', () => {
        if (stopped) {
            return;
        }
        if (channel) {
            stop();
            told('This view went on to another page, so it was closed. Open it again from Views.');
            return;
        }
        channel = new MessageChannel();
        port = channel.port1;
        port.onmessage = heard;
        //  its origin is no one's, so it can only be addressed as "*"
        frame.contentWindow.postMessage({ type: 'cyberspace-view', protocol: ViewProtocol }, '*', [channel.port2]);
    });
    const drawnNoMore = api.onDraw(stateSoon);

    function stop() {
        stopped = true;
        drawnNoMore?.();
        clearInterval(positionsTimer);
        clearInterval(speakingTimer);
        clearTimeout(stateTimer);
        if (port) {
            port.close();
        }
        frame.remove();
    }

    return { frame, listing, stop };
}
