//  A live object's own page (build spec of the live object slice, stage 4;
//  compute spec §2.6): what it shows now and where its data comes from, and
//  everything about the program behind it, its source included, so anyone
//  can judge whether to trust it and help find its bugs. Everything on it
//  came from outside, so all of it is escaped, and the source is shown as
//  text, never run.

import type { KeptObject, KeptProgram } from './board_objects.ts';
import { categoryShown, specsOf, type Comparison, type KeptType } from './board_types.ts';
import { esc } from './html.ts';
import type { ObjectEntity } from './live_objects.ts';
import { whoWords, type ArgSpec } from './object_actions.ts';
import { clocksText, movesText, timeControlWords } from './chess_game.ts';
import { categoryOf, isFen, ValueTypes, type ValueSpec } from './object_types.ts';
import type { SourceCheck } from './source_check.ts';

export interface ObjectPageData {
    object: KeptObject;
    entity: ObjectEntity;
    program: KeptProgram;
    sources: { name: string; text: string }[] | null;
    //  whether the hub has built the source into the module it runs
    check: SourceCheck | null;
    status: { lastError: string | null; log: string[]; fuel: number } | null;
    //  the BBS it belongs to, as the directory names it
    from: string;
    //  the sites the hub lets programs reach
    hubSites: string[];
    //  whether it runs on a timer, or only when someone acts
    timed?: boolean;
    //  its actions, for whoever is looking (build_object_actions.md §4):
    //  whether they are signed in, what the hub said of what they last
    //  asked, and an action waiting for them to say yes to its question
    use?: {
        signedIn: boolean;
        notice: string | null;
        confirming: { action: string; args: Record<string, string> } | null;
    };    //  the time, for its clocks (now if not given)
    now?: number;
    //  its board's own type, when its values are of one (build_board_types.md),
    //  and its other types that are its board's, by address (§8)
    type?: KeptType | null;
    others?: Record<string, KeptType>;
}

//  A form field for one of an action's arguments
function argField(action: string, name: string, spec: ArgSpec): string {
    const id = `a-${action}-${name}`;
    const field = `arg.${name}`;
    let input: string;
    switch (spec.kind) {
        case 'number':
            input = `<input type="number" id="${esc(id)}" name="${esc(field)}" min="${esc(spec.min)}" max="${esc(spec.max)}" step="any">`;
            break;
        case 'text':
            input = `<input type="text" id="${esc(id)}" name="${esc(field)}" maxlength="${esc(spec.maxLength)}">`;
            break;
        case 'choice':
            input = `<select id="${esc(id)}" name="${esc(field)}"><option value=""></option>${spec.of
                .map(w => `<option>${esc(w)}</option>`)
                .join('')}</select>`;
            break;
        case 'boolean':
            input = `<select id="${esc(id)}" name="${esc(field)}"><option value=""></option><option>yes</option><option>no</option></select>`;
            break;
    }
    return `<label for="${esc(id)}">${esc(name)}</label>${input}`;
}

//  What people may do with it: a form for each action, for those signed in
function actionsSection(d: ObjectPageData): string {
    const { entity: e } = d;
    const use = d.use;
    if (!e.actions?.length || !use) {
        return '';
    }
    const post = `${e.page}/use`;
    const notice = use.notice ? `<p class="warn">${esc(use.notice)}</p>\n` : '';
    const confirming = use.confirming && e.actions.find(a => a.name === use.confirming!.action);
    if (confirming && use.confirming) {
        return `<h2>${esc(confirming.label)}</h2>
${notice}<p>${esc(confirming.confirm ?? 'Are you sure?')}</p>
<form method="post" action="${esc(post)}" class="inline">
<input type="hidden" name="action" value="${esc(confirming.name)}">
<input type="hidden" name="confirmed" value="yes">
${Object.entries(use.confirming.args)
    .map(([k, v]) => `<input type="hidden" name="arg.${esc(k)}" value="${esc(v)}">`)
    .join('\n')}
<button>Yes</button>
</form> <a href="${esc(e.page)}">No</a>`;
    }
    const forms = e.actions.map(a => {
        const who = `<span class="dim">For ${esc(whoWords(a.who, e.title))}.</span>`;
        if (!use.signedIn) {
            return `<li><strong>${esc(a.label)}</strong> ${who}</li>`;
        }
        const args = Object.entries(a.args);
        return `<li><form method="post" action="${esc(post)}"${args.length ? '' : ' class="inline"'}>
<input type="hidden" name="action" value="${esc(a.name)}">
${args.map(([name, spec]) => argField(a.name, name, spec)).join('\n')}
<button>${esc(a.label)}</button> ${who}
</form></li>`;
    });
    return `<h2>Use it</h2>
${notice}<ul>
${forms.join('\n')}
</ul>
<p class="dim">${use.signedIn ? '' : 'Sign in to use it here. '}In the hub's chat, or a board's door, <code>/use ${esc(e.title)}</code> lists these, and <code>/use ${esc(e.title)} ${esc(e.actions[0]!.name)}</code> does one. To stand near it, <code>/approach ${esc(e.title)}</code>. Its program decides what follows, and the hub checks who may first; its owner may always.</p>`;
}

