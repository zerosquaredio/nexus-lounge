//  A place's room of screens (src/voice.ts), joined to watch: the page's
//  own part, so the 3D view (space_casts.js) reaches no address itself, and
//  is only handed videos to draw.

import { Room, RoomEvent, Track, VideoQuality } from '../vendor/livekit/livekit-client.esm.mjs';

//  Joined by |pass|, the hub's. |on|: show(who, video), a picture come;
//  drop(who), one gone; gone(), the room left or lost. What's returned:
//  want(Map of who: 'full' for the finest picture, true for the large one,
//  false for the small), all others let go; leave()
export async function joinScreens(pass, on) {
    const room = new Room({ adaptiveStream: false, dynacast: false });
    const shown = new Map();
    let over = false;
    const drop = who => {
        const was = shown.get(who);
        if (was) {
            shown.delete(who);
            on.drop(who);
            was.track.detach(was.video);
        }
    };
    const end = () => {
        if (!over) {
            over = true;
            [...shown.keys()].forEach(drop);
            on.gone();
        }
    };
    room.on(RoomEvent.TrackSubscribed, (track, pub, who) => {
        if (Track.Kind.Video === track.kind && !over) {
            drop(who.identity);
            const video = track.attach();
            video.muted = true;
            shown.set(who.identity, { track, video });
            on.show(who.identity, video);
        }
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, pub, who) => drop(who.identity));
    room.on(RoomEvent.ParticipantDisconnected, who => drop(who.identity));
    room.on(RoomEvent.Disconnected, end);
    await room.connect(pass.url, pass.token, { autoSubscribe: false });
    const asked = new WeakMap();
    return {
        place: pass.place,
        want(large) {
            for (const who of room.remoteParticipants.values()) {
                const pub = who.getTrackPublication(Track.Source.Camera);
                if (!pub) {
                    continue;
                }
                const wanted = large.has(who.identity);
                if (pub.isSubscribed !== wanted) {
                    pub.setSubscribed(wanted);
                }
                const size = large.get(who.identity);
                const quality = 'full' === size ? VideoQuality.HIGH : size ? VideoQuality.MEDIUM : VideoQuality.LOW;
                if (wanted && asked.get(pub) !== quality) {
                    asked.set(pub, quality);
                    pub.setVideoQuality(quality);
                }
            }
        },
        leave() {
            end();
            return room.disconnect();
        },
    };
}
