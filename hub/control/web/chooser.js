//  A page to choose one thing by looking at it (chooser_page.ts): the deck
//  someone carries, the look they wear. Without scripts each picture on the
//  strip is a button that chooses it. With them, one picked is first shown
//  on the stage above, in 3D and turning slowly (model_viewer.js), with its
//  words and credit, and the stage's button chooses it. The arrow keys step
//  along the strip; the stage is dark, or light by the viewer's own button
//  (for the visit: the viewer's scripts keep nothing in the browser).
//  On a page that only shows them (a node's models), each picture on the
//  strip is a link to its own page; with scripts it puts it on the stage.

import { createModelViewer } from './model_viewer.js';

const stage = document.getElementById('chooser-stage');
const container = document.getElementById('model-viewer');
const about = document.getElementById('chooser-about');
const choice = document.getElementById('chooser-choice');
const choose = document.getElementById('chooser-choose');
const sources = [...document.querySelectorAll('.chooser-source')];
const buttons = [...document.querySelectorAll('.chooser-strip button, .chooser-strip a.chooser-tile')];
//  the models the viewer may show: the hub's, and those on nodes
const shown = model => model.startsWith('/assets/') || model.startsWith('/node/files/');
//  what a choice sends, or (only shown) names it
const valueOf = b => (b.dataset.value ?? b.closest('form').querySelector('input[type="hidden"]').value);

let viewer = null;

//  one choice on the stage, and ready to be chosen
function pick(button) {
    for (const b of buttons) {
        b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    }
    const value = valueOf(button);
    if (choose) {
        choice.value = value;
        const current = 'true' === button.dataset.current;
        choose.disabled = current;
        choose.textContent = current ? stage.dataset.chosen : stage.dataset.choose;
    }
    const name = button.dataset.title || '';
    about.textContent = '';
    const title = document.createElement('strong');
    title.textContent = name;
    about.append(title, ': ' + button.querySelector('.chooser-words').textContent);
    if (button.dataset.credit) {
        about.append(document.createElement('br'), button.dataset.credit);
    }
    //  where it came from: the page's own link for it, shown
    for (const s of sources) {
        s.hidden = s.dataset.for !== value;
    }
    if (viewer) {
        viewer.dispose();
        viewer = null;
    }
    const model = button.dataset.model || '';
    container.hidden = !shown(model);
    if (!container.hidden) {
        viewer = createModelViewer(container, model, { label: name, spin: true, backdrop: true });
        viewer.load();
    }
}

//  a page to choose on has its form; one that only shows has neither
if (stage && container && about && !choice === !choose && buttons.length) {
    stage.hidden = false;
    buttons.forEach((b, i) => {
        const form = b.closest('form');
        (form || b).addEventListener(form ? 'submit' : 'click', e => {
            e.preventDefault();
            pick(b);
        });
        b.addEventListener('keydown', e => {
            const step = 'ArrowRight' === e.key ? 1 : 'ArrowLeft' === e.key ? -1 : 0;
            const next = buttons[i + step];
            if (step && next) {
                e.preventDefault();
                next.focus();
                next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                pick(next);
            }
        });
    });
    //  the one chosen now, where it has a model, else the first that has
    const now = buttons.find(b => 'true' === b.dataset.current);
    pick(now && now.dataset.model ? now : buttons.find(b => b.dataset.model) || buttons[0]);
}
