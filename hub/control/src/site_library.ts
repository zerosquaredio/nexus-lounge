//  The hub's library and trying models before they go anywhere: the look preview, and
//  uploads by those who may.
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { UploadRoom } from './building_ops.ts';
import { HubError } from './errors.ts';
import { arrangeByGalleries, LibraryBrowser, libraryChoices, libraryKeyOf } from './gallery_pages.ts';
import { budgetForLevel } from './gltf.ts';
import { esc, page } from './html.ts';
import { classOfSlot, modelBytes } from './levels.ts';
import { boardReport, previewPageBody, PreviewPath, PreviewStyle } from './look_preview.ts';
import { type LibraryName, LibrarySuits, UploadRights, type UploadRight, type LibraryVariant, limitFor, lookLimits, MaxVariants } from './looks.ts';
import { checkHere } from './model_check.ts';
import { changedName } from './model_trips.ts';
import { rulesText } from './protocols.ts';
import { LibraryActPath, LibraryPath, readRaw, UploadLicences } from './site_http.ts';
import type { SiteContext } from './site_context.ts';

//  how many of the models one brought back before are kept, for Undo
const KeptForUndo = 5;

export function makeLibraryPages(site: SiteContext) {
    const { deps, config, registry, log, profiles, json } = site;

    //  Who may use the preview: those who build somewhere, and boards' sysops
    function mayPreview(did: string): boolean {
        return !!site.buildRights?.buildsSomewhere({ did }) || registry.systems(did).some(b => 'bbs' === b.kind && 'active' === b.state);
    }

    //  |who|'s boards' model looks, by slot, for the preview page's list
    function previewBoards(did: string): { name: string; looks: { slot: string; sha256: string }[] }[] {
        return registry
            .systems(did)
            .filter(b => 'bbs' === b.kind && 'active' === b.state)
            .map(b => ({
                name: b.name,
                looks: Object.entries(deps.boardManifests?.slotFiles(b.name) ?? {})
                    .filter(([, f]) => 'model' === f.kind)
                    .map(([slot, f]) => ({ slot, sha256: f.sha256 })),
            }))
            .filter(b => b.looks.length);
    }

    //  The preview page; with ?board=&slot=, that board's look as the hub
    //  keeps it (its sysop's only)
    function previewPage(who: { did: string; handle: string | null }, url: URL): string {
        const budgets = config.assets.levels.budgets;
        const boards = previewBoards(who.did);
        const board = url.searchParams.get('board') ?? '';
        const slot = url.searchParams.get('slot') ?? '';
        let report;
        let title;
        let notice = '';
        if (board || slot) {
            const look = boards.some(b => b.name === board && b.looks.some(l => l.slot === slot)) ? deps.worldLooks?.boardLook(board, slot, true) : null;
            const file = look ? deps.worldLooks?.file(look.sha256) : null;
            if (!look || !file) {
                notice = `No look of yours to show for ${board} ${slot}: it isn't one of your boards' model slots, or the hub hasn't kept and checked its file yet.`;
            } else {
                const lowFile = look.low ? deps.worldLooks?.file(look.low.sha256) : null;
                report = boardReport(
                    budgets,
                    classOfSlot(slot),
                    { url: look.url, body: readFileSync(file.path) },
                    look.low && lowFile ? { url: look.low.url, body: readFileSync(lowFile.path), by: look.low.hub ? 'hub' : 'maker' } : null,
                    deps.worldLooks!.cutState(look.sha256, slot)
                );
                title = `${board}: ${slot}`;
                const refused = deps.boardManifests?.ruledOut(board, slot);
                if (refused) {
                    notice = `This hub's rules refuse it, so the hub's own look shows instead: ${refused}.`;
                }
            }
        }
        return page(
            'The preview',
            `<style>${PreviewStyle}</style>${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${rulesText(config.assets.levels.rules).replace('<p>', '<p class="dim">')}${previewPageBody({ ...(report ? { report } : {}), ...(title ? { title } : {}), budgets, maxBytes: modelBytes(budgets, '3d'), boards })}`,
            who
        );
    }

    //  What |did| may upload (decision 5): nothing where uploads are off or
    //  they build nowhere; a curator's own are reviewed as they come
    function uploadRoom(did: string): UploadRoom | null {
        const b = config.space.building;
        if (!deps.hubLooks || !site.buildRights || 'off' === b.uploads || !site.buildRights.buildsSomewhere({ did })) {
            return null;
        }
        return { review: 'approve' === b.uploads && !site.buildRights.curates({ did }), quota: b.uploadQuota, used: deps.hubLooks.uploadedBytes(did) };
    }

    //  Why |more| bytes can't go up, if they can't
    function noRoom(room: UploadRoom, more: number): string | null {
        const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
        if (room.used + more > room.quota) {
            return `That would take you past your ${mb(room.quota)} (you have ${mb(room.used)} up). Withdraw one of yours on ${LibraryPath} first.`;
        }
        return deps.hubLooks!.uploadedBytes() + more > config.space.building.uploadTotal ? "The hub has no room for more uploads just now: its admin's limit." : null;
    }

    //  The models on |did|'s own nodes, to bring one back from
    function ownModels(did: string): { path: string; sha256: string; size: number }[] {
        return (deps.nodeFiles?.models(did) ?? []).filter(m => m.owner === did && /\.glb$/i.test(m.path)).map(({ path, sha256, size }) => ({ path, sha256, size }));
    }

    //  The texture at a point of a model, for |did| to paint with: |q| says
    //  which model (of), and where (at and way, three numbers each, in its own
    //  frame) or which of its materials (m)
    async function textureTaken(did: string, q: URLSearchParams): Promise<object> {
        const of = q.get('of') ?? '';
        const three = (k: string): number[] | undefined => {
            const v = (q.get(k) ?? '').split(',').map(Number);
            return q.get(k) && 3 === v.length && v.every(n => Number.isFinite(n) && Math.abs(n) < 1e6) ? v : undefined;
        };
        const m = /^\d{1,4}$/.test(q.get('m') ?? '') ? Number(q.get('m')) : undefined;
        const at = three('at');
        const way = three('way');
        const size = Number(q.get('size'));
        if (!/^[0-9a-f]{64}$/.test(of) || (undefined === m && !at)) {
            return { no: 'nothing' };
        }
        const got = await deps.worldLooks!.askTexture(did, of, { ...(undefined !== m ? { m } : {}), ...(at ? { at } : {}), ...(way ? { way } : {}), ...(size > 0 && size < 1e5 ? { size } : {}) });
        return 'no' in got ? got : { texture: { of, m: got.m, ...(got.patch ? { patch: got.patch } : {}), ...got.texture } };
    }

    //  A thing's model brought back from where it was worked on (model_trips.ts):
    //  the file as the body, or one on their own node (node); an upload with the
    //  credit of what it was made from, and the thing drawn as it. |size|: as
    //  large as the file is ("file"), or as tall as the thing is now
    async function bringBack(req: IncomingMessage, res: ServerResponse, url: URL, who: { did: string; handle: string | null }, room: UploadRoom): Promise<void> {
        const { did } = who;
        const looks = deps.hubLooks!;
        const { building, modelTrips: trips } = site;
        const thing = url.searchParams.get('thing') ?? '';
        const refuse = (error: string, status = 400) => json(res, status, { error });
        if (!building || !trips) {
            return refuse("This hub doesn't take models back.");
        }
        //  asked as if to take it away: that says whether they may change it,
        //  and what it's made from
        const asked = await building.edit(did, { version: 1, op: 'export', thing });
        const was = asked.taking && trips.leaving(did, asked.taking.url.split('/').pop()!);
        if (!was) {
            return refuse(asked.said);
        }
        const limits = lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets);
        const from = url.searchParams.get('node');
        let body: Buffer;
        if (from) {
            const got = ownModels(did).some(m => m.sha256 === from) ? await deps.nodeFiles!.open(did, from) : null;
            if (!got) {
                return refuse("Your node didn't give that file: it isn't connected, or the file has just changed. Try again in a few seconds.");
            }
            body = got.body;
        } else {
            try {
                body = await readRaw(req, limits.model);
            } catch (e) {
                return refuse((e as Error).message, 413);
            }
        }
        const source = trips.libraryOf(was);
        //  one they brought back before gives way to this one
        const last = source && source.variant.by === did && / - changed( \d+)?$/.test(source.name.name) && 'withdrawn' !== source.variant.status ? source : null;
        const full = noRoom({ ...room, used: room.used - (last?.variant.size ?? 0) }, body.length);
        if (full) {
            return refuse(full);
        }
        const credit = was.credit ?? source?.variant.credit;
        const by = `; changed by ${who.handle ? `@${who.handle}` : did}`;
        try {
            const checked = await (deps.modelCheck ?? checkHere)(body, budgetForLevel('3d', limitFor(limits, 'model', '3d')));
            const name = changedName(source?.name.name ?? was.title, n => (looks.variant(n)?.name.variants.length ?? 0) >= MaxVariants);
            const suits = (source?.name.suits ?? ['decoration']).filter(s => !['floor', 'wall', 'room'].includes(s));
            const words = (source?.variant.words ?? was.title).replace(/, changed$/, '');
            //  (the same file again, to try it the other size, say: the one it has)
            const has = looks.variant(name)?.name.variants.find(x => x.sha256 === checked.sha256 && x.by === did && 'withdrawn' !== x.status);
            const v = has ?? looks.addVariant(name, body, {
                checked,
                words: `${words.slice(0, 110)}, changed`,
                about: name,
                suits: suits.length ? suits : ['decoration'],
                credit: { ...credit!, text: `${credit!.text.replace(by, '')}${by}`, licence: credit!.licence ?? 'hub-only' },
                right: 'own' === source?.variant.right && source.variant.by === did ? 'own' : 'licence',
                by: did,
                reviewed: !room.review,
            });
            log(`library: ${did} brought back "${name}" ${v.n} (${v.sha256.slice(0, 12)}, ${v.size} bytes, ${v.status})`);
            const done = await building.edit(did, { version: 1, op: 'facts', thing, look: name, variant: v.n, ...('file' === url.searchParams.get('size') ? { asFile: true } : {}) });
            const made = { name: { name }, variant: v };
            const old = !done.ok ? (has ? null : made) : last?.variant.n === v.n && last.name.name === name ? null : last;
            //  (but not where something else, a copy say, is drawn as it)
            if (old && !site.worldStore?.wears(old.name.name, old.variant.n)) {
                looks.reviewVariant(old.name.name, old.variant.n, 'withdraw');
                looks.letGo(did, name.replace(/ \d+$/, ''), KeptForUndo, (l, n) => !!site.worldStore?.wears(l, n, true));
            }
            building.refresh(did);
            return done.ok ? json(res, 200, { ok: true, name, n: v.n, said: done.said }) : refuse(done.said);
        } catch (e) {
            if (e instanceof HubError) {
                return refuse(e.message);
            }
            throw e;
        }
    }

    //  A builder's upload: the file as the body, what it is in the address
    //  (name, words, for, credit, url, licence); a variant of the library,
    //  theirs to use at once, everyone's once reviewed
    async function uploadLook(req: IncomingMessage, res: ServerResponse, url: URL, did: string, room: UploadRoom): Promise<void> {
        const looks = deps.hubLooks!;
        const q = (k: string) => (url.searchParams.get(k) ?? '').trim();
        const suit = q('for');
        if (!(LibrarySuits as readonly string[]).includes(suit) || 'room' === suit) {
            return json(res, 400, { error: `Say what it's for: ${LibrarySuits.filter(s => 'room' !== s).join(', ')}.` });
        }
        //  what lets them use it, in their word; a maker's leave is for this
        //  hub, whatever the form said of a licence
        const right = q('right') as UploadRight;
        if (!UploadRights.includes(right)) {
            return json(res, 400, { error: "Say what lets you use it: you made it, its licence, or its maker's leave. If you don't know, please don't upload it." });
        }
        const licence = 'leave' === right ? 'hub-only' : q('licence');
        if ('licence' === right && 'hub-only' === licence) {
            return json(res, 400, { error: 'Say which licence lets you use it.' });
        }
        if (!UploadLicences.some(([id]) => id === licence)) {
            return json(res, 400, { error: 'Say its licence.' });
        }
        const link = q('url');
        if (link && !/^https:\/\/\S{3,300}$/.test(link)) {
            return json(res, 400, { error: 'A link to where it comes from is https://…' });
        }
        if ('licence' === right && !link) {
            return json(res, 400, { error: 'Say where it comes from (a link), so its licence can be seen.' });
        }
        const picture = 'floor' === suit || 'wall' === suit;
        const limits = lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets);
        let body: Buffer;
        try {
            body = await readRaw(req, picture ? limits.picture : limits.model);
        } catch (e) {
            return json(res, 413, { error: (e as Error).message });
        }
        const full = noRoom(room, body.length);
        if (full) {
            return json(res, 400, { error: full });
        }
        const name = q('name').toLowerCase();
        const had = looks.variant(name)?.name;
        if (had && had.suits.every(s => 'floor' === s || 'wall' === s) !== picture) {
            return json(res, 400, { error: `"${name}" is a name for ${picture ? 'things' : 'floors and walls'}: choose another name.` });
        }
        try {
            const checked = picture ? undefined : await (deps.modelCheck ?? checkHere)(body, budgetForLevel('3d', limitFor(limits, 'model', '3d')));
            const v = looks.addVariant(name, body, {
                checked,
                words: q('words'),
                about: name,
                suits: [suit],
                credit: { text: q('credit'), licence, ...(link ? { url: link } : {}) },
                right,
                by: did,
                reviewed: !room.review,
            });
            log(`library: ${did} uploaded "${name}" ${v.n} (${v.sha256.slice(0, 12)}, ${v.size} bytes, ${v.status})`);
            site.building?.refresh(did);
            return json(res, 200, {
                ok: true,
                name,
                n: v.n,
                review: room.review,
                said: room.review
                    ? `"${name}" ${v.n} is up: yours to use now; others may once a curator reviews it.`
                    : `"${name}" ${v.n} is up, and in the library for everyone.`,
            });
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
    }

    //  The library page: uploads waiting, for the admins and curators; and
    //  one's own, to withdraw
    function libraryPage(who: { did: string; handle: string | null }, notice = ''): string {
        const looks = deps.hubLooks;
        if (!looks || !site.buildRights) {
            return page('The library', '<p>This hub has no library.</p>', who);
        }
        const curates = site.buildRights.curates({ did: who.did });
        const room = uploadRoom(who.did);
        const show = ({ name, variant: v }: { name: LibraryName; variant: LibraryVariant }, acts: [string, string][]) =>
            `<div class="item"><p><strong>${esc(name.name)} ${v.n}</strong>: ${esc(v.words)} <span class="dim">(${esc(name.suits.join(', '))}; ${(v.size / 1024).toFixed(0)} KB; ${esc(v.status)})</span></p>
${'picture' === v.kind ? `<p><img src="/assets/${v.sha256}" alt="${esc(v.words)}" width="128" height="128"></p>` : `<p><a href="/assets/${v.sha256}">The model</a> <span class="dim">(a .glb)</span></p>`}
<p>${esc(v.credit.text)}${v.credit.url ? ` (<a href="${esc(v.credit.url)}" rel="nofollow noopener">its source</a>)` : ''}, ${esc(v.credit.licence)}${'leave' === v.right ? ", with its maker's leave" : 'own' === v.right ? ", its uploader's own work" : ''}. Uploaded by ${esc(profiles?.get(v.by)?.handle ? `@${profiles.get(v.by)!.handle}` : v.by)} ${esc(v.addedAt.slice(0, 16).replace('T', ' '))} UTC.</p>
<form method="post" action="${LibraryActPath}"><input type="hidden" name="name" value="${esc(name.name)}"><input type="hidden" name="n" value="${v.n}">${acts
                .map(([act, label]) => `<button name="act" value="${act}">${esc(label)}</button>`)
                .join(' ')}</form></div>`;
        const waiting = curates ? looks.uploads({ status: 'proposed' }) : [];
        const mine = looks.uploads({ by: who.did }).filter(x => 'withdrawn' !== x.variant.status);
        const mode = config.space.building.uploads;
        //  everything in it, to look through: as the hub's galleries lay
        //  it out (H47), the rest after
        const all = libraryChoices(looks, deps.lookBlocked ?? undefined);
        const browse = all.length
            ? `<h2>Browse the library</h2>
${LibraryBrowser.page('<p>Every model in this hub\'s library, and the looks people may wear. Pick one to see it turn on the stage.</p>', arrangeByGalleries(deps.galleries?.list() ?? [], null, all, libraryKeyOf(looks)), '')}`
            : '';
        return page(
            'The library',
            `${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
<p><a href="/space">Cyberspace</a></p>
<p>Builders' own looks (models for things, pictures for floors and walls): ${
                'off' === mode ? 'this hub takes none.' : 'approve' === mode ? "each is its uploader's to use at once, and everyone's once a curator reviews it." : "everyone's as soon as it's up."
            } Upload from the map, in build mode.${room ? ` You have ${(room.used / 1024 / 1024).toFixed(1)} of ${(room.quota / 1024 / 1024).toFixed(0)} MB up.` : ''}</p>
${deps.lookPreviews && mayPreview(who.did) ? `<p>To see a model as this hub would draw it, and the lighter copy it would make for phones, before you upload it: <a href="${PreviewPath}">the preview</a>.</p>` : ''}
${browse}
${curates ? `<h2>Waiting for review (${waiting.length})</h2>${waiting.length ? waiting.map(x => show(x, [['review', 'Add it to the library'], ['withdraw', 'Withdraw it']])).join('') : '<p class="dim">Nothing waits.</p>'}` : ''}
<h2>Yours (${mine.length})</h2>${mine.length ? mine.map(x => show(x, [['withdraw', 'Withdraw it']])).join('') : '<p class="dim">You have no uploads here.</p>'}
<p class="dim">To report one: <a href="/report">the report form</a>, with its file's address.</p>`,
            who
        );
    }
    return { mayPreview, previewPage, uploadRoom, uploadLook, bringBack, ownModels, textureTaken, libraryPage };
}
