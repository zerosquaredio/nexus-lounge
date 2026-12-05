//  Banning a DID from the hub, and lifting it: the same code for
//  `hubctl ban` and the admin page (build_admin_page.md, decisions 5 and
//  6, amended), logged as whoever does it.

import { Moderation } from './moderation.ts';
import type { Ban, Registry } from './registry.ts';

//  Bans |did|: every system it runs or is, removed for good, and no new
//  one registered. Returns the ban and the systems removed now
export function banLogged(registry: Registry, did: string, reason: string): { ban: Ban; removed: string[] } {
    const { ban, removed } = registry.banDid(did, reason);
    new Moderation(registry.db).log(
        'ban',
        did,
        [ban.reason, removed.length ? `removed ${removed.join(', ')}` : ''].filter(Boolean).join('; ')
    );
    return { ban, removed };
}

//  Lifts it: |did| may register again (what was removed stays removed)
export function unbanLogged(registry: Registry, did: string): Ban {
    const ban = registry.unbanDid(did);
    new Moderation(registry.db).log('unban', did);
    return ban;
}
