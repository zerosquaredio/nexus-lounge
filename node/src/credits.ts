//  Credits as people write them down: a licence's short name, and the table
//  of a CREDITS.md. Used by the node (about.ts) and by the hub's model
//  search (looks/tools/find_models.ts).

//  A licence's short name, as SPDX writes it, from however it was written:
//  "CC Attribution", "[CC BY 4.0](...)", "CC-BY-4.0". Where more than one is
//  named (parts of a model, or a remark on another), the strictest, so that
//  a search for free ones never shows one that isn't
export function licenceName(written: string): string {
    const s = written.replace(/\]\([^)]*\)/g, ']').replace(/[[\]*]/g, '');
    const gpl = /GPL[\s-]*v?([\d.]+)?/i.exec(s);
    if (gpl) {
        return `GPL${gpl[1] ? '-' + gpl[1] : ''}`;
    }
    if (/CC[\s-]?BY|CC Attribution|Creative Commons Attribution/i.test(s)) {
        const kinds: [string, RegExp][] = [['NC', /\bNC\b|Non-?Commercial/i], ['SA', /\bSA\b|Share-?Alike/i], ['ND', /\bND\b|No-?Deriv/i]];
        return ['CC-BY', ...kinds.filter(([, re]) => re.test(s)).map(([k]) => k)].join('-');
    }
    return /CC[\s-]?0|public domain/i.test(s) ? 'CC0' : s.trim().slice(0, 40);
}

//  |v| as a link to put before people: https alone (Creative Commons' own
//  written http is the same page), with nobody's name or password in it
export function webLink(v: unknown): string {
    if ('string' !== typeof v || v.length > 500) {
        return '';
    }
    try {
        const u = new URL(v.trim().replace(/^http:(?=\/\/(www\.)?creativecommons\.org\/)/i, 'https:'));
        return 'https:' === u.protocol && !u.username && !u.password && u.href.length <= 500 ? u.href : '';
    } catch {
        return '';
    }
}

//  Where the licence |written| is to be read: the link given with it, or
//  Creative Commons' own page where it says which version. Only the link of
//  the licence that counts (licenceName), where more than one is named
export function licenceLink(written: string): string {
    const name = licenceName(written);
    const links = [...written.matchAll(/\[([^\]]*)\]\(([^)\s]*)\)/g)];
    if (links.length) {
        return webLink(links.find(m => licenceName(m[1]!) === name)?.[2]);
    }
    const bare = written.match(/https?:\/\/[^\s)|]+/g) ?? [];
    if (bare.length) {
        return 1 === bare.length ? webLink(bare[0]) : '';
    }
    if ('CC0' === name) {
        return 'https://creativecommons.org/publicdomain/zero/1.0/';
    }
    const versions = [...new Set([...written.matchAll(/\b([1-4]\.0)\b/g)].map(m => m[1]!))];
    return /^CC-BY(-NC)?(-SA|-ND)?$/.test(name) && 1 === versions.length ? `https://creativecommons.org/licenses/${name.slice(3).toLowerCase()}/${versions[0]}/` : '';
}

//  |cell| as it reads, without Markdown's marks: a link as its words, and
//  with |links| its address after them
const plain = (cell: string, links = false): string =>
    cell
        .replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, (_, words: string, url: string) => (links && words !== url ? `${words} (${url})` : words))
        .replace(/\*\*|`/g, '')
        .replace(/\\([\\|*_`[\]])/g, '$1');

const link = (cell: string): { text: string; url: string } => {
    const m = /\[([^\]]*)\]\(([^)]*)\)/.exec(cell);
    return m ? { text: plain(m[1]!), url: m[2]! } : { text: plain(cell), url: '' };
};

//  The works a file is made from, each by name with its link, where there's
//  more than one: written so they're kept as words with the rest, and read
//  back (worksIn)
export interface Work {
    title: string;
    url: string;
}
const MaxWorks = 10;
export function worksIn(written: string): Work[] {
    const out = [...written.matchAll(/\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)/g)].map(m => ({ title: plain(m[1]!).trim().slice(0, 120), url: webLink(m[2]) })).filter(w => w.title && w.url);
    return out.length > 1 ? out.slice(0, MaxWorks) : [];
}
const worksWritten = (cell: string): string =>
    worksIn(cell)
        .map(w => `[${w.title.replace(/[\\[\]]/g, '\\$&')}](${w.url.replace(/\)/g, '%29')})`)
        .join(' ');

export interface Credited {
    //  the file's name, beside the CREDITS.md
    name: string;
    title: string;
    words: string;
    //  what it is, in a sentence or two
    description: string;
    by: string;
    licence: string;
    //  where its licence is to be read, and the work itself
    licenceUrl: string;
    url: string;
    //  every work it's made from, as worksIn reads them; '' for one alone
    works: string;
    //  what was changed in it
    changes: string;
}

//  What a CREDITS.md says of its whole folder: a paragraph that begins
//  "Description:", before its table. Named so, as these files mostly begin
//  with how to credit what's in them
export function readFolderWords(written: string): string {
    const m = /^(?:\*\*)?Description:(?:\*\*)?[ \t]*(.*(?:\r?\n(?!\s*$|\||#).+)*)/im.exec(written.split(/^\|/m)[0]!);
    return m ? plain(m[1]!, true).replace(/\s+/g, ' ').trim() : '';
}

//  The files of a CREDITS.md's table, of any kind, by its headings
export function readCredits(written: string): Credited[] {
    const out: Credited[] = [];
    let heads: string[] | null = null;
    //  one credit for the whole file ("Credit: **Maker, Work, CC BY 4.0**"),
    //  where its table has no column for it
    let whole = '';
    for (const line of written.split(/\r?\n/)) {
        whole = /^Credit:\s*(.+)/.exec(line)?.[1]?.replace(/\*/g, '') ?? whole;
        if (!line.startsWith('|')) {
            heads = null;
            continue;
        }
        const cells = line.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map(c => c.trim());
        if (!heads) {
            heads = cells.map(c => c.toLowerCase());
            continue;
        }
        if (cells.every(c => /^:?-+:?$/.test(c))) {
            continue;
        }
        const cell = (name: string): string => cells[heads!.indexOf(name)] ?? '';
        const work = link(cell('work'));
        for (const name of cell('file').replace(/`/g, '').split(/,\s*|<br>/).filter(Boolean)) {
            out.push({ name, title: work.text || name, words: [plain(cell('clips')), plain(cell('changes'), true)].filter(Boolean).join('; '), description: plain(cell('description'), true), by: link(cell('maker')).text || whole.split(',')[0]!, licence: licenceName(cell('licence') || whole), licenceUrl: licenceLink(cell('licence') || whole), url: work.url, works: worksWritten(cell('work')), changes: plain(cell('changes'), true) });
        }
    }
    return out;
}
