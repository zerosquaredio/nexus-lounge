//  A game played at an arcade's terminal (src/arcade.ts): over the whole
//  page, in a sandboxed frame of its own, and its picture (games/hub_game.js,
//  inside the frame) cast to the terminal's screen on the wall for everyone
//  there, through the hub's voice server. The player sees the game itself,
//  never the cast: the cast may drop frames, or be sent smaller, and the
//  game goes on as it was.

//  what's sent: the whole picture, and a small one for those far from the
//  screen or on Low (space_casts.js chooses); neither goes out while nobody
//  watches it
export const CastSize = { width: 1280, height: 720, fps: 30 };
const CastBits = 2_500_000;
const SmallCast = [640, 360, 500_000, 30];
//  how many pictures a second are sent: fewer while the game itself runs
//  slower than |Struggles| (making them is work too, and the player comes
//  first), and more again once it has run at |Easy| for a while
const CastRates = [CastSize.fps, 20, 12, 6];
const Struggles = 50;
const Easy = 58;
const SlowFor = 3;
const EasyFor = 20;

//  Which of CastRates to send at, told each second how fast the game runs
export class CastPace {
    constructor() {
        this.step = 0;
        this.slow = 0;
        this.easy = 0;
        //  a rate that was too much once is tried again later and later
        this.wait = EasyFor;
    }

    get fps() {
        return CastRates[this.step];
    }

    //  true where the rate has changed. (0: a game showing a menu that
    //  doesn't move, which says nothing)
    heard(fps) {
        this.slow = fps > 0 && fps < Struggles ? this.slow + 1 : 0;
        this.easy = fps >= Easy ? this.easy + 1 : 0;
        if (this.slow >= SlowFor && this.step < CastRates.length - 1) {
            this.step++;
            this.slow = 0;
            this.wait *= 2;
            return true;
        }
        if (this.easy >= this.wait && this.step) {
            this.step--;
            this.easy = 0;
            return true;
        }
        return false;
    }
}
//  how often the hub is told one still plays (src/arcade.ts KeepMs)
const KeepMs = 15_000;

const post = (path, body = '') =>
    fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }).then(r =>
        r.json().then(j => {
            if (!r.ok) {
                throw new Error(j.error || 'The hub did not answer.');
            }
            return j;
        })
    );

//  The game's frame, and its pictures as they come: |options|: onFrame(bitmap),
//  onRate(fps)
class GameFrame {
    constructor(game, options) {
        this.key = `hub-game-saved:${game.game}`;
        this.options = options;
        this.pace = new CastPace();
        const frame = document.createElement('iframe');
        frame.className = 'game-frame';
        frame.title = game.title;
        frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
        frame.setAttribute('allow', 'fullscreen; gamepad; autoplay');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        let kept = {};
        try {
            kept = JSON.parse(localStorage.getItem(this.key) || '{}');
        } catch {
            //  none kept
        }
        frame.name = JSON.stringify({ kept });
        frame.src = game.url;
        frame.addEventListener('load', () => this.loaded());
        this.frame = frame;
    }

    loaded() {
        //  (again where the game loads its page anew, as some do to start
        //  over; the hub's page lets the frame go nowhere but to a package)
        this.port?.close();
        const channel = new MessageChannel();
        this.port = channel.port1;
        this.port.onmessage = e => this.heard(e.data || {});
        this.frame.contentWindow.postMessage({ type: 'cyberspace-game' }, '*', [channel.port2]);
        this.ask();
        this.frame.focus();
    }

    cast(on) {
        this.casting = on;
        this.ask();
    }

    //  what's asked of it: its picture's size, and how many a second
    ask() {
        this.port?.postMessage({ type: 'size', ...CastSize, fps: this.pace.fps, on: !!this.casting });
    }

    heard(m) {
        if ('frame' === m.type && m.bitmap instanceof ImageBitmap) {
            this.options.onFrame(m.bitmap);
            m.bitmap.close();
            this.port.postMessage({ type: 'taken' });
        } else if ('rate' === m.type) {
            const fps = Number(m.fps) || 0;
            if (this.casting && this.pace.heard(fps)) {
                this.ask();
            }
            this.options.onRate(fps);
        } else if ('save' === m.type) {
            try {
                const text = JSON.stringify(m.kept || {});
                if (text.length <= 64 * 1024) {
                    localStorage.setItem(this.key, text);
                    this.frame.name = JSON.stringify({ kept: m.kept });
                }
            } catch {
                //  not kept
            }
        }
    }

