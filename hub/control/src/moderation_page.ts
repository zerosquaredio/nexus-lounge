//  Muting and reporting from the hub's pages (hub plan H18): a small panel
//  for one person, opened from the map or the chat. Muting hides them from
//  you alone; a report goes to the hub's admin with what was said in the
//  room in the last few minutes. Names only ever reach the page as text.
//
//  The people panel and a person's card (build_voice.md §2f, part 2): the
//  panel is a list of people as buttons (hubPeople.render), each opening
//  their card (hubWho.show): their picture, name and where they are, how
//  loud they are for you, muting them or their sound, reporting them, and
//  an owner's or admin's powers. Shared by the map, the chat and the
//  listening page, so they look and work alike (H44).

export const WhoScriptPath = '/space/who.js';

//  |owner|: the board whose rooms the viewer is the sysop of, if any: its
//  sysop may send someone out of them, and keep them out
//  (build_board_places.md §1.6)
//  |hub|: the viewer is one of the hub's admins, who may send anyone to
//  the entryway and block them from the common space, or one of its
//  moderators, who may do the same, keeping out for a week at most
//  |voice|: the hub has voice, so their sound alone may be muted
//  (build_voice.md §2f): not heard, their words still shown
//  |keepOut|: the viewer may keep people out of |owner|'s rooms (its
//  sysops), not only send them out (those given room rights)
export function whoPanel(reportMinutes: number, owner: string | null = null, hub: 'admin' | 'moderator' | null = null, voice = false, keepOut = true): string {
    const board = owner?.replace(/[^a-z0-9-]/g, '') ?? '';
    const lasting = (id: string, forGood = true) => `<label for="${id}" class="sr">For how long</label> <select id="${id}">
<option value="1h">for an hour</option><option value="1d" selected>for a day</option>
<option value="7d">for a week</option>${forGood ? '<option value="forever">for good</option>' : ''}</select>`;
    const own = owner
        ? `<p id="who-owner">In ${board}'s rooms:
<button type="button" id="who-out" class="danger">Send out</button>
${
              keepOut
                  ? `${lasting('who-for')}
<button type="button" id="who-block" class="danger">Keep out</button>
<button type="button" id="who-unblock">Let back in</button>
<a href="/space/reports">Reports in your rooms</a>`
                  : ''
          }</p>`
        : '';
    const hubAdmin = hub
        ? `<p id="who-admin">As this hub's ${hub}:
<button type="button" id="who-a-out" class="danger">Send to the entryway</button>
${lasting('who-a-for', 'admin' === hub)}
<button type="button" id="who-a-block" class="danger">Block from the space</button>
<button type="button" id="who-a-unblock">Unblock</button></p>`
        : '';
    return `<style>
.who-panel { border: 1px solid var(--line); border-radius: 6px; padding: .6rem .8rem; margin: .75rem 0; max-width: 36rem; }
.who-panel p { margin: .4rem 0; }
.who-panel textarea { width: 100%; box-sizing: border-box; }
.who-head { display: flex; align-items: center; gap: .7rem; }
.who-head .who-names { flex: 1; min-width: 0; }
.who-head .who-names strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who-head .who-x { margin: 0; }
.who-vol { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
.who-vol input { flex: 1; min-width: 8rem; max-width: 16rem; }
.who-acts button { margin: 0 .3rem .3rem 0; }
.av { width: 1.7rem; height: 1.7rem; border-radius: 50%; flex: none; object-fit: cover; display: inline-grid; place-items: center;
  background: var(--line); color: var(--fg); font-size: .85rem; font-weight: bold; text-transform: uppercase; }
.av.big { width: 3rem; height: 3rem; font-size: 1.3rem; }
button.who { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer;
  text-decoration: underline dotted; }
.people-list { list-style: none; margin: .3rem 0 .6rem; padding: 0; display: flex; flex-wrap: wrap; gap: .35rem; }
.person { display: inline-flex; align-items: center; gap: .45rem; margin: 0; padding: .15rem .65rem .15rem .2rem; border: 1px solid var(--line);
  border-radius: 999px; background: none; color: inherit; font: inherit; cursor: pointer; }
button.person:hover, button.person:focus-visible { border-color: var(--accent); }
.person.speaking { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.person.you { cursor: default; }
.person .mark { color: var(--dim); font-size: .8em; }
</style>
<div id="who-panel" class="who-panel" role="dialog" aria-labelledby="who-name" hidden>
<div class="who-head"><span id="who-av" class="av big" aria-hidden="true"></span>
<div class="who-names"><strong id="who-name"></strong><span id="who-sub" class="dim"></span></div>
<button type="button" id="who-close" class="who-x">Close</button></div>
${voice ? '<p class="who-vol"><label for="who-volume">Their volume, for you</label> <input id="who-volume" type="range" min="0" max="2" step="0.05" value="1"> <span id="who-volume-said" class="dim">100%</span></p>\n' : ''}<p class="who-acts">${voice ? '<button type="button" id="who-hush" title="Not heard; what they type or say is still shown">Mute their sound</button> ' : ''}<button type="button" id="who-mute">Mute</button></p>
${voice ? `<div id="who-sound" class="who-sound" hidden>
<p id="who-sound-bans"></p>
<p id="who-sound-set"><span>Turn their sound off</span> (they still hear, and type):
<button type="button" class="who-s danger" data-scope="here" hidden>Here</button>
<button type="button" class="who-s danger" data-scope="mine" hidden>In all your places</button>
<button type="button" class="who-s danger" data-scope="hub" hidden>On the whole hub</button>
<label for="who-s-for" class="sr">For how long</label> <select id="who-s-for"><option value="1h">for an hour</option><option value="1d">for a day</option><option value="7d">for a week</option><option value="forever" selected>until lifted</option></select>
<label for="who-s-why" class="sr">Why (they're told)</label> <input id="who-s-why" maxlength="300" placeholder="Why (they're told)"></p>
</div>
` : ''}${own}
${hubAdmin}
<form id="who-report"><label for="who-note">Report them to this hub's admin:</label>
<textarea id="who-note" maxlength="1000" rows="3" required></textarea>
<button>Send report</button></form>
<p id="who-said" role="status"></p>
<p class="hint">Muting hides them from you only, here and in BBS doors; they aren't told.${voice ? ' Muting their sound only stops you hearing them.' : ''} Unmute them
from your profile. A report goes to this hub's admin, with what was said in the chat room in the last
${reportMinutes} minutes.</p>
</div>
<script src="${WhoScriptPath}" defer></script>`;
}

