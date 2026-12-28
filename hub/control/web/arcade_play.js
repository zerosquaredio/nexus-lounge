//  A game played at an arcade's terminal (src/arcade.ts): over the whole
//  page, in a sandboxed frame of its own, and its picture (games/hub_game.js,
//  inside the frame) cast to the terminal's screen on the wall for everyone
//  there, through the hub's voice server. The player sees the game itself,
//  never the cast: the cast may drop frames, or be sent smaller, and the
//  game goes on as it was.

//  what's sent: the finest picture, for whoever watches it over their whole
//  screen (arcade_watch.js); one for the wall; and a small one for those far
//  from it or on Low (space_casts.js chooses). None goes out while nobody
//  watches it
export const CastSize = { width: 1920, height: 1080, fps: 60 };
const CastBits = 8_000_000;
const WallCast = [1280, 720, 2_500_000, 30];
const SmallCast = [640, 360, 500_000, 30];
//  how many pictures a second are sent: fewer while the game itself runs
//  slower than |Struggles| (making them is work too, and the player comes
//  first), and more again once it has run at |Easy| for a while
const CastRates = [CastSize.fps, 30, 20, 12, 6];
const Struggles = 50;
const Easy = 58;
const SlowFor = 3;
const EasyFor = 20;

//  Which of CastRates to send at, told each second how fast the game runs
export class CastPace {
    constructor() {
        //  the quickest only while someone watches the finest picture
        this.top = 1;
        this.step = 1;
        this.slow = 0;
        this.easy = 0;
        //  a rate that was too much once is tried again later and later
        this.wait = EasyFor;
    }

    get fps() {
        return CastRates[this.step];
    }