    stop() {
        this.port?.close();
        this.frame.remove();
    }
}

//  The picture sent to the place's room of screens, by |pass|
class Cast {
    constructor(pass) {
        this.pass = pass;
        this.canvas = document.createElement('canvas');
        this.canvas.width = CastSize.width;
        this.canvas.height = CastSize.height;
        this.ctx = this.canvas.getContext('2d', { alpha: false, desynchronized: true });
        this.sent = 0;
    }

    draw(bitmap) {
        this.ctx.drawImage(bitmap, 0, 0, this.canvas.width, this.canvas.height);
        this.sent++;
    }

    async start(gone) {
        const { Room, RoomEvent, Track, VideoPreset } = await import('../vendor/livekit/livekit-client.esm.mjs');
        this.room = new Room({ adaptiveStream: false, dynacast: true });
        this.room.on(RoomEvent.Disconnected, () => this.room && gone());
        await this.room.connect(this.pass.url, this.pass.token, { autoSubscribe: false });
        this.ctx.fillRect(0, 0, 1, 1);
        this.track = this.canvas.captureStream(CastSize.fps).getVideoTracks()[0];
        this.track.contentHint = 'motion';
        await this.room.localParticipant.publishTrack(this.track, {
            source: Track.Source.Camera,
            name: 'game',
            simulcast: true,
            videoCodec: 'h264',
            videoEncoding: { maxBitrate: CastBits, maxFramerate: CastSize.fps },
            videoSimulcastLayers: [new VideoPreset(...SmallCast)],
            degradationPreference: 'maintain-framerate',
        });
    }

    stop() {
        const room = this.room;
        this.room = null;
        this.track?.stop();
        return room?.disconnect();
    }
}

//  The terminal |thing|'s game taken and played: throws, with why, where it
//  can't be. |options|: over(why), when it ends however it ends
export async function playAt(thing, options) {
    const got = await post('/space/arcade/play', `thing=${encodeURIComponent(thing)}`);
    const box = document.createElement('div');
    box.className = 'game-view';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', got.game.title);
    const bar = document.createElement('div');
    bar.className = 'game-bar';
    const said = document.createElement('span');
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.textContent = 'Leave the game';
    bar.append(said, leave);
    box.append(bar);

    let ended = false;
    let rate = 0;
    let state = got.casts ? 'joining' : 'none';
    let cast = null;
    const Says = {
        none: 'This one shows on no screen.',
        joining: 'Reaching the wall…',
        on: 'On the wall for everyone here.',
        failed: 'It could not reach the wall: only you see it.',
    };
    const say = () => {
        //  (a game of words draws no frames of its own)
        said.textContent = `${got.game.title} · ${rate ? `${rate} frames a second · ` : ''}${Says[state]}`;
    };
    const game = new GameFrame(got.game, {
        onFrame: b => cast?.draw(b),
        onRate: fps => {
            rate = fps;
            box.dataset.fps = String(fps);
            box.dataset.sent = String(cast ? cast.sent : 0);
            say();
        },
    });
    game.casting = !!got.casts;
    box.append(game.frame);
    document.body.append(box);
    say();
    //  the whole screen where the browser lets it (the keys are the game's:
    //  Escape gives the page back, and the button leaves)
    box.requestFullscreen?.().catch(() => {});

    const keep = setInterval(() => {
        post('/space/arcade/keep').then(
            j => {
                if (!j.playing) {
                    stop('Your turn there is over.');
                }
            },
            () => {}
        );
    }, KeepMs);

    function stop(why = '') {
        if (ended) {
            return;
        }
        ended = true;
        clearInterval(keep);
        window.removeEventListener('pagehide', going);
        game.stop();
        cast?.stop();
        if (document.fullscreenElement === box) {
            document.exitFullscreen().catch(() => {});
        }
        box.remove();
        post('/space/arcade/stop').catch(() => {});
        options.over(why);
    }
    //  the page closed: the terminal let go at once, not when it lapses
    const going = () => navigator.sendBeacon('/space/arcade/stop', new URLSearchParams());
    window.addEventListener('pagehide', going);
    leave.addEventListener('click', () => stop());

    if (got.casts) {
        cast = new Cast(got.casts);
        const failed = () => {
            if (!ended) {
                state = 'failed';
                game.cast(false);
                say();
            }
        };
        cast.start(failed).then(() => {
            state = 'on';
            say();
        }, failed);
    }
    return { stop, box };
}
