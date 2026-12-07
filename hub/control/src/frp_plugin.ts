//  The tunnel server's approval hook (hub plan H2): frps asks before
//  accepting an agent's login and before opening each of its proxies.
//  Anything not explicitly allowed is refused, and when this hook can't be
//  reached frps refuses too (spike H0.2), so it fails closed.
//
//  Request:  { "version": "0.1.0", "op": "Login" | "NewProxy" | ..., "content": {...} }
//  Response: { "reject": false, "unchange": true } or { "reject": true, "reject_reason": "..." },
//  or for a proxy, { "reject": false, "unchange": false, "content": {...} }: the
//  proxy as the hub allows it, with the hub's bandwidth limit

import type { Registry } from './registry.ts';
import { AllowedLocations, bandwidthBytes, NodeLocations, NodePath } from './rules.ts';
import { negotiate, offered, servedMajors, versionText } from './protocols.ts';
import { PortalRe } from './signon.ts';

export type Decision =
    | { reject: false; unchange: true }
    | { reject: false; unchange: false; content: Record<string, unknown> }
    | { reject: true; reject_reason: string };

export const Allow: Decision = { reject: false, unchange: true };

function refuse(reason: string): Decision {
    return { reject: true, reject_reason: reason };
}

//  The operations the hub's frps config sends us
export const Ops = ['Login', 'NewProxy', 'CloseProxy', 'Ping'] as const;

//  NewProxy fields a BBS's proxy may carry. Any other field with a value
//  (load-balancing groups, HTTP auth, host rewriting, routing by user,
//  remote ports, custom domains, ...) is refused, including fields added by
//  later frp versions, which must be reviewed before they are allowed.
const AllowedProxyFields = new Set([
    'user',
    'proxy_name',
    'proxy_type',
    'subdomain',
    'locations',
    //  request headers the agent sets on requests to its own BBS
    'headers',
    'use_encryption',
    'use_compression',
    'bandwidth_limit',
    'bandwidth_limit_mode',
    'metas',
]);

//  A MUD proxy's (build_mud_clients.md): a tcpmux proxy that the hub's MUD
//  gate reaches by an HTTP CONNECT to the board's own name, routed by the
//  portal it names. No passwords, custom domains or locations
const AllowedMudFields = new Set([
    'user',
    'proxy_name',
    'proxy_type',
    'subdomain',
    'multiplexer',
    'route_by_http_user',
    'use_encryption',
    'use_compression',
    'bandwidth_limit',
    'bandwidth_limit_mode',
    'metas',
]);

function isEmpty(value: unknown): boolean {
    return (
        null === value ||
        undefined === value ||
        false === value ||
        0 === value ||
        '' === value ||
        (Array.isArray(value) && 0 === value.length) ||
        ('object' === typeof value && !Array.isArray(value) && 0 === Object.keys(value as object).length)
    );
}

type Content = Record<string, unknown>;

function obj(value: unknown): Content {
    return value && 'object' === typeof value && !Array.isArray(value) ? (value as Content) : {};
}

export interface HookEvent {
    op: string;
    bbs: string | null;
    proxy?: string;
    decision: Decision;
}

export interface HookDeps {
    registry: Registry;
    //  whether a board may take MUD clients through the hub's gate (none:
    //  no board may)
    mudClients?: (bbs: string) => boolean;
    //  each proxy's limit, in frp's terms ("1MB" or "500KB" a second, in
    //  and out together), enforced by frps; empty for none
    bandwidthLimit?: string;
    onEvent?: (event: HookEvent) => void;
}

export function decide(op: unknown, rawContent: unknown, deps: HookDeps): Decision {
    const content = obj(rawContent);
    let bbs: string | null = null;
    let proxy: string | undefined;
    let decision: Decision;

    switch (op) {
        case 'Login': {
            //  user and token straight from the agent's login, and the
            //  tunnel protocol's version its config says, if it says one
            //  (build_versioned_interfaces.md decision 4): one the hub
            //  doesn't speak is refused, saying where its manifest is
            bbs = 'string' === typeof content.user ? content.user : null;
            const metas = obj(content.metas);
            const versions = offered('string' === typeof metas.protocol ? metas.protocol : undefined, 'tunnel');
            const known = deps.registry.authenticate(content.user, metas.token);
            const unspoken = known && null === negotiate('tunnel', versions);
            decision = !known
                ? refuse('Unknown BBS, wrong token, or suspended')
                : unspoken
                  ? refuse(
                        versions.length
                            ? `This hub speaks tunnel ${servedMajors('tunnel').map(m => `${m}.x`).join(', ')}; the agent's config says ${versions.map(versionText).join(', ')}. Ask the hub for a new config (see /protocol).`
                            : 'The agent\'s config says no tunnel version (metadatas.protocol). Ask the hub for a new config (see /protocol).'
                    )
                  : Allow;
            if (known) {
                deps.registry.spoke(known.name, 'tunnel', versions.length ? versionText(versions[0]!) : '0.0');
            }
            break;
        }

        case 'NewProxy': {
            //  the user is the one frps logged in; the token is checked again
            //  so a rotated token or a suspension stops new proxies at once
            const user = obj(content.user);
            bbs = 'string' === typeof user.user ? user.user : null;
            proxy = 'string' === typeof content.proxy_name ? content.proxy_name : undefined;
            const registered = deps.registry.authenticate(user.user, obj(user.metas).token);
            const node = 'node' === registered?.kind;
            const mud = !node && 'tcpmux' === content.proxy_type;
            //  a MUD of its own (build_headed_leaves.md): its one MUD route,
            //  for its entrance's portal, and nothing else
            const mudSystem = 'mud' === registered?.kind;
            decision = registered
                ? limited(
                      node
                          ? checkNodeProxy(content, registered.name)
                          : mudSystem && !mud
                            ? refuse(`Proxy type ${String(content.proxy_type)} is not allowed for a MUD; only tcpmux`)
                            : mudSystem && content.route_by_http_user !== deps.registry.entrance(registered.name)?.portal
                              ? refuse(`A MUD's proxy is for its portal, "${deps.registry.entrance(registered.name)?.portal}"`)
                              : mud
                                ? checkMudProxy(content, registered.name, deps.mudClients)
                                : checkProxy(content, registered.name),
                      content,
                      deps.bandwidthLimit
                  )
                : refuse('Unknown BBS, wrong token, or suspended');
            if (!decision.reject && registered && proxy) {
                deps.registry.proxyOpened(
                    registered.name,
                    proxy,
                    'string' === typeof user.run_id ? user.run_id : null,
                    mud ? String(content.route_by_http_user) : null
                );
            }
            break;
        }

        case 'CloseProxy': {
            const user = obj(content.user);
            bbs = 'string' === typeof user.user ? user.user : null;
            proxy = 'string' === typeof content.proxy_name ? content.proxy_name : undefined;
            if (bbs && proxy && deps.registry.getLeaf(bbs)) {
                deps.registry.proxyClosed(bbs, proxy);
            }
            decision = Allow;
            break;
        }

        case 'Ping': {
            const user = obj(content.user);
            bbs = 'string' === typeof user.user ? user.user : null;
            decision = deps.registry.authenticate(user.user, obj(user.metas).token)
                ? Allow
                : refuse('Unknown BBS, wrong token, or suspended');
            break;
        }

        default:
            decision = refuse(`Operation ${String(op)} is not handled by this hub`);
    }

    deps.onEvent?.({ op: String(op), bbs, proxy, decision });
    return decision;
}

