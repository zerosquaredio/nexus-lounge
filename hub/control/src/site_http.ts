//  What the site's parts share about a request: its cookies, who it came
//  from, its body read within limits; the fonts and small files the site
//  sends itself; and the limits it goes by.

import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { HubError } from './errors.ts';
import { ipv6Groups } from './net.ts';

//  The session's cookie. Over https its name says __Host-, which browsers
//  let only this very site set, for all of it: a board's page, at a name
//  under the hub's, could plant a plain one (2026-12-24). cookies() gives
//  it as Cookie either way, and a plain one isn't believed there
export const Cookie = 'hub_session';
//  what a browser keeps from starting to sign in until it is back
export const BeganCookie = 'hub_signin';
export const BeganSeconds = 60 * 60;
export const HostPrefix = '__Host-';
//  the IBM VGA font (VileR's, CC BY-SA 4.0), served beside the art
export const VgaFont = (() => {
    try {
        return readFileSync(new URL('../fonts/WebPlus_IBM_VGA_8x16.woff', import.meta.url));
    } catch {
        return null;
    }
})();
//  Atkinson Hyperlegible (the Braille Institute's, SIL OFL 1.1), served for
//  the themes that use it
export const AtkinsonFonts = (() => {
    try {
        return {
            regular: readFileSync(new URL('../fonts/AtkinsonHyperlegible-Regular.ttf', import.meta.url)),
            bold: readFileSync(new URL('../fonts/AtkinsonHyperlegible-Bold.ttf', import.meta.url)),
        };
    } catch {
        return null;
    }
})();
//  the theme editor's script (web/theme_edit.js)
export const ThemeScript = (() => {
    try {
        return readFileSync(new URL('../web/theme_edit.js', import.meta.url));
    } catch {
        return null;
    }
})();
export const MaxForm = 8 * 1024;
//  a line said aloud, in characters: about 15 seconds of speech, and under
//  chat's own 400 bytes for most languages
export const MaxSpokenLine = 300;
//  typed lines kept for the listening page (build_voice.md §2e): how many,
//  how long, how old a line it still speaks, and how many at an ask
export const MaxSaidKept = 200;
export const SaidKeptMs = 60_000;
export const SaidFreshMs = 20_000;
export const MaxSaidSent = 4;
//  who left lately, for the Everyone page: for how long, and how many
export const LeftLatelyMs = 60 * 60 * 1000;
export const MaxLeftLately = 300;
//  the most places Your places shows
export const MaxPlacesShown = 300;
export const MaxSpokenBytes = 400;
//  how many people near one the listening page is told of (it plays the
//  nearest eight)
export const MaxNear = 50;
//  a presence report of the most members allowed fits easily
export const MaxReport = 512 * 1024;
export const HandleRe = /^@?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i;

export function cookies(req: IncomingMessage): Record<string, string> {
    const out: Record<string, string> = {};
    //  over https (the edge says so), only the names no other site can set
    const hostOnly = 'https' === String(req.headers['x-forwarded-proto'] ?? '').split(',').pop()?.trim();
    for (const part of (req.headers.cookie ?? '').split(';')) {
        const at = part.indexOf('=');
        if (at > 0) {
            const name = part.slice(0, at).trim();
            const value = part.slice(at + 1).trim();
            if (Cookie === name || BeganCookie === name) {
                if (!hostOnly) {
                    out[name] = value;
                }
            } else if (HostPrefix + Cookie === name || HostPrefix + BeganCookie === name) {
                out[name.slice(HostPrefix.length)] = value;
            } else {
                out[name] = value;
            }
        }
    }
    return out;
}

//  The visitor's address: behind the edge (on this machine), the one it
//  sets; the edge replaces anything the visitor sent
export function clientAddress(req: IncomingMessage): string {
    const peer = req.socket.remoteAddress ?? '';
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .pop()
        ?.trim();
    return ('127.0.0.1' === peer || '::1' === peer || '::ffff:127.0.0.1' === peer) && forwarded
        ? forwarded
        : peer;
}

//  An address as limits count it: an IPv6 one by its /64, which one home or
//  server has all of
export function countedAddress(req: IncomingMessage): string {
    const address = clientAddress(req);
    //  (an IPv4 one written as IPv6 is by itself, as it is)
    const groups = /^::ffff:/i.test(address) ? null : ipv6Groups(address);
    return groups ? groups.slice(0, 4).map(g => g.toString(16)).join(':') + '::/64' : address;
}

//  A request's body as bytes, refused past |max| in |words|
export function readBytes(req: IncomingMessage, max: number, words: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > max) {
                reject(new HubError('too-large', words));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

//  a file sent as the body
export const readRaw = (req: IncomingMessage, max: number): Promise<Buffer> =>
    readBytes(req, max, `That file is larger than ${Math.round(max / 1024 / 1024)} MB, the most the hub takes.`);

//  Builders' own looks (build_looks_content.md decision 5): where they're
//  sent, the page for them, and the licences an uploader may say
export const LibraryUploadPath = '/space/library/upload';
//  a thing's model taken away, brought back, and one's node's to choose from
export const ModelOutPath = '/space/model/out/';
export const ModelBackPath = '/space/model/back';
//  (and what it's to be saved by, as its link says)
export const ModelSavePath = '/space/model/save/';
//  a model's texture taken, for the paint gun
export const TexturePath = '/space/texture';
export const OwnModelsPath = '/space/model/mine';
export const LibraryPath = '/space/library';
export const LibraryActPath = '/space/library/act';
export const UploadLicences: [string, string][] = [
    ['CC0-1.0', 'CC0: no rights kept'],
    ['CC-BY-4.0', 'CC BY 4.0: credit kept'],
    ['CC-BY-SA-4.0', 'CC BY-SA 4.0: credit kept, shared alike'],
    ['hub-only', 'all rights kept; shown on this hub only'],
];

//  a form or a call's JSON
export const readBody = async (req: IncomingMessage, max: number): Promise<string> =>
    (await readBytes(req, max, 'That form was too large.')).toString('utf8');

export async function readForm(req: IncomingMessage, most = MaxForm): Promise<URLSearchParams> {
    return new URLSearchParams(await readBody(req, most));
}
