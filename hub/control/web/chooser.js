//  A page to choose one thing by looking at it (chooser_page.ts): the deck
//  someone carries, the look they wear. Without scripts each picture on the
//  strip is a button that chooses it. With them, one picked is first shown
//  on the stage above, in 3D and turning slowly (model_viewer.js), with its
//  words and credit, and the stage's button chooses it. The arrow keys step
//  along the strip; the stage is dark, or light by the viewer's own button
//  (for the visit: the viewer's scripts keep nothing in the browser).
//  On a page that only shows them (a node's models), each picture on the
//  strip is a link to its own page; with scripts it puts it on the stage.
//  A look whose file gives its wearer options (look_options.js) has them
//  under the stage once it's drawn, a list of choices for each: picked,
//  they're drawn at once, and sent with the button ("0,2,1"); the one worn
//  now starts as its wearer chose (the stage's data-options), another as
//  its gallery entry sets them (data-preset, by option name and choice
//  label). A look's parts have colours beside them, on the page that says
//  so (data-colours), as its options do; one with none set is as made. A tile from a gallery says how the stage shows it (data-show).

import { createModelViewer } from './model_viewer.js';

const stage = document.getElementById('chooser-stage');
const container = document.getElementById('model-viewer');
const about = document.getElementById('chooser-about');
const choice = document.getElementById('chooser-choice');
const choose = document.getElementById('chooser-choose');
const sources = [...document.querySelectorAll('.chooser-source')];
const optionBox = document.getElementById('chooser-options');
const optionList = document.getElementById('chooser-option-list');
const picks = document.getElementById('chooser-picks');
const colourBox = document.getElementById('chooser-colours');
const colourList = document.getElementById('chooser-colour-list');
const dyes = document.getElementById('chooser-dyes');
const buttons = [...document.querySelectorAll('.chooser-strip button, .chooser-strip a.chooser-tile')];
//  the models the viewer may show: the hub's, and those on nodes
const shown = model => model.startsWith('/assets/') || model.startsWith('/node/files/');
//  what a choice sends, or (only shown) names it
const valueOf = b => (b.dataset.value ?? b.closest('form').querySelector('input[type="hidden"]').value);

let viewer = null;

//  a tile's data, read as JSON; null where it isn't
const jsonOf = text => {
    try {
        return text ? JSON.parse(text) : null;
    } catch {
        return null;
    }
};

//  a preset (option name: choice label) as choices of |options|
const presetChoices = (options, preset) =>
    options.map(o => {
        const n = preset && 'string' === typeof preset[o.name] ? o.choices.findIndex(c => c.label === preset[o.name]) : -1;
        return n >= 0 ? n : 0;
    });
//  the choices now, and those of the one worn as it's worn
let chosen = [];
let worn = null;
//  its parts' colours, likewise ({part: '#rrggbb'}); null: not read yet
let colours = null;
let dyed = null;
const asText = c => JSON.stringify(Object.entries(c).sort());

//  the button: choosing another, or keeping new choices of the one worn
function showButton(current) {
    if (!choose) {
        return;
    }
    const changed = current && null !== worn && (chosen.join(',') !== worn.join(',') || (null !== dyed && asText(colours) !== asText(dyed)));
    choose.disabled = current && !changed;
    choose.textContent = changed ? 'Keep these choices' : current ? stage.dataset.chosen : stage.dataset.choose;
    if (picks) {
        picks.value = chosen.length ? chosen.join(',') : '';
    }
    if (dyes) {
        dyes.value = colours ? JSON.stringify(colours) : '';
    }
}

//  its options' choices under the stage, as |start| has them
function showOptions(options, start, current) {
    optionList.textContent = '';
    optionBox.hidden = !options.length;
    chosen = options.map((o, i) => (Number.isInteger(start[i]) && start[i] >= 0 && start[i] < o.choices.length ? start[i] : 0));
    worn = current ? chosen.slice() : null;
    options.forEach((o, i) => {
        const label = document.createElement('label');
        label.textContent = o.name;
        const select = document.createElement('select');
        o.choices.forEach((c, n) => {
            const option = document.createElement('option');
            option.value = String(n);
            option.textContent = c.label;
            select.append(option);
        });
        select.value = String(chosen[i]);
        select.addEventListener('change', () => {
            chosen[i] = Number(select.value);
            if (viewer) {
                viewer.choose(chosen);
            }
            showButton(current);
        });
        label.append(select);
        optionList.append(label);
    });
    showButton(current);
}