//  What the page says of the source, from the hub's check of it
function checkLine(c: SourceCheck | null): string {
    if (!c) {
        return '<p class="dim">As its author published it. This hub hasn\'t built it, so the source is its author\'s word.</p>';
    }
    const day = new Date(c.at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
    if ('built' === c.result) {
        return `<p><strong>Built from its source:</strong> checked on ${esc(day)}, with ${esc(c.compiler)}. Building the source below gives exactly the module this hub runs.</p>`;
    }
    if ('differs' === c.result) {
        return `<p class="error"><strong>This program doesn't match its source:</strong> building it gives a different module (checked on ${esc(day)}, with ${esc(c.compiler)}). The source shown may not be what runs.</p>`;
    }
    return `<p class="error">Its source couldn't be built here (on ${esc(day)}, with ${esc(c.compiler)}), so it may not be what runs.</p>`;
}

function valueText(
    name: string,
    value: number | boolean | string,
    type: string,
    specs: Record<string, ValueSpec> | undefined = ValueTypes[type]
): string {
    const spec = specs?.[name];
    if ('boolean' === typeof value) {
        return value ? 'yes' : 'no';
    }
    if ('number' === typeof value && spec && 'number' === spec.kind && spec.unit) {
        return `${value} ${spec.unit}`;
    }
    if (spec && 'time' === spec.kind) {
        return `${String(value)
            .replace('T', ' ')
            .replace(/(:00)?\.000Z$|Z$/, '')} UTC`;
    }
    return String(value);
}

//  A chessboard's position (its FEN) as a table of squares, white at the
//  foot, the last move's squares marked (build_object_actions.md §7.3)
const PieceNames: Record<string, string> = {
    p: 'pawn',
    n: 'knight',
    b: 'bishop',
    r: 'rook',
    q: 'queen',
    k: 'king',
};
const PieceGlyphs: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };
export function chessBoard(values: Record<string, number | boolean | string>): string {
    const fen = values.board;
    if ('string' !== typeof fen || !isFen(fen)) {
        return '';
    }
    const squares: string[][] = fen
        .split(' ')[0]!
        .split('/')
        .map(rank => [...rank].flatMap(c => (/\d/.test(c) ? Array<string>(Number(c)).fill('') : [c])));
    const last = 'string' === typeof values.lastMove ? values.lastMove : '';
    const marked = new Set([last.slice(0, 2), last.slice(2, 4)]);
    const files = 'abcdefgh';
    const rows = squares.map((rank, i) => {
        const r = 8 - i;
        const cells = rank.map((c, f) => {
            const name = `${files[f]}${r}`;
            const shade = (f + r) % 2 === 1 ? 'd' : 'l';
            const cls = `${shade}${marked.has(name) ? ' last' : ''}`;
            if (!c) {
                return `<td class="${cls}"><span class="sr">${name}</span></td>`;
            }
            const lower = c.toLowerCase();
            const side = c === lower ? 'b' : 'w';
            const said = `${name}, ${'w' === side ? 'white' : 'black'} ${PieceNames[lower]}`;
            return `<td class="${cls}"><span class="${side}" aria-hidden="true">${PieceGlyphs[lower]}\uFE0E</span><span class="sr">${esc(said)}</span></td>`;
        });
        return `<tr><th scope="row">${r}</th>${cells.join('')}</tr>`;
    });
    const foot = `<tr><td></td>${[...files].map(f => `<th scope="col">${f}</th>`).join('')}</tr>`;
    const turn = 'black' === values.turn ? 'Black' : 'White';
    return `<table class="chessboard"><caption class="sr">The board, ${turn} to move${last ? `; the last move ${esc(last)}` : ''}</caption>${rows.join('')}${foot}</table>`;
}

