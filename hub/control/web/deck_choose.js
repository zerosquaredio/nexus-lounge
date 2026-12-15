//  The page where someone chooses the deck they carry (/me/deck,
//  deck_page.ts). Without scripts each deck on the strip is a button that
//  chooses it. With them, a deck picked is first shown on the stage above,
//  in 3D and turning slowly (model_viewer.js), with its words and credit,
//  and "Carry this one" chooses it. The arrow keys step along the strip;
//  the stage is dark, or light at the press of a button (for this visit:
//  the viewer's scripts keep nothing in the browser).

import { createModelViewer } from './model_viewer.js';

const stage = document.getElementById('deck-stage');
const container = document.getElementById('model-viewer');
const about = document.getElementById('deck-about');
const sources = [...document.querySelectorAll('.deck-source')];
const choice = document.getElementById('deck-choice');
const carry = document.getElementById('deck-carry');
const backdrop = document.getElementById('deck-backdrop');
const buttons = [...document.querySelectorAll('.deck-strip button')];

let viewer = null;

//  one deck on the stage, and ready to be carried
function pick(button) {
    for (const b of buttons) {
        b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    }
    const li = button.closest('li');
    const form = button.closest('form');
    choice.value = form.querySelector('input[name="deck"]').value;
    const carrying = li.classList.contains('carrying');
    carry.disabled = carrying;
    carry.textContent = carrying ? 'You carry this one' : 'Carry this one';
    const name = button.querySelector('.deck-name').textContent.replace(/ \(carrying\)$/, '');
    const words = button.querySelector('.deck-words').textContent;
    about.textContent = '';
    const title = document.createElement('strong');
    title.textContent = name;
    about.append(title, ': ' + words);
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

if (stage && container && about && choice && carry && backdrop && buttons.length) {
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
    //  the one they carry first, else the first deck
    const now = buttons.find(b => b.closest('li').classList.contains('carrying'));
    pick(now && now.dataset.model ? now : buttons.find(b => b.dataset.model) || buttons[0]);
}
