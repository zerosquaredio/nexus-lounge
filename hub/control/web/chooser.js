//  A page to choose one thing by looking at it (chooser_page.ts): the deck
//  someone carries, the look they wear. Without scripts each picture on the
//  strip is a button that chooses it. With them, one picked is first shown
//  on the stage above, in 3D and turning slowly (model_viewer.js), with its
//  words and credit, and the stage's button chooses it. The arrow keys step
//  along the strip; the stage is dark, or light at the press of a button
//  (for the visit: the viewer's scripts keep nothing in the browser).

import { createModelViewer } from './model_viewer.js';

const stage = document.getElementById('chooser-stage');
const container = document.getElementById('model-viewer');
const about = document.getElementById('chooser-about');
const choice = document.getElementById('chooser-choice');
const choose = document.getElementById('chooser-choose');
const backdrop = document.getElementById('chooser-backdrop');
const sources = [...document.querySelectorAll('.chooser-source')];
const buttons = [...document.querySelectorAll('.chooser-strip button')];

let viewer = null;

//  one choice on the stage, and ready to be chosen
function pick(button) {
    for (const b of buttons) {
        b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    }
    choice.value = button.closest('form').querySelector('input[type="hidden"]').value;
    const current = 'true' === button.dataset.current;
    choose.disabled = current;
    choose.textContent = current ? stage.dataset.chosen : stage.dataset.choose;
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
        s.hidden = s.dataset.for !== choice.value;
    }
    if (viewer) {
        viewer.dispose();
        viewer = null;
    }
    const model = button.dataset.model || '';
    container.hidden = !model.startsWith('/assets/');
    if (!container.hidden) {
        viewer = createModelViewer(container, model, { label: name, spin: true });
        viewer.load();
    }
}

//  the stage dark (lights show best) or light
function setBackdrop(light) {
    container.dataset.backdrop = light ? 'light' : 'dark';
    backdrop.setAttribute('aria-pressed', light ? 'true' : 'false');
}

if (stage && container && about && choice && choose && backdrop && buttons.length) {
    stage.hidden = false;
    setBackdrop(false);
    backdrop.addEventListener('click', () => setBackdrop('light' !== container.dataset.backdrop));
    buttons.forEach((b, i) => {
        b.closest('form').addEventListener('submit', e => {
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
