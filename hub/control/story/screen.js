//  A story's screen (zmachine.js), as an arcade cabinet's terminal: what it
//  says, a line to type on, and its status line. In real text, so it can be
//  read aloud, enlarged, and typed to on a phone. The game goes on where it
//  was left, each player's in their own browser (hub_game.js's storage).

import { Machine } from './zmachine.js';

const at = id => document.getElementById(id);
const [story, said, line, typed, input] = ['story', 'said', 'line', 'typed', 'type'].map(at);
const Now = 'story-now';
const Kept = 'story-kept';
//  what stays on the screen, and what of it is kept for next time
const MostShown = 40;
const MostKept = 6000;

const kept = key => {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
};

let machine = null;
let over = false;
const lines = [];
let back = 0;

//  |by|: who typed it, in the room's own story
function show(text, kind = '', by = '') {
    const div = document.createElement('div');
    div.className = kind;
    div.textContent = text;
    if (by) {
        const name = document.createElement('span');
        name.className = 'by';
        name.textContent = ` ${by}`;
        div.append(name);
    }
    said.append(div);
    while (said.childElementCount > MostShown) {
        said.firstElementChild.remove();
    }
    return div;
}

//  The end of what it says seen; where that's more than the screen holds,
//  its beginning
function scroll(from) {
    story.scrollTop = story.scrollHeight;
    if (from && from.offsetTop < story.scrollTop) {
        story.scrollTop = from.offsetTop;
    }
}

function status() {
    const s = machine.status();
    at('place').textContent = s.place;
    at('score').textContent = s.time ?? `Score: ${s.score}   Turns: ${s.turns}`;
}

//  What's on the screen, to be shown again and on a wall: not the note that
//  one goes on, or there'd be one more each time
function shownNow() {
    let shown = [...said.children].filter(d => 'note' !== d.className).map(d => [d.className, d.firstChild?.data ?? '']);
    while (shown.length > 1 && JSON.stringify(shown).length > MostKept) {
        shown = shown.slice(1);
    }
    return shown;
}

//  On till it wants a line; |from|: what was typed, to begin the view at
function go(from) {
    let ended;
    try {
        ended = 'over' === machine.run();
    } catch (e) {
        console.error(e);
        machine.said += `\n[The story has stopped: ${e.message}]\n`;
        ended = true;
    }
    //  (its own prompt is the line's)
    const text = machine.said.replace(/\n>$/, '\n').replace(/^\n+/, from ? '' : '$&');
    machine.said = '';
    if (text) {
        const div = show(text);
        from ??= div;
    }
    over = ended;
    if (over) {
        show('[Press Enter to begin again.]');
        localStorage.removeItem(Now);
        window.gameText?.say(shownNow());
    } else {
        localStorage.setItem(Now, JSON.stringify({ state: machine.state() }));
        window.gameText?.say(shownNow());
    }
    status();
    scroll(from);
}

function enter() {
    const text = input.value.trim();
    input.value = typed.textContent = '';
    if (over) {
        return afresh();
    }
    if (text) {
        lines.push(text);
    }
    back = lines.length;
    const from = show(`>${text}`, 'typed', document.documentElement.dataset.you);
    machine.type(text);
    go(from);
}

input.addEventListener('input', () => {
    typed.textContent = input.value;
    scroll();
});
input.addEventListener('keydown', e => {
    if ('Enter' === e.key && !e.isComposing) {
        e.preventDefault();
        enter();
    } else if ('ArrowUp' === e.key || 'ArrowDown' === e.key) {
        e.preventDefault();
        back = Math.min(lines.length, Math.max(0, back + ('ArrowUp' === e.key ? -1 : 1)));
        typed.textContent = input.value = lines[back] ?? '';
    } else if ('PageUp' === e.key || 'PageDown' === e.key) {
        e.preventDefault();
        story.scrollBy({ top: ('PageUp' === e.key ? -0.8 : 0.8) * story.clientHeight });
    }
});
//  a click anywhere goes on typing, but not one that marks words to copy
document.addEventListener('click', () => {
    if (!String(getSelection())) {
        input.focus({ preventScroll: true });
    }
});
//  told to begin again, by the bar's Start over
function afresh() {
    said.replaceChildren();
    machine.start();
    go();
}
window.addEventListener('gameagain', e => {
    e.preventDefault();
    afresh();
});
window.addEventListener('focus', () => input.focus({ preventScroll: true }));
window.addEventListener('resize', () => scroll());

const about = await (await fetch('game.json')).json();
document.title = about.name;
if (/^#[0-9a-f]{6}$/i.test(about.colour || '')) {
    document.documentElement.style.setProperty('--ink', about.colour);
}
machine = new Machine(new Uint8Array(await (await fetch(about.story)).arrayBuffer()), {
    keep: {
        save(state) {
            localStorage.setItem(Kept, JSON.stringify(state));
            return true;
        },
        restore: () => kept(Kept),
    },
});
//  (what was kept may be another player's: one that can't be taken is let be)
const was = kept(Now);
try {
    if (was?.state && machine.take(was.state)) {
        //  (kept with the state itself, before it was told apart)
        (was.shown ?? window.gameText?.was ?? []).forEach(([kind, text, by]) => show(String(text), 'typed' === kind ? kind : '', by ? String(by) : ''));
        show('[The story goes on from here. RESTART begins again.]\n\n', 'note');
    }
} catch (e) {
    console.error(e);
    machine.start();
}
go();
input.focus({ preventScroll: true });
