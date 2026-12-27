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

const link = (cell: string): { text: string; url: string } => {
    const m = /\[([^\]]*)\]\(([^)]*)\)/.exec(cell);
    return m ? { text: m[1]!, url: m[2]! } : { text: cell, url: '' };
};

export interface Credited {
    //  the file's name, beside the CREDITS.md
    name: string;
    title: string;
    words: string;
    //  what it is, in a sentence or two
    description: string;
    by: string;
    licence: string;
    url: string;
}

//  What a CREDITS.md says of its whole folder: a paragraph that begins
//  "Description:", before its table. Named so, as these files mostly begin
//  with how to credit what's in them
export function readFolderWords(written: string): string {
    const m = /^(?:\*\*)?Description:(?:\*\*)?[ \t]*(.*(?:\r?\n(?!\s*$|\||#).+)*)/im.exec(written.split(/^\|/m)[0]!);
    return m ? m[1]!.replace(/\s+/g, ' ').trim() : '';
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
            out.push({ name, title: work.text || name, words: [cell('clips'), cell('changes')].filter(Boolean).join('; '), description: cell('description'), by: link(cell('maker')).text || whole.split(',')[0]!, licence: licenceName(cell('licence') || whole), url: work.url });
        }
    }
    return out;
}
