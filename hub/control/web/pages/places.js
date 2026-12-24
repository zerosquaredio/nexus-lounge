//  The script of Your places, All places and Everyone (src/places_page.ts),
//  after web/pages/room_sound.js
(function () {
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
            //  its sound: the shared control (room_sound.ts)
            var sound = roomSoundControl(p.title, function (fields) {
                return post('/space/place/sound', Object.assign({ place: p.id }, fields)).then(function (r) {
                    ask();
                    return r.ok ? r.body.said : (r.body.error || 'That did not work.');
                });
            });
            c.appendChild(sound.el);
            var bans = el('ul', 'plain');
            c.appendChild(bans);
            holder.appendChild(c);
            return { c: c, state: state, list: list, nobody: nobody, bans: bans, sound: sound };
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
                        k.sound.show(s);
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