//  An allowed proxy, with the hub's limit enforced by frps itself: the
//  agent may ask for less, never more. The agent's login (and token) isn't
//  sent back; frps only reads the proxy.
function limited(decision: Decision, content: Content, limit: string | undefined): Decision {
    const hub = bandwidthBytes(limit);
    if (decision.reject || null === hub) {
        return decision;
    }
    const asked = 'server' === content.bandwidth_limit_mode ? bandwidthBytes(content.bandwidth_limit) : null;
    const { user: _login, ...proxy } = content;
    return {
        reject: false,
        unchange: false,
        content: {
            ...proxy,
            bandwidth_limit: null !== asked && asked < hub ? content.bandwidth_limit : limit,
            bandwidth_limit_mode: 'server',
        },
    };
}

function checkMudProxy(content: Content, name: string, mudClients: HookDeps['mudClients']): Decision {
    for (const [field, value] of Object.entries(content)) {
        if (!AllowedMudFields.has(field) && !isEmpty(value)) {
            return refuse(`Proxy option ${field} is not allowed`);
        }
    }
    if (!mudClients?.(name)) {
        return refuse(`This hub doesn't let ${name} take MUD clients`);
    }
    if ('httpconnect' !== content.multiplexer) {
        return refuse('A MUD proxy uses multiplexer "httpconnect"');
    }
    if (content.subdomain !== name) {
        return refuse(`Subdomain ${String(content.subdomain)} is not this BBS's (${name})`);
    }
    const portal = content.route_by_http_user;
    if ('string' !== typeof portal || !PortalRe.test(portal)) {
        return refuse('A MUD proxy names its portal in routeByHTTPUser');
    }
    return Allow;
}

//  A resource node's (build_resource_nodes.md, decision 4): one http proxy
//  at its own subdomain serving NodePath only, which the hub alone reaches
function checkNodeProxy(content: Content, name: string): Decision {
    for (const [field, value] of Object.entries(content)) {
        if (!AllowedProxyFields.has(field) && !isEmpty(value)) {
            return refuse(`Proxy option ${field} is not allowed`);
        }
    }
    if ('http' !== content.proxy_type) {
        return refuse(`Proxy type ${String(content.proxy_type)} is not allowed for a node; only http`);
    }
    if (content.subdomain !== name) {
        return refuse(`Subdomain ${String(content.subdomain)} is not this node's (${name})`);
    }
    //  its own path, and since versioned interfaces its calls by their
    //  XRPC names; nothing else
    const locations = content.locations;
    if (
        !Array.isArray(locations) ||
        !locations.includes(NodePath) ||
        locations.length > NodeLocations.length ||
        new Set(locations).size !== locations.length ||
        !locations.every(l => NodeLocations.includes(l as string))
    ) {
        return refuse(`A node's proxy serves ${NodeLocations.join(' and ')}, and nothing else`);
    }
    return Allow;
}

function checkProxy(content: Content, name: string): Decision {
    for (const [field, value] of Object.entries(content)) {
        if (!AllowedProxyFields.has(field) && !isEmpty(value)) {
            return refuse(`Proxy option ${field} is not allowed`);
        }
    }
    if ('http' !== content.proxy_type) {
        return refuse(`Proxy type ${String(content.proxy_type)} is not allowed; only http`);
    }
    if (content.subdomain !== name) {
        return refuse(`Subdomain ${String(content.subdomain)} is not this BBS's (${name})`);
    }
    const locations = content.locations;
    if (!Array.isArray(locations) || 0 === locations.length) {
        return refuse('A proxy must list the paths it serves');
    }
    for (const location of locations) {
        if ('string' !== typeof location || !AllowedLocations.includes(location)) {
            return refuse(`Path ${String(location)} is not one a BBS may serve`);
        }
    }
    return Allow;
}
