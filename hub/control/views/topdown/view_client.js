//  The view protocol, 1.0, from a view's side (build_view_host.md §2.2):
//  copy this file into your own view's package. Your view runs in a
//  sandboxed frame on the hub's page; the page hands it a channel, and
//  everything your view gets (the live model, the viewer's settings, the
//  hub's files) and does (the viewer's acts) goes over it.
//
//    import { connect } from './view_client.js';
//    const hub = await connect();
//    hub.on('state', m => draw(m.state, m.zone));
//    hub.on('positions', m => move(m.at));
//    hub.act('walk', { x: 1.5, z: -2 });

export const ViewProtocol = '1.0';

//  Connected to the page hosting this view: resolves once the page has
//  welcomed it, with { welcome, on, act, open, select, coping, save, asset }
export function connect() {
    return new Promise(resolve => {
        const handlers = new Map();
        const waiting = new Map();
        let port = null;
        let refs = 0;
        const on = (type, fn) => {
            if (!handlers.has(type)) {
                handlers.set(type, []);
            }
            handlers.get(type).push(fn);
        };
        const send = message => port && port.postMessage(message);
        const api = {
            welcome: null,
            on,
            //  a space message as the viewer (only the kinds your view.json's acts cover)
            act: (kind, body = {}) => send({ type: 'act', ref: ++refs, kind, body }),
            //  ask the page to open a board, an object, a deck, the node interface, a portal
            open: (what, id) => send({ type: 'open', what, id }),
            select: id => send({ type: 'select', id }),
            coping: (fps, struggling) => send({ type: 'coping', fps, struggling }),
            //  your own settings, kept for this viewer (64 KB as JSON); given back in welcome.saved
            save: settings => send({ type: 'save', settings }),
            //  one of the hub's files the state names (/assets/<hash>, /node/files/<hash>): its bytes
            asset: url =>
                new Promise((ok, fail) => {
                    const ref = ++refs;
                    waiting.set(ref, { ok, fail });
                    send({ type: 'asset', ref, url });
                }),
        };
        window.addEventListener('message', e => {
            const m = e.data || {};
            if ('cyberspace-view' !== m.type || !e.ports || !e.ports[0]) {
                return;
            }
            port = e.ports[0];
            port.onmessage = ev => {
                const msg = ev.data || {};
                if ('welcome' === msg.type) {
                    api.welcome = msg;
                    resolve(api);
                } else if ('asset' === msg.type && waiting.has(msg.ref)) {
                    const w = waiting.get(msg.ref);
                    waiting.delete(msg.ref);
                    if (msg.ok) {
                        w.ok(msg.bytes);
                    } else {
                        w.fail(new Error(msg.why));
                    }
                    return;
                }
                for (const fn of handlers.get(msg.type) || []) {
                    fn(msg);
                }
            };
            send({ type: 'hello', view: [ViewProtocol] });
        });
    });
}