export const WhoScript = String.raw`(function () {
    'use strict';
    var byId = function (id) { return document.getElementById(id); };
    var panel = byId('who-panel'), name = byId('who-name'), muteButton = byId('who-mute'), hushButton = byId('who-hush');
    var form = byId('who-report'), note = byId('who-note'), said = byId('who-said');
    var current = null, listeners = [], loudness = [], volumes = null;
    var avatar = byId('who-av'), sub = byId('who-sub'), volume = byId('who-volume'), volumeSaid = byId('who-volume-said');
    if (!panel) { return; }

    //  a person's face: their picture where the hub has one, else the first
    //  letter of their name (pictures only from the hub's own paths)
    var Pictured = /^\/(?:pictures|assets)\/[0-9a-f]{64}$/;
    function face(el, label, picture) {
        el.textContent = '';
        if (picture && Pictured.test(picture)) {
            var img = document.createElement('img');
            img.src = picture;
            img.alt = '';
            img.className = el.className;
            img.setAttribute('aria-hidden', 'true');
            el.replaceWith(img);
            img.id = el.id;
            return img;
        }
        if ('IMG' === el.tagName) {
            var span = document.createElement('span');
            span.className = el.className;
            span.id = el.id;
            span.setAttribute('aria-hidden', 'true');
            el.replaceWith(span);
            el = span;
        }
        el.textContent = String(label || '?').replace(/^@/, '').charAt(0) || '?';
        return el;
    }

    function post(path, fields) {
        return fetch(path, { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(fields) })
            .then(function (r) {
                return r.json().catch(function () { return {}; }).then(function (body) { return { ok: r.ok, body: body }; });
            });
    }
    //  |info|: what the page knows of them: { picture, sub } (sub: where
    //  they are, what else they're on)
    function show(person, label, info) {
        info = info || {};
        current = { person: person, label: label, place: info.place || '' };
        soundFor(person);
        name.textContent = label;
        avatar = face(avatar, label, info.picture);
        sub.textContent = info.sub || '';
        if (volume) {
            volume.disabled = true;
            levels().then(function (v) {
                if (!current || current.person !== person) { return; }
                setSlider(undefined === v[person] ? 1 : v[person]);
                volume.disabled = false;
            });
        }
        said.textContent = '';
        note.value = '';
        muteButton.disabled = false;
        if (hushButton) { hushButton.disabled = false; }
        panel.hidden = false;
        muteButton.focus();
    }
    //  |how|: 'on', all of them; 'sound', their sound alone. Listeners told
    //  (person, how)
    function mute(button, how, done) {
        if (!current) { return; }
        var who = current;
        button.disabled = true;
        post('/space/mute', { person: who.person, mute: how }).then(function (r) {
            said.textContent = r.ok ? done : (r.body.error || 'That did not work.');
            if (r.ok) { listeners.forEach(function (fn) { fn(who.person, how); }); }
            else { button.disabled = false; }
        }).catch(function () { said.textContent = 'That did not work.'; button.disabled = false; });
    }
    muteButton.addEventListener('click', function () { mute(muteButton, 'on', 'Muted: they are hidden from you.'); });
    if (hushButton) {
        hushButton.addEventListener('click', function () { mute(hushButton, 'sound', "Their sound is muted: you won't hear them, and still see what they write."); });
    }
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!current) { return; }
        post('/space/report', { person: current.person, note: note.value }).then(function (r) {
            said.textContent = r.ok ? "Sent to this hub's admin. Thank you." : (r.body.error || 'That did not work.');
            if (r.ok) { note.value = ''; }
        }).catch(function () { said.textContent = 'That did not work.'; });
    });
    //  a sysop, in their board's rooms
    //  and the hub's admins, anywhere
    [['who-out', 'out', '/space/room', 'who-for'], ['who-block', 'block', '/space/room', 'who-for'],
     ['who-unblock', 'unblock', '/space/room', 'who-for'], ['who-a-out', 'out', '/space/admin', 'who-a-for'],
     ['who-a-block', 'block', '/space/admin', 'who-a-for'], ['who-a-unblock', 'unblock', '/space/admin', 'who-a-for']
    ].forEach(function (b) {
        var button = byId(b[0]);
        if (!button) { return; }
        button.addEventListener('click', function () {
            if (!current) { return; }
            post(b[2], { person: current.person, 'do': b[1], 'for': (byId(b[3]) || { value: '' }).value }).then(function (r) {
                said.textContent = r.ok ? r.body.said : (r.body.error || 'That did not work.');
            }).catch(function () { said.textContent = 'That did not work.'; });
        });
    });
    //  ── How loud they are, for oneself (build_voice.md §2f): heard at once
    //  by the page's voice, kept on the hub when let go
    function levels() {
        if (!volumes) {
            volumes = fetch('/space/volumes', { credentials: 'same-origin' })
                .then(function (r) { return r.ok ? r.json() : { volumes: {} }; })
                .then(function (j) { return j.volumes || {}; }, function () { return {}; });
        }
        return volumes;
    }
    function setSlider(v) {
        volume.value = String(v);
        volumeSaid.textContent = 0 === Number(v) ? 'silent' : Math.round(Number(v) * 100) + '%';
    }
    if (volume) {
        volume.addEventListener('input', function () {
            if (!current) { return; }
            var who = current.person, v = Number(volume.value);
            setSlider(v);
            loudness.forEach(function (fn) { fn(who, v); });
        });
        volume.addEventListener('change', function () {
            if (!current) { return; }
            var who = current.person, v = Number(volume.value);
            levels().then(function (all) { all[who] = v; });
            post('/space/volume', { person: who, volume: String(v) }).then(function (r) {
                if (!r.ok) { said.textContent = r.body.error || 'That did not work.'; }
            }).catch(function () { said.textContent = 'That did not work.'; });
        });
    }
    //  ── Their sound off, by those with the say (build_voice.md §2f): what
    //  the hub says one may do, and the bans one may lift
    var soundBox = byId('who-sound');
    function soundFor(person) {
        if (!soundBox) { return; }
        soundBox.hidden = true;
        if (0 !== person.indexOf('person:did:')) { return; }
        //  |place|: the place a page is about (Your places), else where one stands
        var place = current && current.place ? '&place=' + encodeURIComponent(current.place) : '';
        fetch('/space/soundban?person=' + encodeURIComponent(person) + place, { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                if (!j || !current || current.person !== person) { return; }
                var any = j.may.here || j.may.mine || j.may.hub || j.bans.length;
                soundBox.hidden = !any;
                [].forEach.call(soundBox.querySelectorAll('.who-s'), function (b) {
                    b.hidden = !j.may[b.dataset.scope];
                    if ('here' === b.dataset.scope) { b.textContent = current.place && j.title ? 'In ' + j.title : 'Here'; }
                });
                byId('who-sound-set').hidden = !(j.may.here || j.may.mine || j.may.hub);
                var list = byId('who-sound-bans');
                list.textContent = '';
                j.bans.forEach(function (b) {
                    var line = document.createElement('span');
                    line.textContent = 'Their sound is off ' + b.where + (b.until ? ' until ' + String(b.until).slice(0, 16).replace('T', ' ') + ' UTC' : '') + ' (by ' + b.by + (b.reason ? ': ' + b.reason : '') + ') ';
                    var lift = document.createElement('button');
                    lift.type = 'button';
                    lift.textContent = 'Let them be heard';
                    lift.addEventListener('click', function () {
                        post('/space/soundban', { lift: String(b.id) }).then(function (r) {
                            said.textContent = r.ok ? r.body.said : (r.body.error || 'That did not work.');
                            soundFor(person);
                        });
                    });
                    line.appendChild(lift);
                    list.appendChild(line);
                    list.appendChild(document.createElement('br'));
                });
            }, function () {});
    }
    if (soundBox) {
        [].forEach.call(soundBox.querySelectorAll('.who-s'), function (b) {
            b.addEventListener('click', function () {
                if (!current) { return; }
                var who = current.person;
                post('/space/soundban', { person: who, scope: b.dataset.scope, place: current.place || '', 'for': byId('who-s-for').value, reason: byId('who-s-why').value })
                    .then(function (r) {
                        said.textContent = r.ok ? r.body.said : (r.body.error || 'That did not work.');
                        soundFor(who);
                    }).catch(function () { said.textContent = 'That did not work.'; });
            });
        });
    }
    byId('who-close').addEventListener('click', function () { panel.hidden = true; current = null; });
    document.addEventListener('keydown', function (e) { if ('Escape' === e.key && !panel.hidden) { panel.hidden = true; current = null; } });

    //  ── The people panel: |people|, [{ id, label, picture, sub, speaking,
    //  hushed, you }], as buttons in |list| (a <ul>), each opening their card
    function render(list, people) {
        list.textContent = '';
        people.forEach(function (p) {
            var li = document.createElement('li');
            var b = document.createElement(p.you ? 'span' : 'button');
            b.className = 'person' + (p.speaking ? ' speaking' : '') + (p.you ? ' you' : '');
            var av = document.createElement('span');
            av.className = 'av';
            b.appendChild(av);
            face(av, p.label, p.picture);
            b.appendChild(document.createTextNode(p.label));
            var marks = [p.you ? 'you' : '', p.speaking ? 'speaking' : '', p.hushed ? 'sound muted' : ''].filter(Boolean);
            if (marks.length) {
                var m = document.createElement('span');
                m.className = 'mark';
                m.textContent = '(' + marks.join(', ') + ')';
                b.appendChild(m);
            }
            if (!p.you) {
                b.type = 'button';
                b.title = 'Their card: volume, mute, report';
                b.addEventListener('click', function () { show(p.id, p.label, p); });
            }
            li.appendChild(b);
            list.appendChild(li);
        });
    }
    window.hubWho = {
        show: show,
        onMute: function (fn) { listeners.push(fn); },
        onVolume: function (fn) { loudness.push(fn); },
    };
    window.hubPeople = { render: render };
})();
`;