//  A board's clocks, as they stood when the page was made
export function clocksLine(values: Record<string, number | boolean | string>, now: number): string {
    const said = clocksText(values, now);
    if (!said) {
        return '';
    }
    const tc = timeControlWords(values.timeControl);
    return `<p class="clocks">${esc(said)} <span class="dim">(${tc ? `${esc(tc)}; ` : ''}as of loading this page)</span></p>
`;
}

//  A game's moves, numbered, and a link to it as a PGN file
export function gameRecord(values: Record<string, number | boolean | string>, page: string): string {
    const moves = movesText(values);
    if (!moves) {
        return '';
    }
    const result = 'string' === typeof values.result ? ` ${values.result}` : '';
    const start =
        'string' === typeof values.from
            ? '<p class="dim">The record starts from a later position: its first moves are left out.</p>\n'
            : '';
    return `<h2>The moves</h2>
${start}<p class="moves">${esc(moves + result)}</p>
<p><a href="${esc(page)}/game.pgn" download>Download the game</a> (PGN, for chess programs)</p>
`;
}

//  A field's kind and limits, in words
function specWords(spec: ValueSpec): string {
    switch (spec.kind) {
        case 'number':
            return `a number, ${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}`;
        case 'label':
            return `text, at most ${spec.maxLength}`;
        case 'choice':
            return `one of ${spec.of.join(', ')}`;
        case 'boolean':
            return 'yes or no';
        case 'time': {
            const days = Math.round(spec.maxAgeMs / 86_400_000);
            return days >= 1
                ? `a time, at most ${days} day${1 === days ? '' : 's'} old`
                : `a time, at most ${Math.round(spec.maxAgeMs / 60_000)} minutes old`;
        }
    }
}

//  How a version differs from another, in words
const changesWords = (c: Comparison) =>
    `${c.compatible ? 'compatible' : 'breaking'}${c.changes.length ? `: ${c.changes.map(x => x.text).join('; ')}` : ''}`;

//  A board's own type, as its page shows it: what it is, its fields, and
//  where it comes from; the shared type it also shows as, the version it
//  follows and a newer one (build_board_types.md §8)
function typeSection(t: KeptType): string {
    const licence = t.licence.url
        ? `<a href="${esc(t.licence.url)}" rel="noopener nofollow ugc">${esc(t.licence.id)}</a>`
        : esc(t.licence.id);
    const fields = t.fields
        .map(f => `<tr><td><code>${esc(f.name)}</code></td><td>${esc(f.label)}</td><td>${esc(specWords(f.spec))}</td></tr>`)
        .join('\n');
    const showsAs = t.showsAs
        ? `<code>${esc(t.showsAs.type)}</code>: ${Object.entries(t.showsAs.fields)
              .map(([name, f]) => `${esc(name)} ${'from' in f ? `from ${esc(f.from)}` : `"${esc(f.is)}"`}`)
              .join(', ')}`
        : '';
    return `<h2>${esc(t.name)}, its type</h2>
${t.withdrawn ? '<p class="warn">Its author has withdrawn this type. Its objects keep working on the copy this hub keeps.</p>' : ''}
${
    t.newer
        ? `<p class="warn">A newer version of this type exists: version ${esc(t.newer.version)}, ${esc(changesWords(t.newer))}. Its objects move to it when their program names it.</p>`
        : ''
}
<p><strong>${esc(t.name)}</strong>: ${esc(t.description)}${t.credit.author ? `. By ${esc(t.credit.author)}` : ''}.</p>
<table>
<tr><th scope="col">Field</th><th scope="col">Label</th><th scope="col">Kind</th></tr>
${fields}
</table>
<table>
<tr><th scope="row">Version</th><td>${esc(t.version)}</td></tr>
${t.follows ? `<tr><th scope="row">Follows</th><td>version ${esc(t.follows.version)} (<code>${esc(t.follows.sha256.slice(0, 12))}</code>), ${esc(changesWords(t.follows))}</td></tr>` : ''}
${showsAs ? `<tr><th scope="row">Also shows as</th><td>${showsAs}</td></tr>` : ''}
<tr><th scope="row">Category</th><td>${esc(categoryShown(t.category))}</td></tr>
${t.tags.length ? `<tr><th scope="row">Tags</th><td>${t.tags.map(esc).join(', ')}</td></tr>` : ''}
<tr><th scope="row">File</th><td><code>${esc(t.sha256)}</code></td></tr>
<tr><th scope="row">Published by</th><td><code>${esc(t.did)}</code></td></tr>
<tr><th scope="row">Licence</th><td>${licence}</td></tr>
${t.basedOn ? `<tr><th scope="row">Based on</th><td><code>${esc(t.basedOn)}</code></td></tr>` : ''}
</table>
<p class="dim">A type of the system's own: this hub checks every value against it (a number in its range, text within its length, a choice from its words) before anyone sees it.</p>`;
}

