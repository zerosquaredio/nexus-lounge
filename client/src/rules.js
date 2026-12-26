//  Where the client's windows may go. The pages in them are a hub's, or a
//  sign-in's: neither is trusted with anything a browser wouldn't give them

export const DefaultHub = 'https://hub.cyberspace.nexus';

const Loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

const parsed = url => {
    try {
        return new URL(url);
    } catch {
        return null;
    }
};

const isLoopback = u => 'http:' === u.protocol && Loopback.has(u.hostname);

//  A hub's address from what someone typed: its origin; null if it isn't
//  one. Plain http only for one on this computer (a test hub)
export function hubOrigin(said) {
    const text = String(said ?? '').trim();
    if (!text) {
        return null;
    }
    const u = parsed(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (!u || u.username || u.password || !u.hostname || !('https:' === u.protocol || isLoopback(u))) {
        return null;
    }
    return u.origin;
}

export const isHubs = (url, hub) => parsed(url)?.origin === hub;

//  Whether |url| may be handed to the computer's own browser
export function forBrowser(url) {
    const u = parsed(url);
    return !!u && !u.username && !u.password && ('https:' === u.protocol || isLoopback(u));
}

//  A link followed in a window showing |from|: 'stay' in the window,
//  'browser' (the computer's own), or 'no'. A hub's links elsewhere open in
//  the browser; signing in goes from server to server, so away from the hub
//  a window may go on over https, and comes back
export function follow(from, to, hub) {
    const u = parsed(to);
    if (!u) {
        return 'no';
    }
    if (u.origin === hub) {
        return 'stay';
    }
    if (isHubs(from, hub)) {
        return forBrowser(to) ? 'browser' : 'no';
    }
    return 'https:' === u.protocol && !u.username && !u.password ? 'stay' : 'no';
}

//  A server's own sending on (signing in starts with one, from the hub)
export function sentOn(to, hub) {
    const u = parsed(to);
    return !!u && (u.origin === hub || 'https:' === u.protocol);
}

//  A new window asked for by a page: 'window', 'browser' or 'no'. The hub's
//  own pages, and boards' terminals (which the hub names bbs-…, opened empty
//  while one walks up), have one here
export function newWindow(from, to, name, hub) {
    if (!isHubs(from, hub)) {
        return forBrowser(to) ? 'browser' : 'no';
    }
    if (isHubs(to, hub)) {
        return 'window';
    }
    if (/^bbs-/.test(name || '') && ('about:blank' === to || '' === to || 'https:' === parsed(to)?.protocol)) {
        return 'window';
    }
    return forBrowser(to) ? 'browser' : 'no';
}

//  What a page may use: the hub's alone, and only what the world does
const Allowed = new Set(['media', 'fullscreen', 'pointerLock', 'clipboard-sanitized-write']);
export const mayUse = (permission, origin, hub) => isHubs(origin, hub) && Allowed.has(permission);

//  The browser this is, said as Chrome alone: neither the program's name nor
//  its version told to every server
export const plainAgent = agent => agent.replace(/\s(?:cyberclient|electron)\/\S+/gi, '');
