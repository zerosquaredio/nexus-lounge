//  The names of the records the hub reads and writes (record_names.md).
//  On the final prefix, nexus.cyberspace, each type has its final name
//  (decision 1) and a type still a draft keeps its draft name; on any
//  other prefix, every type is named under it as a draft, as all were
//  before the switch. The fork's core/atproto/const.js names them the same
//  way.

export const FinalPrefix = 'nexus.cyberspace';
export const DraftPrefix = 'nexus.cyberspace.dev';

export function isFinal(nsidPrefix: string): boolean {
    return FinalPrefix === nsidPrefix;
}

//  A type's name: |draft| under a draft prefix; |final| under the final one
function named(nsidPrefix: string, draft: string, final: string): string {
    return isFinal(nsidPrefix) ? `${nsidPrefix}.${final}` : `${nsidPrefix}.${draft}`;
}

export interface RecordNames {
    listing: string;
    status: string;
    observedStatus: string;
    asset: string;
    catalogue: string;
    //  a live object: in the world group once final
    object: string;
    place: string;
    //  a board's manifest (build_board_manifest.md)
    manifest: string;
    //  the live model's messages, which are no records (no Lexicon yet)
    space: string;
}

export function recordNames(nsidPrefix: string): RecordNames {
    return {
        listing: named(nsidPrefix, 'leaf.listing', 'leaf.listing'),
        status: named(nsidPrefix, 'leaf.status', 'leaf.status'),
        observedStatus: named(nsidPrefix, 'hub.observedStatus', 'hub.observedStatus'),
        asset: named(nsidPrefix, 'asset.item', 'asset.item'),
        catalogue: named(nsidPrefix, 'asset.catalogue', 'asset.catalogue'),
        object: named(nsidPrefix, 'object', 'world.object'),
        place: named(nsidPrefix, 'world.place', 'world.place'),
        manifest: named(nsidPrefix, 'leaf.manifest', 'leaf.manifest'),
        space: named(nsidPrefix, 'space', 'space'),
    };
}

//  The permission set the hub's own account asks for, on the final names
export const HubPermissionSet = `${FinalPrefix}.authHub`;
