//  Reading a feed (build_resource_nodes_2.md, decision 2): RSS 2.0 or Atom,
//  kept as plain fields only (its title, and each item's title, link and
//  date), each cut to a limit; nothing else of the feed (no HTML, no
//  scripts, no pictures) goes any further. A small reader of its own: a
//  feed's few elements need no XML library, and what it can't read is left
//  out, never guessed at.

export const MaxItems = 20;
//  and the most read of one, or of what comes before them
const MaxItemText = 64 * 1024;
export const MaxTitle = 200;
export const MaxLink = 600;

export interface FeedItem {
    title: string;
    link: string | null;
    //  ISO 8601, when the feed gives a date that reads as one
    date: string | null;
}

export interface Feed {
    title: string;
    items: FeedItem[];
}

export class FeedError extends Error {}

//  Character references and the five named entities XML has
function decode(text: string): string {
    return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (_, ref: string) => {
        if ('amp' === ref) return '&';
        if ('lt' === ref) return '<';
        if ('gt' === ref) return '>';
        if ('quot' === ref) return '"';
        if ('apos' === ref) return "'";
        const code = ref.startsWith('#x') ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    });
}

//  An element's text: CDATA as it is, the rest decoded, any markup inside
//  (an HTML title, escaped or not) taken out, and spaces collapsed
function textOf(given: string, max: number): string {
    //  no title is longer: taking tags out of a long run of < took minutes
    const inner = given.slice(0, 8192);
    let out = '';
    const re = /<!\[CDATA\[([^]*?)\]\]>/g;
    let at = 0;
    for (let m = re.exec(inner); m; m = re.exec(inner)) {
        out += decode(inner.slice(at, m.index)) + m[1];
        at = m.index + m[0].length;
    }
    out += decode(inner.slice(at));
    const plain = out
        .replace(/<[^>]*>/g, ' ')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return Array.from(plain).slice(0, max).join('');
}

//  The first element called |name| (any prefix) in |xml|, its inside
function element(xml: string, name: string): string | null {
    //  not a self-closing one (an RSS item's <atom:link ... /> is no <link>);
    //  its end looked for once, so that openings never closed take no time
    const open = new RegExp(`<(?:[A-Za-z0-9_-]{1,40}:)?${name}(?:\\s[^<>]*)?(?<!/)>`).exec(xml);
    if (!open) {
        return null;
    }
    const rest = xml.slice(open.index + open[0].length);
    const end = new RegExp(`</(?:[A-Za-z0-9_-]{1,40}:)?${name}\\s{0,20}>`).exec(rest);
    return end ? rest.slice(0, end.index) : null;
}

//  Each element called |name|, its whole text
function elements(xml: string, name: string): string[] {
    //  (each looked for from the last one's end, and none past one never
    //  closed: a hostile feed made of openings took minutes; nor more of one
    //  than any real one is)
    const out: string[] = [];
    for (let at = 0; out.length < MaxItems; ) {
        const from = xml.indexOf(`<${name}`, at);
        const to = from < 0 ? -1 : xml.indexOf(`</${name}`, from);
        if (to < 0) {
            break;
        }
        at = to + name.length + 2;
        if (/[\s>]/.test(xml[from + name.length + 1] ?? '')) {
            out.push(xml.slice(from, Math.min(to, from + MaxItemText)) + `</${name}>`);
        }
    }
    return out;
}

function linkOf(raw: string | null, base: string): string | null {
    if (!raw) {
        return null;
    }
    try {
        const url = new URL(decode(raw.trim()), base);
        return ('https:' === url.protocol || 'http:' === url.protocol) && !url.username && !url.password && url.href.length <= MaxLink
            ? url.href
            : null;
    } catch {
        return null;
    }
}

function dateOf(raw: string | null): string | null {
    if (!raw) {
        return null;
    }
    const at = Date.parse(textOf(raw, 64));
    return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

//  |text| read as a feed fetched from |url| (for links relative to it)
export function parseFeed(text: string, url: string): Feed {
    //  no DOCTYPE, so no entities of a feed's own to expand
    if (/<!DOCTYPE/i.test(text)) {
        throw new FeedError('a feed with a DOCTYPE');
    }
    const atom = /<feed[\s>]/.test(text);
    const rss = /<rss[\s>]/.test(text) || /<rdf:RDF[\s>]/.test(text);
    if (!atom && !rss) {
        throw new FeedError("not an RSS or Atom feed");
    }
    if (atom) {
        const head = (text.split(/<entry[\s>]/, 1)[0] ?? '').slice(0, MaxItemText);
        const items = elements(text, 'entry')
            .slice(0, MaxItems)
            .map(entry => {
                const links = [...entry.matchAll(/<link\b([^>]*)\/?>/g)].map(m => m[1]!);
                const alternate =
                    links.find(a => /rel\s*=\s*["']alternate["']/.test(a)) ?? links.find(a => !/rel\s*=/.test(a)) ?? links[0];
                const href = alternate ? /href\s*=\s*["']([^"']*)["']/.exec(alternate)?.[1] ?? null : null;
                return {
                    title: textOf(element(entry, 'title') ?? '', MaxTitle) || '(untitled)',
                    link: linkOf(href, url),
                    date: dateOf(element(entry, 'updated') ?? element(entry, 'published')),
                };
            });
        return { title: textOf(element(head, 'title') ?? '', MaxTitle), items };
    }
    const channel = element(text, 'channel') ?? text;
    const head = (channel.split(/<item[\s>]/, 1)[0] ?? '').slice(0, MaxItemText);
    const items = elements(text, 'item')
        .slice(0, MaxItems)
        .map(item => ({
            title: textOf(element(item, 'title') ?? '', MaxTitle) || '(untitled)',
            link: linkOf(textOf(element(item, 'link') ?? '', MaxLink) || null, url),
            date: dateOf(element(item, 'pubDate') ?? element(item, 'date')),
        }));
    return { title: textOf(element(head, 'title') ?? '', MaxTitle), items };
}
