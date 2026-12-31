//  Voice on the page: the room's voices, what is said written down and spoken, the
//  people panel, faces, and a place's own sound.
//  Part of the map's script (map.js says how they go together).

//  ── Voice in places (build_voice.md §2a, voice/space_voice.js): the
//  room of the place one stands in, heard from where each speaker
//  stands; the mic off till pressed. Shown where the hub has voice and
//  one is in the world
var voiceBar = byId('voice-bar'), voiceBtn = byId('voice-on'), micBtn = byId('voice-mic'), voiceSaid = byId('voice-said');
var voice = null, voicePlace = null, voiceSpeaking = {}, voiceTold = false, voiceNaming = false;
function voiceSay(text) { voiceSaid.textContent = text; }
//  How joining goes (space_voice.js tell): joining, on (the mic and
//  the Talk key shown only now), or failed: Voice not pressed, why in
//  red, and Try again
var voiceRetry = byId('voice-retry'), voiceTalk = byId('voice-talk');
function voiceState(st) {
    voiceBar.dataset.state = st || '';
    voiceRetry.hidden = 'failed' !== st;
    voiceSaid.classList.toggle('bad', 'failed' === st);
    micBtn.hidden = 'on' !== st;
    var key = (controls.keys.talk || KeyDefaults.talk || [])[0];
    voiceTalk.hidden = 'on' !== st || !key;
    if (key) { voiceTalk.textContent = 'or hold ' + key.replace(/^Key/, '').replace(/^Digit/, '') + ' to talk'; }
    if ('joining' === st && !voiceSaid.textContent) { voiceSay('Joining…'); }
    if ('on' === st && 'Joining…' === voiceSaid.textContent) { voiceSay(''); }
}
function voiceFailed() {
    var why = voiceSaid.textContent || 'Voice did not start.';
    voiceOff();
    voiceSay(why);
    voiceState('failed');
}
voiceRetry.addEventListener('click', function () { voiceOn(); });
//  a pass into a room of the place one stands in, from the hub at |path|:
//  its voices', or its screens'; |sorry|, said where the hub says no more
function hubPass(path, sorry) {
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || sorry); } return j; }); });
}
function voicePass() { return hubPass('/space/voice/pass', 'Voice is not available right now.'); }
//  where one hears from: the 3D view's camera, else one's own spot,
//  facing the way one faces (degrees clockwise from north, -z)
function voiceEars() {
    if (view3d && view3d.ears) { var e = view3d.ears(); if (e) { return e; } }
    var mine = standing(), zone = mine && state.entities.get(mine.place);
    if (!mine || !mine.at || !zone) { return null; }
    var p = posAt(mine, zone), f = (mine.facing || 0) * Math.PI / 180;
    return { x: p.x, y: (p.y || 0) + 1.6, z: p.z, ahead: { x: Math.sin(f), y: 0, z: -Math.cos(f) } };
}
//  a speaker's spot, where they stand in one's own place
function voiceWhere(did) {
    var mine = standing(), found = null;
    if (!mine) { return null; }
    state.presence.forEach(function (p) { if (p.person === 'person:' + did && 'world' === p.source && p.place === mine.place && p.at) { found = p; } });
    var zone = found && state.entities.get(found.place);
    return found && zone ? posAt(found, zone) : null;
}
//  who's speaking, in the bar's line: each name (but one's own) a
//  button opening the mute and report panel, so a noisy speaker is
//  muted in one press more (build_voice.md §2f). False: nobody
function voiceNames(dids) {
    var found = dids.map(function (d) { var e = state && state.entities.get('person:' + d); return e ? { id: 'person:' + d, label: e.label } : null; }).filter(Boolean);
    if (!found.length) { return false; }
    voiceSaid.textContent = '';
    found.forEach(function (x, i) {
        if (i) { voiceSaid.appendChild(document.createTextNode(', ')); }
        if (x.id === you || !window.hubWho) { voiceSaid.appendChild(document.createTextNode(x.label)); return; }
        var b = html('button', x.label, 'who');
        b.type = 'button';
        b.title = 'Mute or report';
        b.addEventListener('click', function () { window.hubWho.show(x.id, x.label); });
        voiceSaid.appendChild(b);
    });
    voiceSaid.appendChild(document.createTextNode(1 === found.length ? ' is speaking' : ' are speaking'));
    return true;
}
//  their sound (or all of them) muted from the panel: not heard from
//  now on (asked once voice is on: the panel's script loads after this)
var voiceHushing = false;
function voiceHearMutes() {
    if (voiceHushing || !window.hubWho) { return; }
    voiceHushing = true;
    window.hubWho.onMute(function (person, how) {
        if (voice && 0 === person.indexOf('person:did:')) { voice.hush(person.slice(7), 'off' !== how); }
        if (state) { draw(); }
    });
    //  their volume, heard at once while the slider moves
    if (window.hubWho.onVolume) {
        window.hubWho.onVolume(function (person, v) {
            if (voice && 0 === person.indexOf('person:did:')) { voice.level(person.slice(7), v); }
        });
    }
}
//  ── Spoken lines (build_voice.md §2b, voice/space_words.js): while the
//  mic is on, what one says is written down in this browser and said in
//  the place's chat as one's own ("says aloud, …"); where it isn't
//  written down, text readers are told one is speaking
var micWords = null;
function voiceSend(body) {
    return fetch('/space/voice/said', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body })
        .then(function (r) { if (409 === r.status) { return r.json().then(function (j) { voiceSay(j.error || ''); }); } });
}
//  (voice/mic_words.js, shared with the listening page)
function voiceMic(track, context, w) {
    if (!micWords && (!track || !w)) { return; }
    (micWords ? Promise.resolve(micWords) : import('/voice/mic_words.js').then(function (m) {
        if (!voice) { return null; }
        micWords = micWords || new m.MicWords({
            said: function (text) { return voiceSend('text=' + encodeURIComponent(text)); },
            unwritten: function () { return voiceSend('unwritten=yes'); },
            say: voiceSay,
        });
        return micWords;
    })).then(function (mw) { if (mw && voice) { mw.mic(track, context, w); } }).catch(function () {
        voiceSay("Your words can't be written down here.");
    });
}
//  ── Typed lines spoken (build_voice.md §2e, voice/speak_lines.js): a
//  line someone types here, as the hub sends it, spoken from where they
//  stand while voice is on
var speakLines = null;
function voiceLine(message) {
    if (!voice) { return; }
    (speakLines ? Promise.resolve(speakLines) : import('/voice/speak_lines.js').then(function (m) {
        speakLines = speakLines || new m.SpeakLines({ voice: function () { return voice; }, say: voiceSay });
        return speakLines;
    })).then(function (s) { if (voice) { s.line(message); } }).catch(function () {});
}
function voiceOff() {
    if (speakLines) { speakLines.stop(); speakLines = null; }
    if (micWords) { micWords.stop(); micWords = null; }
    //  let go first: stopping tells the page nobody's speaking, which
    //  draws, which mustn't find voice still on and stop it again
    var was = voice;
    voice = null;
    if (was) { was.stop(); }
    voicePlace = null;
    voiceSpeaking = {};
    voiceBtn.setAttribute('aria-pressed', 'false');
    micBtn.setAttribute('aria-pressed', 'false');
    voiceSay('');
    voiceState('');
    if (state) { draw(); }
}
function voiceOn() {
    voiceHearMutes();
    voiceBtn.setAttribute('aria-pressed', 'true');
    voiceSay('');
    voiceState('joining');
    if (!voiceTold) {
        voiceTold = true;
        voiceSay('Others in this place hear you while your mic is on. Nothing is recorded.');
    }
    import('/voice/space_voice.js').then(function (m) {
        if ('true' !== voiceBtn.getAttribute('aria-pressed')) { return; }
        voice = new m.SpaceVoice({
            pass: voicePass,
            ears: voiceEars,
            where: voiceWhere,
            speaking: function (dids) {
                voiceSpeaking = {};
                dids.forEach(function (d) { voiceSpeaking['person:' + d] = true; });
                //  who's speaking, in the bar's line; the notice and any
                //  trouble stay until someone speaks
                if (voiceNames(dids)) { voiceNaming = true; } else if (voiceNaming) { voiceSay(''); voiceNaming = false; }
                if (state) { draw(); }
            },
            say: voiceSay,
            state: function (st) { if ('failed' === st) { voiceFailed(); } else { voiceState(st); } },
            mic: voiceMic,
            //  on in another page or tab (the listening page, say): off here
            elsewhere: voiceOff,
            //  one's sound off here (§2f): the mic off, and why; null, over
            silenced: function (text) {
                micBtn.setAttribute('aria-pressed', 'false');
                micBtn.disabled = !!text;
                if (text) { voiceSay(text); }
            },
        });
        voicePlace = (standing() || {}).place || null;
        return voice.start();
    }).catch(function () {
        voiceSay('Voice could not load.');
        voiceFailed();
    });
}
//  ── The people panel (build_voice.md §2f, moderation_page.ts): everyone
//  in one's place, each opening their card, speaking marked
var peopleHere = byId('people-here'), peopleList = byId('people-list');
function drawPeople() {
    var mine = state && standing(), zone = mine && state.entities.get(mine.place);
    if (!peopleHere || !window.hubPeople || !mine || !zone) { if (peopleHere) { peopleHere.hidden = true; } return; }
    var people = peopleAt(zone.id).filter(function (person) { var x = presenceOf(person.id, zone.id); return x && x.at; }).map(function (person) {
        var x = presenceOf(person.id, zone.id), did = person.id.slice(7);
        var boards = boardsOf(person.id, zone).map(function (b) { return b.name; });
        var sub = [x.near ? 'by ' + nearName(zone, x.near) : '', boards.length ? 'also on ' + boards.join(', ') : ''].filter(Boolean).join(' · ');
        var pic = person.picture && person.picture.url;
        return {
            id: person.id, label: person.label, picture: pic || iconOf(person), sub: 'In ' + nameOf(zone) + (sub ? ' · ' + sub : ''),
            speaking: !!(voiceSpeaking && voiceSpeaking[person.id]), you: person.id === you,
            hushed: !!(voice && voice.hushed && voice.hushed.has(did)),
        };
    });
    peopleHere.hidden = !people.length;
    window.hubPeople.render(peopleList, people);
    tellComings(zone.id, people);
}
//  Who came in and who left, said to a screen reader (H44 step 4): the
//  room list is redrawn on every change, so it isn't read out itself;
//  nothing said on coming into a place, only changes while there
//  ── Faces and emoji (build_avatars.md, faces and the wheel): shown
//  for a few seconds to those here, by the keys (Shift and F1 to F6, 0
//  to 5), or the wheel (R, or the Menu); a face on a look that has it,
//  else as an emoji, which is also how the 2D map shows them
var FaceList = [['neutral', '😐', 'No face'], ['happy', '😊', 'Happy'], ['sad', '😢', 'Sad'], ['angry', '😠', 'Angry'], ['surprised', '😮', 'Surprised'], ['relaxed', '😌', 'Relaxed']];
var EmojiList = ['👍', '👋', '❤️', '😂', '😮', '😢', '😠', '🎉', '❓', '❗', '💤', '🤔'];
var ShowMs = 5000, expressions = new Map(), wheel = byId('face-wheel'), wheelFrom = null;
function faceOf(name) { for (var i = 0; i < FaceList.length; i++) { if (FaceList[i][0] === name) { return FaceList[i]; } } return null; }
function bubbleOf(id) {
    var e = expressions.get(id);
    if (!e || Date.now() > e.until) { return ''; }
    return ' ' + (e.emoji || (faceOf(e.face) || [])[1] || '');
}
function express(fields) { send('express', fields); }
function expressed(m) {
    if ('string' !== typeof m.person) { return; }
    var now = Date.now();
    if ('neutral' === m.face) { expressions.delete(m.person); }
    else if (faceOf(m.face) || (m.emoji && EmojiList.indexOf(m.emoji) >= 0)) {
        expressions.set(m.person, { face: m.face || null, emoji: m.emoji || null, at: now, until: now + ShowMs });
        //  said, for those reading by a screen reader
        var who = state && state.entities.get(m.person), f = faceOf(m.face);
        if (comings) { comings.textContent = (m.person === you ? 'You' : (who && who.label) || 'Someone') + ': ' + (f ? f[2].toLowerCase() : m.emoji) + '.'; }
        setTimeout(function () { if (!threeD && state) { draw(); } }, ShowMs + 50);
    }
    if (!threeD && state) { draw(); }
}
//  The wheel (drawn as Resonite's is, build_inspect.md §1): wedges in a ring one
//  sees through, |name| in the middle, or what's pointed at. Each of |rings|
//  {from, to, items} goes from and to so far out, in ems; a choice {icon,
//  label (said in the middle), words (outside it), state (how it stands, under
//  its words), fill (a colour, filling it), kind (its edge: makes, moves, danger), off (why it can't be
//  chosen now), stays, does}, the wheel left open after one that |stays|. At
//  |at| (a point on the screen) where given, else in the middle of the view;
//  |fill|, a colour shown in its middle
var Ring = { from: 3.2, to: 6 }, wheelAt = null, wheelAgain = null;
function wedge(from, to, a, half) {
    //  (a gap as wide all along it: less of the turn the farther out)
    var p = function (r, side) { var t = a + side * (half - 0.12 / r); return (r * Math.cos(t)).toFixed(3) + ' ' + (r * Math.sin(t)).toFixed(3); };
    return 'M' + p(from, -1) + 'L' + p(to, -1) + 'A' + to + ' ' + to + ' 0 0 1 ' + p(to, 1) + 'L' + p(from, 1) + 'A' + from + ' ' + from + ' 0 0 0 ' + p(from, -1) + 'Z';
}
function wheelButton(ring, x, i, middle) {
    var half = Math.PI / Math.max(ring.items.length, 3), a = i / ring.items.length * Math.PI * 2 - Math.PI / 2, r = (ring.from + ring.to) / 2;
    var b = document.createElement('button'), cos = Math.cos(a), sin = Math.sin(a);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.setAttribute('aria-label', x.label + (x.state ? ': ' + x.state : '') + (x.off ? '. ' + x.off : ''));
    if (x.off) { b.setAttribute('aria-disabled', 'true'); }
    b.className = (x.kind || '') + (x.fill ? ' filled' : '');
    b.style.left = r * cos + 'em';
    b.style.top = r * sin + 'em';
    //  its wedge, drawn about the wheel's middle
    var ns = 'http://www.w3.org/2000/svg', art = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    art.setAttribute('viewBox', '0 0 1 1');
    art.setAttribute('aria-hidden', 'true');
    art.style.left = 1.2 - r * cos + 'em';
    art.style.top = 1.2 - r * sin + 'em';
    path.setAttribute('d', wedge(ring.from, ring.to, a, half));
    if (x.fill) { path.style.fill = x.fill; }
    art.appendChild(path);
    b.appendChild(art);
    b.appendChild(html('span', x.icon, 'icon'));
    if (x.words) {
        //  its words outside it: from its right on the right, to its left on
        //  the left, over or under it at the top and the bottom
        var w = html('span', x.words, 'words'), out = ring.to + 0.35 - r, side = Math.abs(cos) < 0.2 ? -50 : cos > 0 ? 0 : -100;
        if (x.state) { w.appendChild(html('small', x.state)); }
        w.style.textAlign = side === -50 ? 'center' : side ? 'right' : 'left';
        //  (its own ems are smaller)
        w.style.left = (1.2 + out * cos) / 0.8 + 'em';
        w.style.top = (1.2 + out * sin) / 0.8 + 'em';
        w.style.transform = 'translate(' + side + '%, ' + (-50 + 50 * sin) + '%)';
        b.appendChild(w);
    }
    //  pointed at: said in the middle, large
    var tell = function () {
        middle.textContent = '';
        middle.appendChild(x.fill ? swatch(x.fill) : html('b', x.icon));
        middle.appendChild(html('span', x.off || x.label));
    };
    b.addEventListener('pointerenter', tell);
    b.addEventListener('focus', function () { if (b.matches(':focus-visible')) { tell(); } });
    b.addEventListener('click', function () { choose(x); });
    return b;
}
//  A round of the colour |c|, for the wheel's middle
function swatch(c) { var s = html('span', undefined, 'swatch'); s.style.background = c; return s; }
//  |x| chosen; one that changes what the wheel says (|again|) shown so at once
function choose(x) {
    if (x.off) { return; }
    if (!x.stays) { closeWheel(); }
    x.does();
    if (x.again) { refreshWheel(); }
}
//  ── In a headset (H56) the page can't be seen: the view draws the wheel by
//  one's hand instead, and says what the page would. |how|: show(name, rings,
//  { choose, closed }), hide(), say(text), own(), its own choices for one's
//  own wheel, slate(what, told, anew), Inspect's panel (null: closed), keys(…) the same, the keyboard,
//  lineAt(way), where up, down, home or end leads in what's typed there,
//  tools(), whether the wheel's hand holds the dev tool, and takeTool(), that
//  hand to have it; null once the headset is off
var headset = null, handWheel = false, PageOnly = 'On the page, not in the headset yet';
function inHeadset(how) {
    closeWheel();
    closeSlate();
    closeTyping();
    headset = how || null;
}
function wheelInHand(name, rings, fill) {
    var shown = rings.map(function (ring) {
        return { from: ring.from, to: ring.to, items: ring.items.map(function (x) { return x.page ? Object.assign({}, x, { off: x.off || PageOnly }) : x; }) };
    });
    handWheel = true;
    headset.show(name, shown, {
        choose: function (r, i) { choose(shown[r].items[i]); },
        closed: function () { handWheel = false; wheelAgain = null; },
    }, fill);
}
//  What's always on one's own wheel there, there being no page to press:
//  build mode, and the view's own
function headItems() {
    if (!headset) { return []; }
    var may = buildAvail && 'full' !== buildAvail.mode && window.hubMap.here();
    var mode = function (on) { edit({ op: 'mode', on: on }, function (r) { setStatus(String(r.said || '')); }); };
    return (building.on || may ? [builds()
        ? { icon: '🧰', label: 'Put the dev tool away', words: 'Put away', does: function () { mode(false); } }
        : { icon: '🔧', label: building.on ? 'The dev tool, in this hand instead' : 'Take out the dev tool: this hand builds, your other goes on as before', words: 'Dev tool', does: function () { headset.takeTool(); if (!building.on) { mode(true); } } }] : []).concat(headset.own().map(function (x) { return x.more ? Object.assign({}, x, { stays: true, does: function () { moreOf(x); } }) : x; }));
}
//  A choice of the view's own that has more to choose from
function moreOf(x) {
    showItems(x.label, x.more(), null, null);
    wheelAgain = function () { moreOf(x); };
}
//  the button pressed while something's being aimed: never mind it
function calledOff() {
    //  (painting, the button opens the wheel, for another colour)
    if (!armed && aimed() && useAim.colour) { stopAiming(); return false; }
    if (!headset) { return false; }
    var was = stopAiming() || !!armed;
    if (armed) { armed = null; showBuild(); }
    if (was) { setStatus('Never mind, then.'); }
    return was;
}
//  whether the wheel being opened is for building: in a headset, only by the
//  hand that holds the dev tool
function builds() { return !!building.on && (!headset || headset.tools()); }
//  how one points at something: |page| with a mouse, |hand| in a headset
function pointing(page, hand) { return headset ? hand : page; }
function showWheel(name, rings, from, at, fill) {
    closePaint();
    if (!inWorld()) { return; }
    if (headset) { wheelAgain = null; wheelInHand(name, rings, fill); return; }
    var wide = 2 * rings[0].from - 0.4, last = rings[rings.length - 1], worded = last.items.some(function (x) { return x.words; });
    wheel.textContent = '';
    wheel.setAttribute('aria-label', name);
    wheelAgain = null;
    var middle = html('span', undefined, 'hub'), rest = function () { middle.textContent = ''; if (fill) { middle.appendChild(swatch(fill)); } middle.appendChild(html('span', name)); };
    rest();
    middle.style.width = middle.style.height = wide / 0.75 + 'em';
    wheel.appendChild(middle);
    rings.forEach(function (ring) {
        ring.items.forEach(function (x, i) {
            var b = wheelButton(ring, x, i, middle);
            b.addEventListener('pointerleave', rest);
            wheel.appendChild(b);
        });
    });
    wheelFrom = from || null;
    wheelAt = at || null;
    wheel.hidden = false;
    //  kept whole within the view, its words too where there's room
    var box = wheel.parentNode.getBoundingClientRect(), em = parseFloat(getComputedStyle(wheel).fontSize);
    var within = function (v, most, reach) { return Math.max(Math.min(reach * em, most / 2), Math.min(most - Math.min(reach * em, most / 2), v)) + 'px'; };
    wheel.style.left = at ? within(at.x - box.left, box.width, last.to + (worded ? 6 : 0.5)) : '';
    wheel.style.top = at ? within(at.y - box.top, box.height, last.to + (worded ? 2.5 : 0.5)) : '';
    wheel.querySelector('button').focus({ preventScroll: true });
}
//  What it shows having changed while it's open (an Undo, say): shown again
function refreshWheel() {
    if (handWheel) { if (wheelAgain) { wheelAgain(null, null); } return; }
    if (wheel.hidden || !wheelAgain) { return; }
    var n = [].slice.call(wheel.querySelectorAll('button')).indexOf(document.activeElement), again = wheelAgain;
    again(wheelFrom, wheelAt);
    var b = wheel.querySelectorAll('button')[n];
    if (b) { b.focus({ preventScroll: true }); }
}
wheel.addEventListener('keydown', function (e) {
    var items = [].slice.call(wheel.querySelectorAll('button')), at = items.indexOf(document.activeElement);
    if ('Escape' === e.key || (bound('wheel', e.code) && !e.repeat)) { e.preventDefault(); e.stopPropagation(); closeWheel(); return; }
    var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); items[(at + step + items.length) % items.length].focus(); }
});
wheel.addEventListener('contextmenu', function (e) { e.preventDefault(); });
//  the middle button on it: closed again
wheel.addEventListener('mousedown', function (e) { if (1 === e.button) { e.preventDefault(); closeWheel(); } });
//  R: in build mode, what's to do with the thing selected; else the faces
//  round the middle and the emoji round them
function openWheel(from) {
    if (builds()) { openBuildWheel(from); return; }
    ownWheel(from);
}
//  The middle button's (the owner's, 2026-12-28, after Resonite's two): one's
//  own; and with the right button held, that of what's under the pointer
function ownWheel(from, at) {
    if (calledOff()) { return; }
    if (builds()) { if (headset) { openBuildWheel(from, at); } else { openAddWheel(from, at); } return; }
    //  with something in one's hand: what it does, and the faces a step on
    var held = null;
    if (state) { state.entities.forEach(function (e) { if (e.heldBy === you && 'built' === e.type) { held = e; } }); }
    if (held) {
        showChoices(held, withThing(held).filter(function (x) { return 'Go to' !== x.words; }).concat([{ icon: '😊', label: 'Faces and emoji', words: 'Faces', stays: true, does: function () { facesWheel(from, at); } }], headItems()), from, at);
        if (headset) { wheelAgain = ownWheel; }
        return;
    }
    if (!headset) { facesWheel(from, at); return; }
    showItems('You', [{ icon: '😊', label: 'Faces and emoji', words: 'Faces…', stays: true, does: function () { facesWheel(from, at); } }]
        .concat(mySeat() ? [{ icon: '🧍', label: 'Stand up', words: 'Stand up', kind: 'moves', does: standUp }] : [], headItems()), from, at);
    wheelAgain = ownWheel;
}
//  As many choices as fit round it; the rest on another, a step on
var WheelFits = 12;
function showItems(name, items, from, at) {
    var more = items.length > WheelFits, now = more ? items.slice(0, WheelFits - 1) : items;
    if (more) {
        now = now.concat([{ icon: '…', label: 'More', words: 'More', stays: true, does: function () { showItems(name, items.slice(WheelFits - 1), from, at); } }]);
    }
    showWheel(name, [{ from: Ring.from, to: Ring.to, items: now }], from, at);
}
//  What may be done with |o|; for the paint gun one holds, round its colours
function showChoices(o, items, from, at) {
    if ('paint' !== o.tool || o.heldBy !== you) { showItems(o.title || nameOf(o) || o.label || o.kind, items, from, at); return; }
    showWheel(o.title, [{ from: 3, to: 5.2, items: paintItems(o, from, at) }, { from: 5.5, to: 7.8, items: items.slice(0, WheelFits) }], from, at, paintNow(o));
}
function facesWheel(from, at) {
    showWheel('Faces and emoji' + (headset ? '' : ' (R)'), [
        { from: 2.4, to: 4.9, items: FaceList.map(function (f) { return { icon: f[1], label: f[2], does: function () { express({ face: f[0] }); } }; }) },
        { from: 5.2, to: 7.8, items: EmojiList.map(function (em) { return { icon: em, label: 'Emoji ' + em, does: function () { express({ emoji: em }); } }; }) },
    ], from, at);
}
function wheelOn(id, from, at) {
    if (calledOff()) { return; }
    if (builds() && 0 === id.indexOf('built:')) { if (!isPicked(id)) { select(id, true); } openBuildWheel(from, at); return; }
    var o = state && state.entities.get(id), items = !o ? [] : 'person' === o.type ? withPerson(o) : withThing(o);
    //  (whatever one points at, one's own is a step away)
    if (headset && items.length) { items = items.concat([{ icon: '🙂', label: 'Your own wheel', words: 'You…', stays: true, does: function () { ownWheel(from, at); } }]); }
    if (items.length) { showChoices(o, items, from, at); } else { ownWheel(from, at); }
}
//  What anyone may do with a person, and with a thing: what its panel has
//  buttons for, and its ways in, its own choices first; the hub says no where it isn't theirs to do
function withPerson(p) {
    if (p.id === you) { return []; }
    var items = [
        { icon: '🚶', label: 'Walk over to them', words: 'Go to', does: function () { send('approach', { near: p.id }); } },
        { icon: '👋', label: 'Turn to them and wave', words: 'Wave', does: function () { send('face', { toward: p.id }); express({ emoji: '👋' }); } },
        { icon: '👀', label: 'Turn to face them', words: 'Face', does: function () { send('face', { toward: p.id }); } },
    ];
    if (threeD && view3d && view3d.trace) { items.push(wiresItem(p.id)); }
    return items;
}
//  What the tool in one's hand does: then a click on the thing it's for
function toolChoices(o) {
    var aim = function (icon, words, label, how) {
        return { icon: icon, words: words, label: label, does: function () { useAim = how; setStatus(pointing('Click the thing.', 'Point at the thing and press the trigger.')); if (state) { draw(); } } };
    };
    //  (a paint gun's are its colours: map_paint.js)
    return 'inflate' === o.tool ? [aim('⊕', 'Grow', 'Make something bigger', { grow: true }), aim('⊖', 'Shrink', 'Make something smaller', { grow: false })]
        : 'grab' === o.tool ? [aim('🧲', 'Grab', 'Hold something out in front of you; Throw launches it', {})]
        : 'trace' === o.tool ? [aim('〰', 'Trace', 'Show what something is connected to, or hide it again', { trace: true })] : [];
}
function wiresItem(id) {
    return { icon: '〰', label: 'Show what it’s connected to, or hide it again (in your view)', words: 'Wires', state: view3d.traced().indexOf(id) >= 0 ? 'shown' : 'hidden', does: function () { useAim = { trace: true }; useOn(id); } };
}
function withThing(o) {
    var built = 'built' === o.type, tid = o.id.replace(/^built:/, ''), items = [], seat = mySeat();
    var add = function (icon, words, label, does, kind) { items.push({ icon: icon, words: words, label: label, does: does, kind: kind }); };
    var onPage = function () { items[items.length - 1].page = true; };
    var tell = function (op) { return function () { edit({ op: op, thing: tid }, sitSaid); }; };
    if (canAct()) { items = ownChoices(o); }
    if (built && canAct()) {
        if (o.heldBy === you && o.tool) { toolChoices(o).forEach(function (x) { items.push(x); }); }
        var casting = 'cast' === o.screen && !o.arcade && castingTo(o), by = handUse(o);
        if (o.arcade) { add('🎮', 'Play', 'Play ' + o.arcade.title, function () { openArcade(o.id); }); onPage(); }
        if (casting) { add('📺', 'Watch', 'Watch what’s on it', function () { openArcade(casting.id); }); onPage(); }
        if (o.terminal) { add('🗄', 'Open', 'Open what it serves', function () { openTerminal(o.id, 'files'); }); onPage(); }
        if (o.figure && o.figure.of === you) { wearItems(o, sitSaid).slice(0, buildAvail && 'live' === buildAvail.mode ? 2 : 1).forEach(function (x) { items.push(x); }); }
        if (o.takes) { add('🌀', 'Go in', 'To ' + o.takes.title, function () { send('go', { exit: o.id }); }, 'moves'); }
        if (seat && seat.thing === tid) { add('🧍', 'Stand up', 'Stand up', standUp); }
        else if ((o.seats || []).length && !o.heldBy) { add('🪑', 'Sit', 'Sit on it (walking over first)', function () { sitOn(o.id); }, 'moves'); }
        if (by) { add('✋', by.label, by.tip, tell('touch')); }
        if (o.heldBy === you) {
            add('⤓', 'Put down', 'Then click where to put it; again: at your feet', function () { putDown(tid, sitSaid); });
            add('⤴', 'Throw', 'Then click where to throw it', function () { aimThrow(tid); });
        } else if (mayPickUp(o)) { add('🤏', 'Pick up', 'Pick it up (walking over first)', tell('take')); }
        if ((o.carry || o.pickedWith) && o.away && (!holderOf(o) || holderOf(o) === you)) { add('🏠', 'Send home', 'Back where it was built', tell('home')); }
    }
    add('ℹ', 'Look', 'Look closer: what it is, and what may be done with it', function () { if (headset) { setStatus(describe(o)); } else { openObject(o.id, true); } });
    if (canAct() && o.at && !o.heldBy) { add('🚶', 'Go to', 'Walk over to it', function () { if (built) { send('walk', { x: Math.round(o.at.x * 10) / 10, z: Math.round(o.at.z * 10) / 10 }); } else { send('approach', { near: o.id }); } }, 'moves'); }
    if (threeD && view3d && view3d.trace) { items.push(wiresItem(o.id)); }
    if (built && buildAvail && 'full' !== buildAvail.mode && window.hubMap.here()) {
        add('🔧', 'Change', 'Build mode, with this selected', function () { if (headset) { headset.takeTool(); } edit({ op: 'mode', on: true }, function (r) { if (r.ok) { select(o.id); } else { setStatus(String(r.said || '')); } }); });
    }
    return items;
}
//  On the 2D map: the middle button, alone or with the right one held; the
//  right one's own menu or use, as it's then let go, kept from following
var chorded = false;
document.addEventListener('mousedown', function (e) { chorded = 1 === e.button && !!(e.buttons & 2); }, true);
document.addEventListener('contextmenu', function (e) { if (chorded) { chorded = false; e.preventDefault(); e.stopPropagation(); } }, true);
svg.addEventListener('mousedown', function (e) {
    if (1 !== e.button) { return; }
    e.preventDefault();
    var at = { x: e.clientX, y: e.clientY }, on = chorded && e.target.closest && e.target.closest('[data-built], [data-person]');
    if (on) { wheelOn(on.getAttribute('data-built') || on.getAttribute('data-person'), svg, at); } else { ownWheel(svg, at); }
});
function closeWheel() {
    if (handWheel) { handWheel = false; wheelAgain = null; headset.hide(); return; }
    if (wheel.hidden) { return; }
    wheel.hidden = true;
    if (wheelFrom && wheelFrom.focus) { wheelFrom.focus(); }
    wheelFrom = null;
    wheelAgain = null;
}
//  (a choice that opens another wheel is gone by the time its click gets here)
document.addEventListener('click', function (e) { if (!wheel.hidden && e.target.isConnected && !wheel.contains(e.target) && e.target !== byId('face-open')) { closeWheel(); } });
byId('map-wires').addEventListener('click', function () { setWires(!wires3d); });
byId('map-debug').addEventListener('click', function () {
    var to = 'debug' === detail3d ? detailBefore : 'debug';
    //  (the 3D view keeps it by setDetail too)
    if (view3d && view3d.toDetail) { view3d.toDetail(to); } else { setDetail(to); }
});
mapTools();
byId('face-open').addEventListener('click', function () { byId('world-menu').open = false; openWheel(threeD ? document.querySelector('#space-3d canvas') : svg); });

