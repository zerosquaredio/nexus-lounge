//  The most of each kind of file the hub opens from a resource node, set by
//  the hub's admin with `hubctl node limits` or on the admin page, both
//  through setNodeLimits (build_resource_nodes_2.md, 2b, decision 9;
//  build_admin_page.md, decision 6), kept in the registry's settings and
//  logged; the hub's defaults otherwise. The hub tells
//  each node its limits when it reads the node's list, so the node fetches
//  nothing larger from the owner's accounts.

import { MaxAnsiBytes } from './ansi.ts';
import { MaxImageBytes, MaxTextBytes } from './assets.ts';
import { HubError } from './errors.ts';
import { Moderation } from './moderation.ts';
import type { Registry } from './registry.ts';
import { VoiceFileBytes } from './voice_files.ts';

//  (audio: a station's own tracks, Ogg; resource_node.md §1.2; voice: a
//  Kokoro voice file, voice_files.ts, always its one size, so not the
//  admin's to set and not among LimitForms)
export type NodeLimitForm = 'image' | 'text' | 'ansi' | 'model' | 'audio' | 'voice';
export type NodeLimits = Record<NodeLimitForm, number>;

export const LimitForms: readonly NodeLimitForm[] = ['image', 'text', 'ansi', 'model', 'audio'];

export const DefaultLimits: Readonly<NodeLimits> = {
    image: MaxImageBytes,
    text: MaxTextBytes,
    ansi: MaxAnsiBytes,
    //  as a board's models and a look uploaded (from 8 MB, 2026-12-18)
    model: 32 * 1024 * 1024,
    audio: 16 * 1024 * 1024,
    voice: VoiceFileBytes,
};

//  The most an admin may set: what the hub can open in memory at once
export const CeilingLimits: Readonly<NodeLimits> = {
    image: 16 * 1024 * 1024,
    text: 4 * 1024 * 1024,
    ansi: 1024 * 1024,
    model: 64 * 1024 * 1024,
    audio: 64 * 1024 * 1024,
    voice: VoiceFileBytes,
};
export const FloorBytes = 1024;

const SettingKey = 'nodes.limits';

//  The limits in force: the admin's, each within its floor and ceiling,
//  or the defaults
export function nodeLimits(registry: Registry): NodeLimits {
    const out: NodeLimits = { ...DefaultLimits };
    const raw = registry.setting(SettingKey);
    if (!raw) {
        return out;
    }
    let set: Record<string, unknown>;
    try {
        set = JSON.parse(raw) as Record<string, unknown>;
    } catch {
        return out;
    }
    for (const form of LimitForms) {
        const v = set[form];
        if (Number.isSafeInteger(v) && (v as number) >= FloorBytes && (v as number) <= CeilingLimits[form]) {
            out[form] = v as number;
        }
    }
    return out;
}

//  Sets them, each in whole kilobytes, as the admin page's form and hubctl
//  give them, logged as whoever is acting
export function setNodeLimits(registry: Registry, kb: Partial<Record<NodeLimitForm, string | null>>, by: string): NodeLimits {
    const next = nodeLimits(registry);
    for (const form of LimitForms) {
        const given = (kb[form] ?? '').trim();
        if (!given) {
            continue;
        }
        if (!/^[0-9]{1,9}$/.test(given)) {
            throw new HubError('usage', `The ${form} limit is a whole number of KB.`);
        }
        const bytes = Number(given) * 1024;
        if (bytes < FloorBytes || bytes > CeilingLimits[form]) {
            throw new HubError('usage', `The ${form} limit is from 1 to ${CeilingLimits[form] / 1024} KB.`);
        }
        next[form] = bytes;
    }
    registry.setSetting(SettingKey, JSON.stringify(next), by);
    new Moderation(registry.db).log('node-limits', 'nodes', limitsQuery(next));
    return next;
}

//  As the hub tells a node: "image:2097152,text:262144,..."
export function limitsQuery(limits: NodeLimits): string {
    return LimitForms.map(f => `${f}:${limits[f]}`).join(',');
}

//  "2 MB", "256 KB"
export function sizeName(bytes: number): string {
    return bytes >= 1024 * 1024 && 0 === bytes % (1024 * 1024) ? `${bytes / (1024 * 1024)} MB` : `${Math.floor(bytes / 1024)} KB`;
}
