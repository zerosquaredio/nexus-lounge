//  Pages for those who look after places and people (build_voice.md §2f,
//  part 5), each a page of its own beside the map:
//
//  - Your places (/space/places): a panel for each place one has the say
//    over (its owners; a board's sysop its rooms), who is there now, its
//    own sound (room volume, voices off) and whose sound is off there. The
//    hub's admins and moderators have the say over every place, so theirs
//    is All places.
//  - Everyone (/space/everyone): for the hub's admins and moderators,
//    everyone in the common space now and lately, wherever they are, and
//    whose sound is off on the whole hub.
//
//  Both ask the hub every few seconds (their .json), and open the shared
//  person card (moderation_page.ts) from a name, with its powers.

export const PlacesPath = '/space/places';
export const EveryonePath = '/space/everyone';
export const PlacesScriptPath = '/space/places.js';

//  |all|: the viewer has the say over every place (an admin or moderator)
//  |panel|: the person card (moderation_page.ts)
export function placesBody(all: boolean, panel: string): string {
    return `<p>${
        all
            ? "Every place on the hub, as this hub's admin or moderator: who is there now, its sound, and whose sound is off there."
            : 'The places you have the say over: who is there now, its sound, and whose sound is off there.'
    } Press a name for their card. This page follows as people come and go.${all ? ` <a href="${EveryonePath}">Everyone</a> lists everyone, wherever they are.` : ''}</p>
<noscript><p class="warn">This page needs its script.</p></noscript>
<p id="pl-said" role="status" class="dim">Asking the hub…</p>
<section id="pl-mine" aria-label="Your bans in all your places" hidden><h2>Sound off in all your places</h2><ul id="pl-mine-list" class="plain"></ul></section>
<div id="pl-places"></div>
${panel}
${PlacesStyle}
<script src="${PlacesScriptPath}" defer></script>`;
}

export function everyoneBody(panel: string): string {
    return `<p>Everyone in the hub's common space now, and those who left in the last hour, wherever they are. Press a
name for their card: their sound off on the whole hub, sent to the entryway, or kept out of the space for a time.
<a href="${PlacesPath}">All places</a> has each place's own sound.</p>
<noscript><p class="warn">This page needs its script.</p></noscript>
<p id="ev-said" role="status" class="dim">Asking the hub…</p>
<section aria-label="In the space now"><h2>In the space now <span id="ev-count" class="dim"></span></h2><ul id="ev-now" class="people-list"></ul></section>
<section aria-label="Left lately"><h2>Left in the last hour</h2><ul id="ev-lately" class="people-list"></ul></section>
<section aria-label="Sound off on the hub"><h2>Sound off on the whole hub</h2><ul id="ev-bans" class="plain"></ul></section>
<section aria-label="Kept out"><h2>Kept out of the space</h2><ul id="ev-blocks" class="plain"></ul></section>
${panel}
${PlacesStyle}
<script src="${PlacesScriptPath}" defer></script>`;
}

const PlacesStyle = `<style>
.place-card { border: 1px solid var(--line); border-radius: 6px; padding: .5rem .8rem; margin: .75rem 0; max-width: 48rem; }
.place-card h2 { margin: .2rem 0 .4rem; font-size: 1.1rem; }
.place-card .sound { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .4rem 0; }
.place-card .sound input[type=range] { width: 10rem; }
ul.plain { list-style: none; padding: 0; margin: .3rem 0; }
ul.plain li { margin: .2rem 0; }
ul.plain button, .place-card button { margin-left: .4rem; }
</style>`;

