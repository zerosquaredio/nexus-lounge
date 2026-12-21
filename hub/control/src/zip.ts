//  A small ZIP writer (deflate, no folders, no encryption): enough for a
//  person's download of what the hub holds about them (your_data.ts), so no
//  dependency for it. Names are kept to plain ASCII paths. And a reader, for
//  a view's package from someone's own device (view_packages.ts): stored or
//  deflated files only, held to limits as it reads.

import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ZipEntry {
    name: string;
    data: Buffer | string;
}

//  DOS time and date for |at|
function dosTime(at: Date): { time: number; date: number } {
    return {
        time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
        date: ((Math.max(1980, at.getUTCFullYear()) - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
    };
}

export function zip(entries: ZipEntry[], at = new Date()): Buffer {
    const { time, date } = dosTime(at);
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const e of entries) {
        if (!/^[A-Za-z0-9._-][A-Za-z0-9._/-]{0,199}$/.test(e.name) || e.name.includes('..')) {
            throw new Error(`not a plain file name: ${e.name}`);
        }
        const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
        const packed = deflateRawSync(raw);
        const name = Buffer.from(e.name, 'ascii');
        const crc = crc32(raw) >>> 0;
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0, 6);
        local.writeUInt16LE(8, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(packed.length, 18);
        local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        locals.push(local, name, packed);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0, 8);
        central.writeUInt16LE(8, 10);
        central.writeUInt16LE(time, 12);
        central.writeUInt16LE(date, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(packed.length, 20);
        central.writeUInt32LE(raw.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, name);
        offset += local.length + name.length + packed.length;
    }
    const dir = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, dir, end]);
}

//  A ZIP's files, read from its central directory: each plain path (folders
//  left out) and its bytes, checked against its CRC. Refused, with the
//  reason: one that isn't a ZIP, is encrypted or uses another compression,
//  has a name that isn't a plain path (no "..", no leading "/", no "\\"),
//  names a file twice, or would unpack to more than |most| bytes or |files|
//  files (checked before each is inflated, and as it is)
export function unzip(body: Buffer, most: number, files: number): Map<string, Buffer> {
    const fail = (why: string): never => {
        throw new Error(why);
    };
    //  the end of central directory record, in the last 64 KB
    let end = -1;
    for (let i = body.length - 22; i >= Math.max(0, body.length - 65557); i--) {
        if (0x06054b50 === body.readUInt32LE(i)) {
            end = i;
            break;
        }
    }
    if (end < 0) {
        fail('not a ZIP file');
    }
    const count = body.readUInt16LE(end + 10);
    let at = body.readUInt32LE(end + 16);
    if (count > files) {
        fail(`more than ${files} files`);
    }
    const out = new Map<string, Buffer>();
    let total = 0;
    for (let n = 0; n < count; n++) {
        if (at + 46 > body.length || 0x02014b50 !== body.readUInt32LE(at)) {
            fail('its list of files is broken');
        }
        const flags = body.readUInt16LE(at + 8);
        const method = body.readUInt16LE(at + 10);
        const crc = body.readUInt32LE(at + 16);
        const packedSize = body.readUInt32LE(at + 20);
        const size = body.readUInt32LE(at + 24);
        const nameLength = body.readUInt16LE(at + 28);
        const extraLength = body.readUInt16LE(at + 30);
        const commentLength = body.readUInt16LE(at + 32);
        const local = body.readUInt32LE(at + 42);
        const name = body.toString('utf8', at + 46, at + 46 + nameLength);
        at += 46 + nameLength + extraLength + commentLength;
        if (name.endsWith('/')) {
            continue;
        }
        if (flags & 1) {
            fail(`${name} is encrypted`);
        }
        if (0 !== method && 8 !== method) {
            fail(`${name} uses a compression this hub doesn't read`);
        }
        if (!/^[A-Za-z0-9._-][A-Za-z0-9 ._/-]{0,199}$/.test(name) || name.split('/').some(p => '' === p || '.' === p || '..' === p)) {
            fail(`not a plain file name: ${name.slice(0, 80)}`);
        }
        if (out.has(name)) {
            fail(`${name} twice`);
        }
        total += size;
        if (size > most || total > most) {
            fail(`more than ${most} bytes unpacked`);
        }
        if (local + 30 > body.length || 0x04034b50 !== body.readUInt32LE(local)) {
            fail(`${name}'s entry is broken`);
        }
        const start = local + 30 + body.readUInt16LE(local + 26) + body.readUInt16LE(local + 28);
        const packed = body.subarray(start, start + packedSize);
        if (packed.length !== packedSize) {
            fail(`${name} is cut short`);
        }
        const data = 0 === method ? Buffer.from(packed) : inflateRawSync(packed, { maxOutputLength: Math.max(1, size) });
        if (data.length !== size || crc32(data) !== crc) {
            fail(`${name} doesn't unpack as its list says`);
        }
        out.set(name, data);
    }
    return out;
}