    //  Whether the finest picture is watched now: true where the rate has
    //  changed. (One that has slowed for the game's sake stays so)
    finest(on) {
        const top = on ? 0 : 1;
        if (top === this.top) {
            return false;
        }
        const was = this.step;
        this.step = was === this.top ? top : Math.max(was, top);
        this.top = top;
        return was !== this.step;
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
        if (this.easy >= this.wait && this.step > this.top) {
            this.step--;
            this.easy = 0;
            return true;
        }
        return false;
    }
}
//  how often the hub is told one still plays (src/arcade.ts KeepMs), and
//  after how many seconds of nothing done one counts as away from it
const KeepMs = 15_000;
export const IdleAfter = 5 * 60;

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
//  onRate(fps, quiet), and for the room's own game kept and text, its saves and
//  what it has said so far, and onSave(kept, text); any other's are kept here,
//  in the player's browser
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
        let kept = options.kept || {};
        let text = options.text;
        if (!options.kept) {
            try {
                kept = JSON.parse(localStorage.getItem(this.key) || '{}');
                text = JSON.parse(localStorage.getItem(`${this.key}:text`) || 'null');
            } catch {
                //  none kept
            }
        }
        this.name(frame, kept, text);
        frame.src = game.url;
        frame.addEventListener('load', () => this.loaded());
        this.frame = frame;
    }

    //  what its page is told before any script of it runs (hub_game.js)
    name(frame, kept, text) {
        frame.name = JSON.stringify({ kept, text, wall: !!this.options.wall, you: this.options.you });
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

    //  the player steps away, and it waits; or is back
    pause(on) {
        this.port?.postMessage({ type: 'pause', on });
        if (on) {
            this.frame.blur();
        } else {
            this.frame.focus();
        }
    }

    again() {
        this.port?.postMessage({ type: 'again' });
        this.frame.focus();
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
            //  (both heard, whichever changed it)
            const changed = [this.pace.finest(!!this.options.finest?.()), this.pace.heard(fps)];
            if (this.casting && changed.includes(true)) {
                this.ask();
            }
            this.options.onRate(fps, Number(m.quiet) || 0);
        } else if ('save' === m.type) {
            try {
                const kept = JSON.stringify(m.kept || {});
                const text = Array.isArray(m.text) ? JSON.stringify(m.text) : null;
                if (kept.length + (text?.length ?? 0) <= 64 * 1024) {
                    if (this.options.kept) {
                        this.options.onSave(kept, text);
                    } else {
                        localStorage.setItem(this.key, kept);
                        if (text) {
                            localStorage.setItem(`${this.key}:text`, text);
                        }
                    }
                    this.name(this.frame, m.kept, m.text);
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

    //  whether anyone watches the finest picture now: the voice server has the
    //  sizes nobody fetches left unmade
    finest() {
        const sizes = this.published?.track?.sender?.getParameters().encodings ?? [];
        return sizes.some(e => e.active && 1 === (e.scaleResolutionDownBy ?? 1));
    }

    //  while the player's away: the last picture, dark, and why, drawn again
    //  each second for whoever comes to watch meanwhile
    rest(on) {
        clearInterval(this.resting);
        if (!on) {
            return;
        }
        const { width, height } = this.canvas;
        const c = this.ctx;
        c.fillStyle = 'rgba(0, 0, 0, .7)';
        c.fillRect(0, 0, width, height);
        const still = new OffscreenCanvas(width, height);
        still.getContext('2d').drawImage(this.canvas, 0, 0);
        const draw = () => {
            c.drawImage(still, 0, 0);
            c.fillStyle = '#fff';
            c.font = `${Math.round(height / 9)}px system-ui, sans-serif`;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText('Back soon', width / 2, height / 2);
        };
        draw();
        this.resting = setInterval(draw, 1000);
    }

    async start(gone) {
        const { Room, RoomEvent, Track, VideoPreset } = await import('../vendor/livekit/livekit-client.esm.mjs');
        this.room = new Room({ adaptiveStream: false, dynacast: true });
        this.room.on(RoomEvent.Disconnected, () => this.room && gone());
        await this.room.connect(this.pass.url, this.pass.token, { autoSubscribe: false });
        this.ctx.fillRect(0, 0, 1, 1);
        this.track = this.canvas.captureStream(CastSize.fps).getVideoTracks()[0];
        this.track.contentHint = 'motion';
        this.published = await this.room.localParticipant.publishTrack(this.track, {
            source: Track.Source.Camera,
            name: 'game',
            simulcast: true,
            videoCodec: 'h264',
            videoEncoding: { maxBitrate: CastBits, maxFramerate: CastSize.fps },
            videoSimulcastLayers: [new VideoPreset(...SmallCast), new VideoPreset(...WallCast)],
            degradationPreference: 'maintain-framerate',
        });
    }

    stop() {
        const room = this.room;
        this.room = null;
        clearInterval(this.resting);
        this.track?.stop();
        return room?.disconnect();
    }
}

//  The terminal |thing|'s game taken and played: throws, with why, where it
//  can't be. |options|: over(why), when it ends however it ends; away(), when
//  they step away from one that waits for them (a game that saves as it goes
//  needn't: stepping away from it ends their turn, and it goes on from there)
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
    leave.textContent = 'Step away';
    leave.title = got.game.turns ? 'It goes on from here next time' : 'It waits for you; after five minutes someone else may play';
    const again = document.createElement('button');
    again.type = 'button';
    const Again = 'Start over';
    again.textContent = Again;
    const row = document.createElement('span');
    row.className = 'row';
    row.append(again, leave);
    bar.append(said, row);
    box.append(bar);

    let ended = false;
    let away = false;
    let idle = false;
    let sending = Promise.resolve();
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
        ...(got.kept ? { kept: got.kept, text: got.text, you: got.you } : {}),
        wall: !!got.casts,
        finest: () => 'on' === state && !!cast?.finest(),
        //  (one after another, so the last typed is the last kept)
        onSave: (kept, text) => {
            sending = sending
                .then(() => post('/space/arcade/story', new URLSearchParams({ thing, kept, ...(text ? { text } : {}) })))
                .then(j => {
                    if (!j.playing) {
                        stop(Taken);
                    }
                })
                .catch(() => {});
        },
        onFrame: b => {
            if (!away) {
                cast?.draw(b);
            }
        },
        onRate: (fps, quiet) => {
            //  nothing done for a good while: as though they'd stepped away
            if (idle !== quiet >= IdleAfter) {
                idle = !idle;
                stay();
            }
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

    const Taken = 'Your turn there is over.';
    function stay() {
        return post('/space/arcade/keep', away || idle ? 'away=yes' : '').then(
            j => {
                if (!j.playing) {
                    stop(Taken);
                }
            },
            () => {}
        );
    }
    const keep = setInterval(stay, KeepMs);

    //  away: it waits, hidden (not taken out of the page, which would end it)
    function setAway(to) {
        away = to;
        box.classList.toggle('away', to);
        game.pause(to);
        cast?.rest(to);
        stay();
    }
    function stepAway() {
        if (got.game.turns) {
            return stop();
        }
        if (document.fullscreenElement === box) {
            document.exitFullscreen().catch(() => {});
        }
        setAway(true);
        options.away();
    }
    //  back at it: throws, with why, where they no longer can be
    async function back() {
        await post('/space/arcade/play', `thing=${encodeURIComponent(thing)}`);
        if (!ended) {
            setAway(false);
            box.requestFullscreen?.().catch(() => {});
        }
    }
    let sure = 0;
    again.addEventListener('click', () => {
        clearTimeout(sure);
        if (Again === again.textContent) {
            again.textContent = 'Lose this game?';
            sure = setTimeout(() => (again.textContent = Again), 4000);
            return;
        }
        again.textContent = Again;
        game.again();
    });

    function stop(why = '') {
        if (ended) {
            return;
        }
        ended = true;
        clearInterval(keep);
        clearTimeout(sure);
        window.removeEventListener('pagehide', going);
        game.stop();
        cast?.stop();
        if (document.fullscreenElement === box) {
            document.exitFullscreen().catch(() => {});
        }
        box.remove();
        //  (once what it saved last is kept)
        sending.then(() => post('/space/arcade/stop', new URLSearchParams({ mine: thing }))).catch(() => {});
        options.over(why);
    }
    //  the page closed: the terminal let go at once, not when it lapses
    const going = () => navigator.sendBeacon('/space/arcade/stop', new URLSearchParams({ mine: thing }));
    window.addEventListener('pagehide', going);
    leave.addEventListener('click', stepAway);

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
    return { stop, box, back, title: got.game.title, get away() { return away; } };
}
