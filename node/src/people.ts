//  Whom a folder is shared with, as its owner writes them: a DID, or a
//  handle (ana.example), whose DID its own domain says, in DNS or at
//  /.well-known/atproto-did (atproto's handle resolution). Only that domain
//  is asked. The DID is what's kept, so a handle given up later and taken by
//  someone else shares nothing with them.

import { Resolver } from 'node:dns/promises';
import { DidRe } from './config.ts';
import { fetchListed, httpsGet, type Getter } from './net.ts';
import { run, type Run } from './secrets.ts';

const HandleRe = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

export class PersonError extends Error {}

export interface Person {
    did: string;
    //  as given, to show; only the DID counts
    handle?: string;
}

export type TxtLookup = (name: string) => Promise<string[][]>;

//  Node asks the DNS servers itself for such records, which some Windows
//  machines' set-ups don't let it do though Windows can: Windows is asked
//  there, the name passed on stdin
const WindowsTxt =
    "$ErrorActionPreference='Stop';$n=[Console]::In.ReadToEnd().Trim();" +
    "Resolve-DnsName -Name $n -Type TXT -QuickTimeout | Where-Object { $_.Type -eq 'TXT' } | ForEach-Object { $_.Strings -join '' }";

export async function systemTxt(
    name: string,
    opts: { node?: TxtLookup; exec?: Run; platform?: NodeJS.Platform } = {}
): Promise<string[][]> {
    try {
        return await (opts.node ?? (n => new Resolver({ timeout: 3000, tries: 1 }).resolveTxt(n)))(name);
    } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        //  (told there's no such record: that's the answer)
        if ('win32' !== (opts.platform ?? process.platform) || 'ENOTFOUND' === code || 'ENODATA' === code) {
            throw e;
        }
    }
    const r = await (opts.exec ?? run)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WindowsTxt], name);
    return r.stdout.split(/\r?\n/).filter(Boolean).map(line => [line]);
}

export async function findPerson(given: string, opts: { get?: Getter; txt?: TxtLookup } = {}): Promise<Person> {
    const said = given.trim().replace(/^@/, '');
    if (DidRe.test(said)) {
        return { did: said };
    }
    const handle = said.toLowerCase();
    if (!HandleRe.test(handle)) {
        throw new PersonError(`“${given.trim().slice(0, 80)}” isn't a handle (ana.example) or a DID (did:plc:…)`);
    }
    const inDns = (opts.txt ?? (n => systemTxt(n)))(`_atproto.${handle}`).then(
        records => {
            const dids = [...new Set(records.map(r => r.join('')).filter(r => r.startsWith('did=')).map(r => r.slice(4)))];
            return 1 === dids.length ? dids[0]! : null;
        },
        () => null
    );
    const onSite = fetchListed(`https://${handle}/.well-known/atproto-did`, new Set([handle]), { maxBytes: 2048, timeoutMs: 5000 }, opts.get ?? httpsGet).then(
        r => r.body.toString('utf8').trim(),
        () => null
    );
    const did = (await inDns) ?? (await onSite);
    if (!did || !DidRe.test(did)) {
        throw new PersonError(`couldn't find who ${handle} is`);
    }
    return { did, handle };
}