var comingsAt = null, comingsWho = new Map(), comings = byId('space-news');
function tellComings(place, people) {
    var now = new Map();
    people.forEach(function (x) { if (!x.you) { now.set(x.id, x.label); } });
    if (comings && place === comingsAt) {
        var said = [];
        now.forEach(function (label, id) { if (!comingsWho.has(id)) { said.push(label + ' came in.'); } });
        comingsWho.forEach(function (label, id) { if (!now.has(id)) { said.push(label + ' left.'); } });
        if (said.length) { comings.textContent = said.join(' '); }
    }
    comingsAt = place;
    comingsWho = now;
}
//  after each change: shown while one stands in the world, and into the
//  next place's room on moving on
function syncVoice() {
    if (!voiceBar || !voiceBar.dataset.voice) { return; }
    var mine = state && standing();
    voiceBar.hidden = !mine;
    if (!mine) { if (voice) { voiceOff(); } syncPlaceSound(null); return; }
    syncPlaceSound(state.entities.get(mine.place));
    if (voice && mine.place !== voicePlace) { voicePlace = mine.place; voice.follow(); }
}
//  ── A place's own sound (build_voice.md §2f): voices lowered or off
//  there, as its owners set it, shown above the people and taken up by
//  voice at once; and, for those with the say, the Room sound control
var placeSoundLine = byId('place-sound'), roomSound = byId('room-sound'), roomSoundFor = null, soundShown = '';
function placeSoundText(s) {
    var until = s.until ? ' until ' + String(s.until).slice(11, 16) + ' UTC' : '';
    return s.off ? 'Voices are off here: text only for now' + until + ' (set by ' + s.by + ').'
        : 'Voices are lowered here to ' + s.volume + '%' + until + ' (set by ' + s.by + ').';
}
function syncPlaceSound(zone) {
    var s = zone && zone.sound;
    var text = s ? placeSoundText(s) : '';
    placeSoundLine.hidden = !text;
    placeSoundLine.textContent = text;
    if (s && s.off && voice) { voiceOff(); voiceSay(text); }
    if (voice) { voice.placeVolume(s && !s.off ? s.volume / 100 : 1); }
    voiceBtn.disabled = !!(s && s.off);
    //  whether one may change it: asked once a place
    var place = zone ? zone.id : null;
    if (place !== roomSoundFor) {
        roomSoundFor = place;
        roomSound.hidden = true;
        if (place) {
            fetch('/space/place/sound?place=' + encodeURIComponent(zone.name), { credentials: 'same-origin' })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (j) { if (j && roomSoundFor === place) { roomSound.hidden = !j.may; } }, function () {});
        }
    }
    var key = s ? s.volume + '/' + s.off : '';
    if (key !== soundShown && roomSoundCtl) {
        soundShown = key;
        roomSoundCtl.show(s);
    }
}
//  the shared control (room_sound.ts), for the place one stands in
var roomSoundCtl = roomSound && roomSoundControl('', function (fields) {
    var zone = roomSoundFor && state.entities.get(roomSoundFor);
    if (!zone) { return 'Stand in a place first.'; }
    return fetch('/space/place/sound', { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(Object.assign({ place: zone.name }, fields)) })
        .then(function (r) { return r.json().then(function (j) { return r.ok ? j.said : (j.error || 'That did not work.'); }); });
});
if (roomSoundCtl) { byId('room-sound-ctl').appendChild(roomSoundCtl.el); }
voiceBtn.addEventListener('click', function () {
    if ('true' === voiceBtn.getAttribute('aria-pressed')) { voiceOff(); } else { voiceOn(); }
});
//  the Talk key (Z by default, in Controls): the mic on while it's held,
//  where voice is on and the mic was off; off again when let go
var talking = false;
function talkHeld(down) {
    if (down && voice && !talking && 'true' !== micBtn.getAttribute('aria-pressed')) {
        talking = true;
        micBtn.setAttribute('aria-pressed', 'true');
        voice.setMic(true).then(function (now) { if (!now) { talking = false; micBtn.setAttribute('aria-pressed', 'false'); } });
    } else if (!down && talking) {
        talking = false;
        micBtn.setAttribute('aria-pressed', 'false');
        if (voice) { voice.setMic(false); }
    }
}
micBtn.addEventListener('click', function () {
    if (!voice) { return; }
    var on = 'true' !== micBtn.getAttribute('aria-pressed');
    voice.setMic(on).then(function (now) { micBtn.setAttribute('aria-pressed', now ? 'true' : 'false'); });
});
//  the view one had last; one that can't be opened leaves the map, not nothing
var lastView = null;
try { lastView = localStorage.getItem('hub-world-view'); } catch (err) { /* the map */ }
if (webgl && '3d' === lastView) {
    try { to3d(); } catch (err) { setTimeout(function () { throw err; }, 0); to2d(); }
}

connect();
loadNodes();
//  every 20 seconds while the page is in view, and on coming back to it
setInterval(function () { if (!document.hidden) { loadNodes(); } }, 20000);
document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadNodes(); } });