//  a colour for each of its |parts|, as |start| has them
function showColours(parts, start, current) {
    colourList.textContent = '';
    colourBox.hidden = !parts.length;
    colours = Object.fromEntries(parts.filter(p => Object.hasOwn(start, p)).map(p => [p, start[p]]));
    dyed = current ? { ...colours } : null;
    for (const part of parts) {
        const name = part.replace(/_/g, ' ');
        const label = document.createElement('label');
        const box = document.createElement('input');
        const made = document.createElement('button');
        const show = () => {
            const set = Object.hasOwn(colours, part);
            box.value = set ? colours[part] : '#808080';
            box.className = set ? '' : 'unset';
            box.title = set ? name : `${name}: as made`;
            made.hidden = !set;
        };
        const changed = () => {
            show();
            if (viewer) {
                viewer.colour(colours);
            }
            showButton(current);
        };
        box.type = 'color';
        box.addEventListener('input', () => {
            colours[part] = box.value;
            changed();
        });
        made.type = 'button';
        made.textContent = '×';
        made.title = `${name}: as made`;
        made.setAttribute('aria-label', made.title);
        made.addEventListener('click', () => {
            delete colours[part];
            changed();
            box.focus();
        });
        label.append(`${name} `, box);
        const one = document.createElement('span');
        one.append(label, made);
        colourList.append(one);
        show();
    }
    showButton(current);
}

//  one choice on the stage, and ready to be chosen
function pick(button) {
    for (const b of buttons) {
        b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    }
    const value = valueOf(button);
    const current = 'true' === button.dataset.current;
    if (choose) {
        choice.value = value;
    }
    //  no options until its file is read
    chosen = [];
    worn = null;
    colours = null;
    dyed = null;
    for (const box of [optionBox, colourBox]) {
        if (box) {
            box.hidden = true;
        }
    }
    showButton(current);
    const name = button.dataset.title || '';
    about.textContent = '';
    const title = document.createElement('strong');
    title.textContent = name;
    about.append(title, ': ' + button.querySelector('.chooser-words').textContent);
    if (button.dataset.description) {
        about.append(document.createElement('br'), button.dataset.description);
    }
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
        //  the one worn, as its wearer chose; else as its gallery entry sets
        const worn = current && stage.dataset.options ? stage.dataset.options.split(',').map(Number) : null;
        const preset = jsonOf(button.dataset.preset);
        const wornColours = (current && jsonOf(stage.dataset.colours)) || {};
        viewer = createModelViewer(container, model, {
            label: name,
            spin: true,
            backdrop: true,
            show: jsonOf(button.dataset.show),
            choices: worn || [],
            colours: wornColours,
            onReady: (options, parts) => {
                const start = worn || presetChoices(options, preset);
                if (!worn && preset && viewer) {
                    viewer.choose(start);
                }
                if (optionBox && optionList) {
                    showOptions(options, start, current);
                }
                if (colourBox && colourList) {
                    showColours(parts, wornColours, current);
                }
            },
        });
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
            //  the next one shown (the folder tree may hide some)
            let at = i + step;
            while (step && buttons[at] && buttons[at].closest('li').hidden) {
                at += step;
            }
            const next = buttons[at];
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

//  The folder tree (chooser_page.ts sectionTree): each line shows the
//  strip's sections it names, and hides the rest; All shows every one.
//  Each strip item belongs to the section its last heading started
const tree = document.querySelector('.chooser-tree');
const strip = document.querySelector('.chooser-strip');
if (tree && strip) {
    const items = [...strip.children];
    let section = -1;
    const sectionOf = items.map(li => {
        if (li.classList.contains('chooser-heading')) {
            section++;
        }
        return section;
    });
    const lines = [...tree.querySelectorAll('button[data-sections]')];
    const show = line => {
        const shown = new Set(line.dataset.sections.split(',').map(Number));
        items.forEach((li, k) => {
            li.hidden = !shown.has(sectionOf[k]);
        });
        for (const l of lines) {
            l.setAttribute('aria-pressed', l === line ? 'true' : 'false');
        }
        strip.scrollLeft = 0;
    };
    for (const line of lines) {
        line.addEventListener('click', () => show(line));
    }
    tree.hidden = false;
    show(lines[0]);
}