export function objectPageBody(d: ObjectPageData): string {
    const { object: o, entity: e, program: p } = d;
    //  each of its types' values, the first's first (build_value_types.md
    //  §2.2), each under its type's name if it has more than one
    const more = e.more ?? {};
    const kinds = e.kinds?.length ? e.kinds : [e.kind];
    //  a board's own type (build_board_types.md): its fields' labels, in
    //  its order, and its specs
    const bt = d.type && kinds[0] === e.kind ? d.type : null;
    const boardOf = (type: string): KeptType | null => (type === kinds[0] ? bt : (d.others?.[type] ?? null));
    //  the shared types its board types show as, worked out by the hub: not
    //  shown again here, where the board type's own words are
    const declared = [p.values, ...p.moreValues];
    const visible = kinds.filter(k => declared.includes(k));
    const labelOf = (type: string, name: string) => boardOf(type)?.fields.find(f => f.name === name)?.label ?? name;
    const table = (type: string, values: [string, number | boolean | string][]) =>
        `<table>${values
            .map(([name, v]) => {
                const t = boardOf(type);
                return `<tr><th scope="row">${esc(labelOf(type, name))}</th><td>${esc(
                    valueText(name, v, type, t ? specsOf(t) : ValueTypes[type])
                )}</td></tr>`;
            })
            .join('')}</table>`;
    const order = (type: string, values: [string, number | boolean | string][]) => {
        const t = boardOf(type);
        return t ? t.fields.flatMap(f => values.filter(([name]) => name === f.name)) : values;
    };
    //  a game's record shows as its moves, below its board, not as a reading
    const shown = (type: string, name: string) =>
        !('chess' === type && ['history', 'from', 'whiteClock', 'blackClock', 'clockSince', 'timeControl'].includes(name));
    const tables = visible
        .map(type => ({
            type,
            values: order(
                type,
                Object.entries(type === kinds[0] ? e.values : (more[type] ?? {})).filter(([name]) =>
                    shown(type, name)
                )
            ),
        }))
        .filter(t => t.values.length);
    const reading = !tables.length
        ? '<p class="dim">No reading yet.</p>'
        : 1 === visible.length
          ? table(tables[0]!.type, tables[0]!.values)
          : tables
                .map(t => {
                    const b = boardOf(t.type);
                    return `<h3>${b ? esc(b.name) : `<code>${esc(t.type)}</code>`}</h3>\n${table(t.type, t.values)}`;
                })
                .join('\n');
    //  each with its category (build_value_types.md §5.1), unless other
    const named = (k: string) => {
        const c = categoryOf(k);
        return `<code>${esc(k)}</code>${'other' === c ? '' : ` (category: ${esc(c)})`}`;
    };
    const boards = visible.map(boardOf).filter((t): t is KeptType => !!t);
    const shared = visible.filter(k => !boardOf(k));
    const own = (t: KeptType) =>
        `<strong>${esc(t.name)}</strong>, version ${esc(t.version)}${
            'other' === categoryShown(t.category) ? '' : ` (category: ${esc(categoryShown(t.category))})`
        }`;
    const sharedWords = (lead: string) =>
        shared.length ? `${lead}shared type${shared.length > 1 ? 's' : ''} ${shared.map(named).join(', ')}` : '';
    const showsAs = [...new Set(boards.map(t => t.showsAs?.type).filter((k): k is string => !!k))];
    const typeWords =
        (boards.length
            ? `of its system's own type${boards.length > 1 ? 's' : ''} ${boards.map(own).join(' and ')}${sharedWords(', and the ')}`
            : sharedWords('of the ')) +
        (showsAs.length ? `, also shown as ${showsAs.map(k => `<code>${esc(k)}</code>`).join(', ')}` : '');
    const when = e.updatedAt
        ? `Updated ${esc(e.updatedAt.replace('T', ' ').replace(/\.\d+Z$/, ''))} UTC${e.stale ? ', and not since: it is stale' : ''}.`
        : 'Not updated yet.';
    const credit = e.look.credit.length
        ? `<p>${e.look.credit.map(c => `<a href="${esc(c.url)}" rel="noopener nofollow ugc">${esc(c.text)}</a>`).join(' · ')}</p>`
        : '';
    const reaches = p.fetch.map(
        host => `${esc(host)}${d.hubSites.includes(host) ? '' : ' (not allowed by this hub)'}`
    );
    const status = d.status;
    const log =
        status && (status.lastError || status.log.length)
            ? `<h2>How it ran last</h2>
${status.lastError ? `<p class="error">${esc(status.lastError)}</p>` : ''}
${status.log.length ? `<pre class="pre">${esc(status.log.join('\n'))}</pre>` : ''}
<p class="dim">${esc(status.fuel.toLocaleString('en'))} fuel.</p>`
            : '';
    const licence = p.licence.url
        ? `<a href="${esc(p.licence.url)}" rel="noopener nofollow ugc">${esc(p.licence.id)}</a>`
        : esc(p.licence.id);
    const chess = kinds.includes('chess') ? ('chess' === kinds[0] ? e.values : (more.chess ?? {})) : null;
    const board = chess
        ? chessBoard(chess) +
          clocksLine(chess, d.now ?? Date.now()) +
          gameRecord(chess, `/objects/${o.bbs}/${encodeURIComponent(o.rkey)}`)
        : '';
    return `<p>A live object of ${esc(d.from)}'s, ${typeWords}.</p>
${board}${reading}
<p class="dim">${when} ${false !== d.timed ? `It updates every ${esc(Math.round(o.interval / 60))} minutes.` : 'It changes when someone uses it.'}</p>
${credit}
${actionsSection(d)}
${boards.map(typeSection).join('\n')}
<h2>Its program</h2>
<p><strong>${esc(p.name)}</strong>: ${esc(p.description.short)}${p.credit.author ? `. By ${esc(p.credit.author)}` : ''}.</p>
<table>
<tr><th scope="row">Module</th><td><code>${esc(p.sha256)}</code></td></tr>
<tr><th scope="row">Published by</th><td><code>${esc(p.did)}</code></td></tr>
<tr><th scope="row">Licence</th><td>${licence}</td></tr>
<tr><th scope="row">Reaches</th><td>${reaches.join('<br>') || 'nothing'}</td></tr>
<tr><th scope="row">Its input here</th><td><code>${esc(JSON.stringify(o.input))}</code></td></tr>
<tr><th scope="row">The record</th><td><code>${esc(e.record)}</code></td></tr>
</table>
<p class="dim">This hub runs only programs its admin has checked, by their hash, each step within limits on its computing, memory and time, and reaching only sites both the program and the hub allow.</p>
${log}
<h2>Its source</h2>
${checkLine(d.check)}
${
    d.sources && d.sources.length
        ? d.sources
              .map(
                  s =>
                      `${d.sources!.length > 1 ? `<h3><code>${esc(s.name)}</code></h3>\n` : ''}<pre class="pre" style="font: 13px/1.4 ui-monospace, Consolas, monospace; overflow-x: auto;">${esc(s.text)}</pre>`
              )
              .join('\n')
        : '<p class="dim">Not available.</p>'
}
<p><a href="/space/map">The map</a></p>`;
}
