//  A game someone else plays at an arcade's terminal, watched over the whole
//  page (the owner's, 2026-12-27): the picture cast to its screen on the
//  wall (arcade_play.js), at its largest, instead of on the wall. Only a
//  picture: nothing of the game's runs here.

const WantEvery = 500;
const SayEvery = 1000;

//  The words over the picture: |size| { width, height, rate } once one shows
export const watchWords = (title, by, state, size) =>
    `${title} · ${by} is playing · ${'on' === state && size?.width ? `${size.width} × ${size.height}, ${size.rate} ${1 === size.rate ? 'picture' : 'pictures'} a second` : 'lost' === state ? 'The picture has stopped; it may come back.' : 'Reaching the picture…'}`;

//  |game|: { title, by, who }, |who| the one who casts it (cast:DID).
//  |join|: into the room of screens where one stands (the page's own);
//  |over|(why), when it ends however it ends. Throws where it can't be
//  joined
export async function watchAt(game, { join, over }) {
    const box = document.createElement('div');
    box.className = 'game-view';
    box.tabIndex = -1;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', `Watching ${game.title}`);
    const bar = document.createElement('div');
    bar.className = 'game-bar';
    const said = document.createElement('span');
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.textContent = 'Stop watching';
    bar.append(said, leave);
    box.append(bar);

    let ended = false;
    let state = 'joining';
    let room = null;
    let video = null;
    let frames = 0;
    const say = () => {
        const now = video?.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
        said.textContent = watchWords(game.title, game.by, state, video && { width: video.videoWidth, height: video.videoHeight, rate: Math.max(0, now - frames) });
        frames = now;
    };
    const timers = [setInterval(() => room?.want(new Map([[game.who, 'full']])), WantEvery), setInterval(say, SayEvery)];

    function stop(why = '') {
        if (ended) {
            return;
        }
        ended = true;
        timers.forEach(clearInterval);
        document.removeEventListener('fullscreenchange', left);
        if (document.fullscreenElement === box) {
            document.exitFullscreen().catch(() => {});
        }
        box.remove();
        room?.leave();
        over(why);
    }
    //  Escape: the browser's own way out of full screen, or, where the page
    //  never had the whole screen, the key itself
    const left = () => {
        if (!document.fullscreenElement) {
            stop();
        }
    };
    document.addEventListener('fullscreenchange', left);
    box.addEventListener('keydown', e => {
        e.stopPropagation();
        if ('Escape' === e.key) {
            stop();
        }
    });
    leave.addEventListener('click', () => stop());

    document.body.append(box);
    box.focus();
    say();
    box.requestFullscreen?.().catch(() => {});

    try {
        const got = await join({
            show(who, shown) {
                if (who === game.who && !ended) {
                    video?.remove();
                    video = shown;
                    video.className = 'game-watched';
                    video.playsInline = true;
                    box.append(video);
                    video.play().catch(() => {});
                    state = 'on';
                    frames = 0;
                }
            },
            drop(who) {
                if (who === game.who) {
                    video?.remove();
                    video = null;
                    state = 'lost';
                    say();
                }
            },
            gone: () => stop('The screens can’t be reached any more.'),
        });
        if (ended) {
            got.leave();
        }
        room = got;
    } catch (e) {
        const was = ended;
        stop();
        if (!was) {
            throw e;
        }
    }
    return { stop, who: game.who };
}
