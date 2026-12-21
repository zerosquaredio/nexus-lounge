//  People's own themes (hub plan H44, design pass step 5): the checks, the
//  ANSI colours worked out, the store, and the pages

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { makeConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { SignIn, type Identity } from '../src/signin.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { MaxThemes, themeFromForm, themeName, Themes, asPageTheme, valuesOf, type ThemeValues } from '../src/themes.ts';
import { ansiFrom, ColourRoles, contrast, themeProblems, pageThemeCss, PageThemes, type ThemeColours } from '../src/page_themes.ts';
// @ts-expect-error: the editor's script, plain JavaScript
import * as Editor from '../web/theme_edit.js';
import { SysopDid, OtherSysopDid } from './helpers.ts';

const Calm = PageThemes.find(v => 'calm' === v.id)!;

//  a form as the theme page sends it, from |values|, |change|d
function formOf(name: string, values: ThemeValues, change: Record<string, string> = {}): URLSearchParams {
    const f = new URLSearchParams({ name, art: values.art, ansi: 'auto' === values.ansi ? 'auto' : 'own' });
    for (const r of ColourRoles) {
        f.set(`c_${r.slot}`, values.colours[r.slot]!);
    }
    if (values.fonts.body) {
        f.set('font_body', values.fonts.body);
    }
    for (const [k, v] of Object.entries(change)) {
        f.set(k, v);
    }
    return f;
}

describe('a theme’s values', () => {
    it('the hub’s own themes pass the checks people’s must', () => {
        for (const v of PageThemes.filter(x => x.colours)) {
            assert.deepEqual(themeProblems(v), [], v.id);
        }
    });

    it('refuses text that can’t be read, lines not seen, and ok, caution and danger alike', () => {
        const c = Calm.colours!;
        const bad = (colours: Partial<ThemeColours>) => themeProblems({ ...Calm, colours: { ...c, ...colours } });
        assert.match(bad({ fg: '#2a3040' }).join(' '), /Text on the background has a contrast of 1\.\d, under 4\.5/);
        assert.match(bad({ line: c.bg }).join(' '), /Lines and borders can hardly be seen/);
        assert.match(bad({ danger: c.caution }).join(' '), /“Take care” and “Went wrong, or can’t be undone” are too alike/);
        assert.match(bad({ accent: 'blue' }).join(' '), /Each colour must be a colour like #1a2b3c: Accent/);
        assert.match(themeProblems({ ...Calm, fonts: { body: 'comic' as never } }).join(' '), /There is no font “comic”/);
    });

    it('works out the 16 ANSI colours from the theme: its own black, grey and white, the rest readable', () => {
        for (const v of [...PageThemes.filter(x => x.colours), { ...Calm, colours: { ...Calm.colours!, bg: '#fffaf0', fg: '#202020', dim: '#555555' } }]) {
            const a = ansiFrom(v.colours!);
            assert.equal(a.length, 16);
            assert.deepEqual([a[0], a[7], a[15]], [v.colours!.bg, v.colours!.dim, v.colours!.fg]);
            for (const [i, x] of a.entries()) {
                if (0 !== i) {
                    assert.ok(contrast(x, v.colours!.bg) >= 2.9, `${v.id} ${i} ${x}`);
                }
            }
        }
    });

    it('the editor’s sums are the hub’s', () => {
        for (const v of PageThemes.filter(x => x.colours)) {
            assert.deepEqual(Editor.ansiFrom(v.colours), ansiFrom(v.colours!), v.id);
            assert.equal(Editor.contrast(v.colours!.fg, v.colours!.bg), contrast(v.colours!.fg, v.colours!.bg));
        }
        assert.deepEqual(Editor.checks(Calm.colours), []);
        assert.equal(Editor.checks({ ...Calm.colours, fg: Calm.colours!.bg }).length, 1);
    });

    it('a name is plain text on one line, 1 to 40 characters', () => {
        assert.equal(themeName('  Neon   night '), 'Neon night');
        assert.equal(themeName(''), null);
        assert.equal(themeName('x'.repeat(41)), null);
        assert.equal(themeName('bad\u0007bell'), null);
    });

    it('reads the theme page’s form, and gives back what was typed with what’s wrong', () => {
        const values = valuesOf(Calm, '@bob.example');
        const ok = themeFromForm(formOf('Night', values), '@bob.example');
        assert.deepEqual(ok.problems, []);
        assert.equal(ok.values.colours.warn, ok.values.colours.caution, 'the pages’ warn is its caution');
        assert.equal(ok.values.by, '@bob.example');
        const wrong = themeFromForm(formOf('', values, { c_fg: values.colours.bg, c_accent: 'red', font_body: 'nope' }), '@bob.example');
        assert.ok(wrong.problems.some(p => /Give it a name/.test(p)));
        assert.ok(wrong.problems.some(p => /no font “nope”/.test(p)));
        assert.equal(wrong.values.colours.accent, '#000000', 'shown again as black');
        const own = themeFromForm(formOf('Own', values, { ansi: 'own', ...Object.fromEntries(ansiFrom(values.colours).map((c, i) => [`a${i}`, c])) }), 'b');
        assert.deepEqual(own.problems, []);
        assert.equal((own.values.ansi as string[]).length, 16);
    });

    it('a theme’s CSS is only values: its colours, fonts and ANSI colours', () => {
        const css = pageThemeCss(asPageTheme({ id: 7, owner: SysopDid, name: 'N', values: { ...valuesOf(Calm, 'b'), fonts: { body: 'atkinson', heading: 'vga' } }, shared: false, stopped: false, updatedAt: '' }));
        assert.match(css, /--bg: #1c2230;/);
        assert.match(css, /@font-face \{ font-family: "Atkinson Hyperlegible"; src: url\("\/fonts\/atkinson-regular\.ttf"\)/);
        assert.match(css, /body, input, textarea, button, select \{ font-family: "Atkinson Hyperlegible"/);
        assert.match(css, /h1, h2, h3 \{ font-family: "Hub VGA"/);
        assert.match(css, /html\[data-view\] \.ansi \.f15 \{ color: #d5dbe5; \}/);
    });
});

describe('the themes kept', () => {
    let db: DatabaseSync;
    let themes: Themes;
    beforeEach(() => {
        const registry = new Registry(':memory:', makeConfig({ database: ':memory:' }).registration);
        db = registry.db;
        themes = new Themes(db);
    });

    it('keeps one’s own, at most ten, theirs alone to change or delete', () => {
        const v = valuesOf(Calm, '@bob');
        const id = themes.save(SysopDid, null, 'Night', v, false) as number;
        assert.equal(typeof id, 'number');
        assert.equal(themes.save(OtherSysopDid, id, 'Mine now', v, false), 'That isn’t one of your themes');
        for (let i = 1; i < MaxThemes; i++) {
            themes.save(SysopDid, null, `T${i}`, v, false);
        }
        assert.match(String(themes.save(SysopDid, null, 'One more', v, false)), /You have 10 themes already/);
        assert.equal(themes.remove(OtherSysopDid, id), false);
        assert.equal(themes.remove(SysopDid, id), true);
        assert.equal(themes.mine(SysopDid).length, MaxThemes - 1);
    });

    it('who may use one: its maker; others once shared, until stopped; a board’s visitors on its pages', () => {
        const id = themes.save(SysopDid, null, 'Night', valuesOf(Calm, '@bob'), false) as number;
        const viewId = `theme:${id}`;
        assert.equal(themes.pageThemeFor(viewId, SysopDid, null)?.name, 'Night');
        assert.equal(themes.pageThemeFor(viewId, OtherSysopDid, null), null, 'not shared');
        assert.equal(themes.pageThemeFor(viewId, null, null), null);
        themes.save(SysopDid, id, 'Night', valuesOf(Calm, '@bob'), true);
        assert.equal(themes.pageThemeFor(viewId, OtherSysopDid, null)?.credit, '@bob');
        assert.deepEqual(themes.shared().map(t => t.id), [id]);
        themes.stop(id, true);
        assert.equal(themes.pageThemeFor(viewId, OtherSysopDid, null), null, 'stopped');
        assert.equal(themes.pageThemeFor(viewId, SysopDid, null)?.name, 'Night', 'its maker keeps it');
        assert.deepEqual(themes.shared(), []);
        assert.equal(themes.shared(true).length, 1, 'the admins still see it');
        //  unshared, but offered by a board: there, for anyone
        themes.stop(id, false);
        themes.save(SysopDid, id, 'Night', valuesOf(Calm, '@bob'), false);
        db.prepare("INSERT INTO bbs (name, sysop_did, token_hash, state, created_at) VALUES ('coolbbs', ?, 'x', 'active', '2026-01-01')").run(SysopDid);
        themes.setBoardTheme('coolbbs', id);
        assert.equal(themes.pageThemeFor(viewId, null, 'coolbbs')?.name, 'Night');
        assert.equal(themes.pageThemeFor(viewId, null, 'otherbbs'), null);
    });

    it('a choice is kept, and goes with the theme or the person', () => {
        const id = themes.save(SysopDid, null, 'Night', valuesOf(Calm, '@bob'), true) as number;
        themes.choose(OtherSysopDid, `theme:${id}`);
        themes.choose(SysopDid, 'calm');
        assert.equal(themes.choice(OtherSysopDid), `theme:${id}`);
        themes.forget(SysopDid);
        assert.equal(themes.get(id), null);
        assert.equal(themes.choice(OtherSysopDid), null, 'their choice of it went with it');
        assert.equal(themes.choice(SysopDid), null);
    });
});

//  ── the pages
const Root = 'did:plc:alicealicealicealicealic';

class FakeSignIn extends SignIn {
    next: Identity = { did: Root, handle: 'alice.example' };
    override async start(): Promise<string> {
        return 'https://account.example/authorize';
    }
    override async finish(): Promise<Identity> {
        return this.next;
    }
}

let server: Server | null = null;
let port: number;
let origin: string;
let registry: Registry;
let signin: FakeSignIn;

interface Reply {
    status: number;
    location?: string;
    cookies: string[];
    body: string;
}

function call(method: string, path: string, cookie?: string, form?: Record<string, string>, headers: Record<string, string> = {}): Promise<Reply> {
    const body = form ? new URLSearchParams(form).toString() : '';
    const h: Record<string, string> = { ...headers };
    if (cookie) {
        h.Cookie = cookie;
    }
    if (form) {
        h['Content-Type'] = 'application/x-www-form-urlencoded';
        h['Content-Length'] = String(Buffer.byteLength(body));
        h.Origin ??= origin;
    }
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, method, path, headers: h, agent: false }, res => {
            let text = '';
            res.on('data', d => (text += d));
            res.on('end', () =>
                resolve({ status: res.statusCode ?? 0, location: res.headers.location, cookies: res.headers['set-cookie'] ?? [], body: text })
            );
        });
        req.on('error', reject);
        req.end(body);
    });
}

async function as(identity: Identity): Promise<string> {
    signin.next = identity;
    return new Promise((resolve, reject) => {
        const req = request(
            { host: '127.0.0.1', port, method: 'GET', path: '/oauth/callback?code=good&state=x&iss=https://account.example', agent: false },
            res => {
                res.resume();
                res.on('end', () => resolve(res.headers['set-cookie']![0]!.split(';')[0]!));
            }
        );
        req.on('error', reject);
        req.end();
    });
}

describe('the theme pages', () => {
    before(async () => {
        const probe = (await import('node:net')).createServer();
        await new Promise<void>(r => probe.listen(0, '127.0.0.1', r));
        port = (probe.address() as AddressInfo).port;
        await new Promise<void>(r => probe.close(() => r()));
        origin = `http://127.0.0.1:${port}`;
        const config = makeConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { port, publicUrl: origin },
            admins: { root: Root, page: true },
            registration: { approval: false, minAccountAgeDays: 0 },
        });
        registry = new Registry(':memory:', config.registration);
        signin = new FakeSignIn(registry.db, config);
        server = createSite({ config, registry, signin: signin as SignInLike, log: () => {} });
        await new Promise<void>(r => server!.listen(port, '127.0.0.1', r));
    });
    after(() => {
        server?.closeAllConnections();
        return new Promise<void>(r => server!.close(() => r()));
    });

    it('makes one, says what’s wrong, saves it, and draws the hub with it, on every device', async () => {
        assert.equal((await call('GET', '/me/theme')).location, '/signin');
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        const list = await call('GET', '/me/theme', bob);
        assert.equal(list.status, 200);
        assert.match(list.body, /You haven’t made one yet/);
        assert.match(list.body, /<option value="calm">Calm<\/option>/);

        const editor = await call('GET', '/me/theme?new=1&from=calm', bob);
        assert.equal(editor.status, 200);
        assert.match(editor.body, /value="My Calm"/);
        assert.match(editor.body, /name="c_bg" value="#1c2230"/);
        assert.match(editor.body, /<script type="module" src="\/me\/theme.js"><\/script>/);
        assert.match(editor.body, /id="theme-checks" class="notice caution" role="status" aria-live="polite"/);
        assert.match((await call('GET', '/me/theme.js')).body, /export function ansiFrom/);

        const form = Object.fromEntries(formOf('Night', valuesOf(Calm, '@bob.example')));
        const refused = await call('POST', '/me/theme', bob, { ...form, c_fg: '#1c2230' });
        assert.equal(refused.status, 400);
        assert.match(refused.body, /Not saved yet/);
        assert.match(refused.body, /Text on the background has a contrast of 1\.0/);
        assert.match(refused.body, /value="Night"/, 'what was typed, shown again');

        const saved = await call('POST', '/me/theme', bob, form);
        assert.equal(saved.status, 200);
        assert.match(saved.body, /Saved “Night”/);
        const id = new Themes(registry.db).mine(SysopDid)[0]!.id;
        assert.match(saved.body, new RegExp(`href="/me/theme\\?edit=${id}">Change`));

        //  chosen: kept with them, so a browser with no cookie draws it too
        const use = await call('POST', '/view', bob, { view: `theme:${id}`, back: '/me/theme' });
        assert.equal(use.status, 303);
        assert.match(use.cookies.join(';'), new RegExp(`hub_view=theme:${id}`));
        const me = await call('GET', '/me/theme', bob);
        assert.match(me.body, new RegExp(`data-view="theme:${id}"`));
        assert.match(me.body, /--bg: #1c2230;/);
    });

    it('others use it only once it’s shared, until the admins stop it', async () => {
        const themes = new Themes(registry.db);
        const t = themes.mine(SysopDid)[0]!;
        const carol = await as({ did: OtherSysopDid, handle: 'carol.example' });
        const tried = await call('POST', '/view', carol, { view: `theme:${t.id}`, back: '/me/theme' });
        assert.doesNotMatch(tried.cookies.join(';'), /hub_view/, 'not shared: not taken');
        const page = await call('GET', '/', `${carol}; hub_view=theme:${t.id}`);
        assert.match(page.body, /data-view="hub"/);

        themes.save(SysopDid, t.id, t.name, t.values, true);
        assert.match((await call('GET', '/me/theme', carol)).body, /<strong>Night<\/strong> <span class="dim">by @bob\.example<\/span>/);
        assert.equal((await call('POST', '/view', carol, { view: `theme:${t.id}`, back: '/me/theme' })).status, 303);
        assert.match((await call('GET', '/', carol)).body, new RegExp(`data-view="theme:${t.id}"`));

        const alice = await as({ did: Root, handle: 'alice.example' });
        const admin = await call('GET', '/admin/themes', alice);
        assert.equal(admin.status, 200);
        assert.match(admin.body, /<strong>Night<\/strong> by @bob\.example/);
        assert.match(admin.body, /Stop sharing it/);
        themes.stop(t.id, true);
        assert.match((await call('GET', '/', carol)).body, /data-view="hub"/, 'back to the hub’s');
    });

    it('a board offers one on its own pages, unless the visitor chose their own', async () => {
        registry.add('coolbbs', SysopDid, null, {});
        const themes = new Themes(registry.db);
        const t = themes.mine(SysopDid)[0]!;
        themes.stop(t.id, false);
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        const dash = await call('GET', '/bbs', bob);
        assert.match(dash.body, /Page theme for your systems/);
        assert.equal((await call('POST', '/bbs/theme', bob, { name: 'coolbbs', theme: String(t.id) })).location, '/bbs');
        const carol = await as({ did: OtherSysopDid, handle: 'carol.example' });
        assert.equal((await call('POST', '/bbs/theme', carol, { name: 'coolbbs', theme: '' })).status, 404, 'not theirs');

        const visit = await call('GET', '/', undefined, undefined, { Host: 'coolbbs.hub.test' });
        assert.match(visit.body, new RegExp(`data-view="theme:${t.id}"`), 'the board’s');
        const chose = await call('GET', '/', 'hub_view=bbs', undefined, { Host: 'coolbbs.hub.test' });
        assert.match(chose.body, /data-view="bbs"/);
        //  one the admins stopped isn't offered either
        themes.stop(t.id, true);
        assert.match((await call('GET', '/', undefined, undefined, { Host: 'coolbbs.hub.test' })).body, /data-view="hub"/);
    });

    it('serves Atkinson Hyperlegible', async () => {
        const font = await call('GET', '/fonts/atkinson-regular.ttf');
        assert.equal(font.status, 200);
    });
});
