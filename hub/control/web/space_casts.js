//  What's cast to a place's screens (src/arcade.ts), for the 3D view: a
//  built thing whose screen is "cast" shows what comes out of the terminal
//  that is its input: the picture of what's played there, as it's played;
//  else the last of what was said, as text, where it's a game of words the
//  room keeps; else the game's still picture. The terminal's own screen shows
//  the same.
//
//  The moving pictures come through the hub's voice server, in the place's
//  room of screens: joined only while someone plays there, and only the
//  screens near and in sight fetched, the large picture for those that fill
//  much of the view, the small one for the rest; fewer at once at a lower
//  Detail. Who plays where is the hub's word (the live model), never the
//  sender's.

import { TextScreen } from './space_screens.js';
import { SRGBColorSpace, TextureLoader, Vector3, VideoTexture } from '../vendor/three/build/three.module.js';

//  how many move at once, by Detail, and whether the large picture is ever
//  fetched
const Moving = { low: { most: 2, large: false }, medium: { most: 4, large: true }, high: { most: 8, large: true } };
//  a screen this far off, or further, is let go (m)
const Seen = 40;
//  the large picture from this tall in the view, in the picture's own dots
const LargeFrom = 300;
const ChooseEvery = 500;
const RetryMs = 10_000;

export class Casts {
    //  |enter|: joins the room of screens where one stands (the page's own,
    //  screens_room.js)
    constructor(enter) {
        this.enter = enter;
        this.room = null;
        this.place = null;
        this.tried = -Infinity;
        this.joining = false;
        this.stills = new Map();
        //  by terminal: its words, drawn
        this.texts = new Map();
        //  by who casts (cast:DID): { pub, video, texture }
        this.moving = new Map();
        this.chosen = -Infinity;
    }

    //  The terminal whose game |item| shows, if any does: itself, or its input
    static terminalOf(item, entities) {
        const t = item.arcade ? item : entities.get(item.input);
        return t?.arcade ? t : null;
    }

    static identity(terminal) {
        return terminal?.arcade.player ? terminal.arcade.player.replace(/^person:/, 'cast:') : null;
    }

    still(url) {
        if (!url) {
            return null;
        }
        let t = this.stills.get(url);
        if (!t) {
            t = new TextureLoader().load(url);
            t.colorSpace = SRGBColorSpace;
            t.flipY = false;
            this.stills.set(url, t);
        }
        return t;
    }

    //  What |terminal|'s screens show now
    textureFor(terminal) {
        const m = this.moving.get(Casts.identity(terminal));
        return m?.texture && m.video.readyState >= 2 ? m.texture : terminal?.arcade.lines ? this.words(terminal) : this.still(terminal?.arcade.picture);
    }

    //  What was said at |terminal|, drawn again as it changes
    words({ id, arcade }) {
        let t = this.texts.get(id);
        if (!t) {
            t = new TextScreen();
            this.texts.set(id, t);
        }
        t.show({ title: arcade.title, note: arcade.busy ? 'being played now' : 'walk up and play on', colour: arcade.colour, lines: arcade.lines });
        return t.texture;
    }

    //  Each frame: |shows|, the screens drawn now ({ terminal, object }),
    //  seen by |camera| in a view |tall| dots high, at |detail|
    step(now, place, shows, camera, tall, detail) {
        if (now - this.chosen < ChooseEvery) {
            return;
        }
        this.chosen = now;
        const played = shows.filter(s => Casts.identity(s.terminal));
        if (this.room && (!played.length || this.place !== place)) {
            this.leave();
        }
        if (!played.length) {
            return;
        }
        if (!this.room) {
            if (!this.joining && now - this.tried > RetryMs) {
                this.tried = now;
                this.join(place);
            }
            return;
        }
        this.choose(played, camera, tall, Moving[detail] || Moving.low);
    }

    async join(place) {
        this.joining = true;
        try {
            let room = null;
            room = await this.enter({
                show: (who, video) => this.show(who, video),
                drop: who => this.drop(who),
                gone: () => {
                    if (this.room === room) {
                        this.room = null;
                        this.place = null;
                    }
                },
            });
            this.room = room;
            this.place = room.place;
            if (this.stopped || room.place !== place) {
                this.leave();
            }
        } catch (e) {
            console.warn('screens:', e.message);
        } finally {
            this.joining = false;
        }
    }

    //  The largest in sight fetched, each at the size it's seen at
    choose(played, camera, tall, limit) {
        const ahead = camera.getWorldDirection(new Vector3());
        const at = new Vector3();
        const by = new Map();
        for (const s of played) {
            s.object.getWorldPosition(at);
            const to = at.sub(camera.position);
            const far = to.length();
            //  (behind one: what's within reach may still show at the edge)
            if (far > Seen || (far > 3 && to.dot(ahead) < 0)) {
                continue;
            }
            const high = ((s.height || 1) / (2 * Math.max(1, far) * Math.tan((camera.fov * Math.PI) / 360))) * tall;
            const id = Casts.identity(s.terminal);
            by.set(id, Math.max(by.get(id) || 0, high));
        }
        this.room.want(new Map([...by].sort((a, b) => b[1] - a[1]).slice(0, limit.most).map(([who, high]) => [who, limit.large && high >= LargeFrom])));
    }

    show(identity, video) {
        this.drop(identity);
        const texture = new VideoTexture(video);
        texture.colorSpace = SRGBColorSpace;
        texture.flipY = false;
        this.moving.set(identity, { video, texture });
    }

    drop(identity) {
        const m = this.moving.get(identity);
        if (m) {
            m.texture.dispose();
            this.moving.delete(identity);
        }
    }

    leave() {
        const room = this.room;
        this.room = null;
        this.place = null;
        room?.leave();
        [...this.moving.keys()].forEach(id => this.drop(id));
    }

    stop() {
        this.stopped = true;
        this.leave();
        this.stills.forEach(t => t.dispose());
        this.stills.clear();
        this.texts.forEach(t => t.dispose());
        this.texts.clear();
    }
}

//  One thing's screen, showing |casts|' picture for its terminal: as the
//  other kinds of screen (space_screens.js), a texture drawn as it changes
export class CastScreen {
    constructor(casts) {
        this.casts = casts;
        this.texture = null;
        this.terminal = null;
        //  (a bright game would drown in its own glow: showOn)
        this.glow = 0.2;
    }

    //  true where another picture is to be put on its parts
    step(terminal) {
        this.terminal = terminal;
        const next = terminal ? this.casts.textureFor(terminal) : null;
        if (next === this.texture) {
            return false;
        }
        this.texture = next;
        return true;
    }

    //  (the pictures are the casts')
    dispose() {}
}