export const PlacesScript = String.raw`(function () {
    'use strict';
    var byId = function (id) { return document.getElementById(id); };
    var EveryMs = 5000;
    function post(path, fields) {
        return fetch(path, { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(fields) })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (body) { return { ok: r.ok, body: body }; }); });
    }
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) { e.className = cls; }
        if (undefined !== text) { e.textContent = text; }
        return e;
    }
    function when(iso) { return iso ? String(iso).slice(0, 16).replace('T', ' ') + ' UTC' : ''; }
    function render(list, people, place) {
        if (window.hubPeople) {
            window.hubPeople.render(list, people.map(function (p) { return Object.assign({}, p, place ? { place: place } : {}); }));
        }
    }
    //  a ban one may lift, as a line with its button
    function banLine(b, said, again) {
        var li = el('li', '', 'Sound off for ' + b.label + ' ' + b.where + (b.until ? ' until ' + when(b.until) : '') + ' (by ' + b.by + (b.reason ? ': ' + b.reason : '') + ')');
        var lift = el('button', '', 'Let them be heard');
        lift.type = 'button';
        lift.addEventListener('click', function () {
            lift.disabled = true;
            post('/space/soundban', { lift: String(b.id) }).then(function (r) { said(r.ok ? r.body.said : (r.body.error || 'That did not work.')); again(); });
        });
        li.appendChild(lift);
        return li;
    }

    //  ── Your places ──
    var holder = byId('pl-places');
    if (holder) {
        var cards = {};
        var plSaid = function (t) { byId('pl-said').textContent = t; };
        var card = function (p) {
            var c = el('section', 'place-card');
            c.setAttribute('aria-label', p.title);
            c.appendChild(el('h2', '', p.title));
            var state = el('p', 'dim');
            c.appendChild(state);
            var list = el('ul', 'people-list');
            c.appendChild(list);
            var nobody = el('p', 'dim', 'Nobody is here now.');
            c.appendChild(nobody);
            //  its sound: volume, voices off, for how long
            var form = el('p', 'sound');
            var vol = document.createElement('input');
            vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.step = '5'; vol.value = '100';
            vol.setAttribute('aria-label', 'Room volume for ' + p.title);
            var volSaid = el('span', 'dim', '100%');
            vol.addEventListener('input', function () { volSaid.textContent = vol.value + '%'; });
            var offLabel = el('label');
            var off = document.createElement('input');
            off.type = 'checkbox';
            offLabel.appendChild(off);
            offLabel.appendChild(document.createTextNode(' voices off'));
            var lasting = document.createElement('select');
            lasting.setAttribute('aria-label', 'For how long');
            [['1h', 'for an hour'], ['2h', 'for two hours'], ['1d', 'for a day'], ['forever', 'until changed']].forEach(function (o) {
                var op = el('option', '', o[1]); op.value = o[0]; lasting.appendChild(op);
            });
            lasting.value = 'forever';
            var apply = el('button', '', 'Set its sound');
            apply.type = 'button';
            var reset = el('button', '', 'As it is');
            reset.type = 'button';
            reset.title = 'Voices on, at full';
            var send = function (fields) {
                post('/space/place/sound', Object.assign({ place: p.id }, fields)).then(function (r) {
                    plSaid(r.ok ? p.title + ': ' + r.body.said : (r.body.error || 'That did not work.'));
                    ask();
                });
            };
            apply.addEventListener('click', function () { send({ volume: vol.value, off: off.checked ? 'yes' : 'no', 'for': lasting.value }); });
            reset.addEventListener('click', function () { send({ volume: '100', off: 'no' }); });
            form.appendChild(el('span', '', 'Room volume'));
            form.appendChild(vol); form.appendChild(volSaid); form.appendChild(offLabel); form.appendChild(lasting);
            form.appendChild(apply); form.appendChild(reset);
            c.appendChild(form);
            var bans = el('ul', 'plain');
            c.appendChild(bans);
            holder.appendChild(c);
            return { c: c, state: state, list: list, nobody: nobody, bans: bans, vol: vol, volSaid: volSaid, off: off, set: false };
        };
        var ask = function () {
            fetch('/space/places.json', { credentials: 'same-origin' })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || 'The hub could not say.'); } return j; }); })
                .then(function (j) {
                    plSaid(j.places.length ? '' : "You don't have the say over any place.");
                    var seen = {};
                    j.places.forEach(function (p) {
                        seen[p.id] = true;
                        var k = cards[p.id] || (cards[p.id] = card(p));
                        var s = p.sound;
                        k.state.textContent = (s ? (s.off ? 'Voices are off here' : 'Voices are at ' + s.volume + '%') + ' (set by ' + s.by + (s.until ? ', until ' + when(s.until) : '') + ').' : 'Its sound is as it is.') + ' ' + p.people.length + ' here.';
                        //  the controls follow the hub's until one changes them
                        if (!k.set || document.activeElement !== k.vol) {
                            k.vol.value = String(s ? s.volume : 100);
                            k.volSaid.textContent = k.vol.value + '%';
                            k.off.checked = !!(s && s.off);
                            k.set = true;
                        }
                        render(k.list, p.people, p.id);
                        k.nobody.hidden = p.people.length > 0;
                        k.bans.textContent = '';
                        p.bans.forEach(function (b) { k.bans.appendChild(banLine(b, plSaid, ask)); });
                    });
                    Object.keys(cards).forEach(function (id) { if (!seen[id]) { cards[id].c.remove(); delete cards[id]; } });
                    var mine = byId('pl-mine-list');
                    mine.textContent = '';
                    (j.mine || []).forEach(function (b) { mine.appendChild(banLine(b, plSaid, ask)); });
                    byId('pl-mine').hidden = !(j.mine || []).length;
                })
                .catch(function (e) { plSaid(e.message || 'The hub could not say.'); });
        };
        ask();
        setInterval(function () { if (!document.hidden) { ask(); } }, EveryMs);
    }

    //  ── Everyone ──
    var now = byId('ev-now');
    if (now) {
        var evSaid = function (t) { byId('ev-said').textContent = t; };
        var askAll = function () {
            fetch('/space/everyone.json', { credentials: 'same-origin' })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || 'The hub could not say.'); } return j; }); })
                .then(function (j) {
                    evSaid('');
                    byId('ev-count').textContent = '(' + j.now.length + ')';
                    render(now, j.now);
                    render(byId('ev-lately'), j.lately);
                    var bans = byId('ev-bans');
                    bans.textContent = '';
                    j.bans.forEach(function (b) { bans.appendChild(banLine(b, evSaid, askAll)); });
                    if (!j.bans.length) { bans.appendChild(el('li', 'dim', 'Nobody.')); }
                    var blocks = byId('ev-blocks');
                    blocks.textContent = '';
                    j.blocks.forEach(function (b) {
                        var li = el('li', '', b.label + (b.until ? ' until ' + when(b.until) : ' for good') + (b.reason ? ' (' + b.reason + ')' : ''));
                        if (b.person) {
                            var un = el('button', '', 'Let back in');
                            un.type = 'button';
                            un.addEventListener('click', function () {
                                un.disabled = true;
                                post('/space/admin', { person: b.person, 'do': 'unblock' }).then(function (r) { evSaid(r.ok ? r.body.said : (r.body.error || 'That did not work.')); askAll(); });
                            });
                            li.appendChild(un);
                        }
                        blocks.appendChild(li);
                    });
                    if (!j.blocks.length) { blocks.appendChild(el('li', 'dim', 'Nobody.')); }
                })
                .catch(function (e) { evSaid(e.message || 'The hub could not say.'); });
        };
        askAll();
        setInterval(function () { if (!document.hidden) { askAll(); } }, EveryMs);
    }
})();
`;
