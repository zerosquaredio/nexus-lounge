//  The script of the panel about someone (src/moderation_page.ts)
(function () {
    'use strict';
    var byId = function (id) { return document.getElementById(id); };
    var panel = byId('who-panel'), name = byId('who-name'), muteButton = byId('who-mute'), hushButton = byId('who-hush');
    var form = byId('who-report'), note = byId('who-note'), said = byId('who-said');
    var current = null, listeners = [], loudness = [], volumes = null;
    var avatar = byId('who-av'), sub = byId('who-sub'), volume = byId('who-volume'), volumeSaid = byId('who-volume-said');
    if (!panel) { return; }
    //  The card opens by what opened it (a name, a chip): under it, or over
    //  it where there's no room below; on a phone, a sheet along the
    //  bottom. Closing it puts one back on that name. In the world's frame
    //  where there is one, so it is in its full screen too
    var anchor = null, clicked = null, clickedAt = 0;
    document.addEventListener('click', function (e) { clicked = e.target; clickedAt = Date.now(); }, true);
    function place() {
        var host = document.getElementById('world') || document.body;
        if (panel.parentNode !== host) { host.appendChild(panel); }
        var r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : null;
        var w = panel.offsetWidth, h = panel.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, gap = 6;
        if (!r || (!r.width && !r.height)) { r = { left: (vw - w) / 2, right: (vw + w) / 2, top: vh / 3, bottom: vh / 3 }; }
        var top = r.bottom + gap;
        if (top + h > vh - 8 && r.top - gap - h > 8) { top = r.top - gap - h; }
        panel.style.top = Math.max(8, Math.min(top, vh - h - 8)) + 'px';
        panel.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
    }
    function hide(back) {
        if (panel.hidden) { return; }
        panel.hidden = true;
        current = null;
        disarm();
        if (back && anchor && anchor.isConnected && anchor.focus) { anchor.focus(); }
    }
    window.addEventListener('resize', function () { if (!panel.hidden) { place(); } });
    //  a press anywhere else closes it
    document.addEventListener('pointerdown', function (e) {
        if (!panel.hidden && !panel.contains(e.target) && !(anchor && anchor.contains && anchor.contains(e.target))) { hide(false); }
    });
    //  What reaches others (their sound off for everyone, sending them out,
    //  blocking them) asks for a second press, saying what it does
    var armed = null;
    function disarm() {
        if (!armed) { return; }
        armed.b.textContent = armed.text;
        armed.b.classList.remove('armed');
        clearTimeout(armed.timer);
        armed = null;
    }
    function sure(b) {
        if (!b.dataset.sure || (armed && armed.b === b)) { disarm(); return true; }
        disarm();
        armed = { b: b, text: b.textContent, timer: setTimeout(disarm, 5000) };
        b.textContent = b.dataset.sure + ' Press again';
        b.classList.add('armed');
        return false;
    }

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
            if (el.id) { img.id = el.id; }
            return img;
        }
        if ('IMG' === el.tagName) {
            var span = document.createElement('span');
            span.className = el.className;
            if (el.id) { span.id = el.id; }
            span.setAttribute('aria-hidden', 'true');
            el.replaceWith(span);
            el = span;
        }
        el.textContent = String(label || '?').replace(/^@/, '').charAt(0) || '?';
        return el;
    }

    //  how it went: green when done, red when not
    function tell(ok, text) {
        said.textContent = text;
        said.className = 'who-said notice ' + (ok ? 'ok' : 'bad');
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
        disarm();
        anchor = info.anchor || (clicked && Date.now() - clickedAt < 1000 ? (clicked.closest && clicked.closest('button, a, [data-did], li') || clicked) : document.activeElement);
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
        said.className = 'who-said notice';
        note.value = '';
        byId('who-report-box').open = false;
        showMutes(null);
        mutesNow().then(function (m) {
            if (current && current.person === person) { showMutes(m[person] || null); }
        });
        panel.hidden = false;
        place();
        (hushButton || muteButton).focus();
    }
    //  Whom one muted, and how ({ person: 'sound' | 'all' }): asked once,
    //  then kept up to date here
    var mutes = null;
    function mutesNow() {
        if (!mutes) {
            mutes = fetch('/space/mutes', { credentials: 'same-origin' })
                .then(function (r) { return r.ok ? r.json() : { mutes: {} }; })
                .then(function (j) { return j.mutes || {}; }, function () { return {}; });
        }
        return mutes;
    }
    //  the two toggles as they stand: |how| null (neither), 'sound' or 'all'
    //  (hidden altogether, their sound too: Mute their sound pressed and
    //  set aside until they're shown again)
    function showMutes(how) {
        muteButton.setAttribute('aria-pressed', 'all' === how ? 'true' : 'false');
        muteButton.disabled = false;
        if (hushButton) {
            hushButton.setAttribute('aria-pressed', how ? 'true' : 'false');
            hushButton.disabled = 'all' === how;
        }
    }
    //  |how|: 'on', all of them; 'sound', their sound alone; 'off', neither.
    //  Listeners told (person, how)
    function mute(how, done) {
        if (!current) { return; }
        var who = current, was = { all: muteButton.getAttribute('aria-pressed'), sound: hushButton && hushButton.getAttribute('aria-pressed') };
        muteButton.disabled = true;
        if (hushButton) { hushButton.disabled = true; }
        post('/space/mute', { person: who.person, mute: how }).then(function (r) {
            tell(r.ok, r.ok ? done : (r.body.error || 'That did not work.'));
            if (r.ok) {
                var now = 'off' === how ? null : 'sound' === how ? 'sound' : 'all';
                mutesNow().then(function (m) { if (now) { m[who.person] = now; } else { delete m[who.person]; } });
                if (current && current.person === who.person) { showMutes(now); }
                listeners.forEach(function (fn) { fn(who.person, how); });
            } else {
                showMutes('true' === was.all ? 'all' : 'true' === was.sound ? 'sound' : null);
            }
        }).catch(function () {
            tell(false, 'That did not work.');
            showMutes('true' === was.all ? 'all' : 'true' === was.sound ? 'sound' : null);
        });
    }
    muteButton.addEventListener('click', function () {
        if ('true' === muteButton.getAttribute('aria-pressed')) { return mute('off', 'Shown again: you see and hear them.'); }
        mute('on', 'Hidden: you no longer see or hear them.');
    });
    if (hushButton) {
        hushButton.addEventListener('click', function () {
            if ('true' === hushButton.getAttribute('aria-pressed')) { return mute('off', 'You hear them again.'); }
            mute('sound', "Their sound is muted: you won't hear them, and still see what they write.");
        });
    }
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!current) { return; }
        post('/space/report', { person: current.person, note: note.value }).then(function (r) {
            tell(r.ok, r.ok ? "Sent to this hub's admin. Thank you." : (r.body.error || 'That did not work.'));
            if (r.ok) { note.value = ''; }
        }).catch(function () { tell(false, 'That did not work.'); });
    });
    //  a sysop, in their board's rooms
    //  and the hub's admins, anywhere
    [['who-out', 'out', '/space/room', 'who-for'], ['who-block', 'block', '/space/room', 'who-for'],
     ['who-unblock', 'unblock', '/space/room', 'who-for'], ['who-a-out', 'out', '/space/admin', 'who-a-for'],
     ['who-a-block', 'block', '/space/admin', 'who-a-for'], ['who-a-unblock', 'unblock', '/space/admin', 'who-a-for'],
     ['who-a-respawn', 'respawn', '/space/admin', 'who-a-for']
    ].forEach(function (b) {
        var button = byId(b[0]);
        if (!button) { return; }
        button.addEventListener('click', function () {
            if (!current || !sure(button)) { return; }
            post(b[2], { person: current.person, 'do': b[1], 'for': (byId(b[3]) || { value: '' }).value }).then(function (r) {
                tell(r.ok, r.ok ? r.body.said : (r.body.error || 'That did not work.'));
            }).catch(function () { tell(false, 'That did not work.'); });
        });
    });
    //  in one's own places (H48): as typed, by their DID
    //  (and roles, H48 step 6: [id, command, its time's select, the role])
    [['who-p-kick', 'kick'], ['who-p-respawn', 'respawn'], ['who-p-ban', 'ban', 'who-p-for'], ['who-p-unban', 'unban'],
     ['who-p-spectator', 'role', 'who-p-for', 'spectator'], ['who-p-guest', 'role', '', 'guest'],
     ['who-a-spectator', 'role', 'who-a-for', 'spectator'], ['who-a-guest', 'role', '', 'guest']].forEach(function (b) {
        var button = byId(b[0]);
        if (!button) { return; }
        button.addEventListener('click', function () {
            if (!current || !sure(button) || 0 !== current.person.indexOf('person:did:')) { return; }
            var time = b[2] ? ' ' + byId(b[2]).value : '';
            post('/space/moderate', { command: b[1], text: current.person.slice(7) + (b[3] ? ' ' + b[3] : '') + time }).then(function (r) {
                tell(r.ok, r.ok ? r.body.said : (r.body.error || 'That did not work.'));
            }).catch(function () { tell(false, 'That did not work.'); });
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
                if (!r.ok) { tell(false, r.body.error || 'That did not work.'); }
            }).catch(function () { tell(false, 'That did not work.'); });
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
                            tell(r.ok, r.ok ? r.body.said : (r.body.error || 'That did not work.'));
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
                if (!current || !sure(b)) { return; }
                var who = current.person;
                post('/space/soundban', { person: who, scope: b.dataset.scope, place: current.place || '', 'for': byId('who-s-for').value, reason: byId('who-s-why').value })
                    .then(function (r) {
                        tell(r.ok, r.ok ? r.body.said : (r.body.error || 'That did not work.'));
                        soundFor(who);
                    }).catch(function () { tell(false, 'That did not work.'); });
            });
        });
    }
    byId('who-close').addEventListener('click', function () { hide(true); });
    document.addEventListener('keydown', function (e) { if ('Escape' === e.key && !panel.hidden) { e.preventDefault(); hide(true); } });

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
