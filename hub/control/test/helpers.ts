import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';

export const SysopDid = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
export const OtherSysopDid = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
export const BbsDid = 'did:plc:cccccccccccccccccccccccc';

export function testConfig() {
    return makeConfig({ domain: 'hub.test', database: ':memory:' });
}

//  A config on the draft record names and shapes (record_names.md), for
//  tests whose records are written in them; the default is the final names
export function draftConfig(given: Parameters<typeof makeConfig>[0] = {}) {
    const g = (given ?? {}) as Record<string, unknown>;
    const directory = (g.directory ?? {}) as Record<string, unknown>;
    return makeConfig({ ...g, directory: { nsidPrefix: 'nexus.cyberspace.dev', ...directory } } as Parameters<typeof makeConfig>[0]);
}

export function testRegistry(now?: () => Date): Registry {
    const config = testConfig();
    return new Registry(':memory:', { ...config.registration, now });
}

//  A made-up PSF2 font, 8 by 16, written into dir: the full block (219) all
//  set, everything else empty but for its top row
export function testFont(dir: string): string {
    const header = Buffer.alloc(32);
    header.writeUInt32LE(0x864ab572, 0);
    header.writeUInt32LE(32, 8);
    header.writeUInt32LE(256, 16);
    header.writeUInt32LE(16, 20);
    header.writeUInt32LE(16, 24);
    header.writeUInt32LE(8, 28);
    const glyphs = Buffer.alloc(256 * 16);
    glyphs.fill(0xff, 219 * 16, 220 * 16);
    for (let g = 0; g < 256; g++) {
        if (32 !== g && 219 !== g) {
            glyphs[g * 16] = 0xff;
        }
    }
    const path = join(dir, 'font.psf');
    writeFileSync(path, Buffer.concat([header, glyphs]));
    return path;
}

//  A board's call by its XRPC name (build_versioned_interfaces.md: the old
//  /api/bbs/ paths went in step 5), its query kept; and the header a board
//  sends with every call
export function boardPath(path: string): string {
    const [p, query] = path.split('?');
    const names: Record<string, string> = {
        '/api/bbs/presence': 'reportPresence',
        '/api/bbs/signon': 'signOn',
        '/api/bbs/chat/token': 'getChatTicket',
        '/api/bbs/chat/people': 'listChatPeople',
        '/api/bbs/mutes': 'listMutes',
        '/api/bbs/mute': 'mute',
        '/api/bbs/report': 'report',
        '/api/bbs/voice': 'setVoice',
        '/api/bbs/roomsound': 'setRoomSound',
        '/api/bbs/moderate': 'moderate',
    };
    const name = names[p ?? ''];
    return name ? `/xrpc/nexus.cyberspace.board.${name}${undefined === query ? '' : `?${query}`}` : path;
}
export const BoardHeader = { 'Cyberspace-Protocol': 'board=1.0, space=1.0' };
