//  Our own short list of tags for models and other files, by group. The node
//  suggests from it (about.ts), and the hub's model search checks against
//  it. A model has one kind at least, and a style, a condition and uses
//  where they help. Makers' tags are searched too, but kept apart from
//  these. Add a tag here before using it: a short list is what makes a
//  search dependable.

export const tagOf = (v: string): string => v.trim().toLowerCase().replace(/[\s_]+/g, '-');

export const TagWords = {
    //  what it is
    kind: [
        'building', 'house', 'shop', 'food-stand', 'room', 'stage', 'city', 'ground',
        'vehicle', 'car', 'rocket', 'spaceship', 'robot', 'creature', 'pet', 'avatar', 'animation',
        'door', 'gate', 'portal', 'teleporter', 'button', 'sign', 'barrier',
        'furniture', 'seat', 'desk', 'bed', 'table', 'light', 'decor', 'statue',
        'computer', 'laptop', 'terminal', 'cyberdeck', 'tablet', 'display', 'hologram', 'radio',
        'headgear', 'eyewear', 'mask',
        'plant', 'tree', 'rubble', 'playground', 'tower', 'pole', 'food', 'game', 'planet', 'texture'
    ],
    //  what world it's from
    style: [ 'cyberpunk', 'sci-fi', 'retro-futuristic', '1950s', 'modern', 'fantasy', 'western', 'space', 'asian' ],
    //  its state
    condition: [ 'derelict', 'worn', 'clean', 'unfinished' ],
    //  how it's drawn
    look: [ 'realistic', 'stylised', 'low-poly', 'scan', 'neon' ],
    //  what it can be used for, or does
    use: [ 'gate-frame', 'scenery', 'controls', 'outdoors', 'indoors', 'animated', 'wearable', 'sittable', 'showcase' ],
} as const satisfies Record<string, readonly string[]>;
