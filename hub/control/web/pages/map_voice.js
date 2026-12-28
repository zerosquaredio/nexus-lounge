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
//  The wheel: |name| in its middle and rings of choices round it, each ring
//  {r, items}, |r| how far out in hundredths of its width; a choice {icon,
//  label, words (shown under its icon), kind, stays, does}, the wheel left
//  open after one that |stays|. At |at| (a point on the screen) where given,
//  else in the middle of the view
function showWheel(name, rings, from, at) {
    if (!inWorld()) { return; }
    wheel.textContent = '';
    wheel.setAttribute('aria-label', name);
    var middle = document.createElement('span');
    middle.className = 'hub';
    middle.textContent = name;
    wheel.appendChild(middle);
    rings.forEach(function (ring) {
        ring.items.forEach(function (x, i) {
            var a = (i / ring.items.length) * Math.PI * 2 - Math.PI / 2, b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            b.setAttribute('aria-label', x.label);
            b.title = x.label;
            b.style.left = (50 + ring.r * Math.cos(a)) + '%';
            b.style.top = (50 + ring.r * Math.sin(a)) + '%';
            b.textContent = x.icon;
            if (x.words) {
                b.className = 'worded' + (x.kind ? ' ' + x.kind : '');
                b.appendChild(html('span', x.words));
            }
            b.addEventListener('click', function () {
                if (!x.stays) { closeWheel(); }
                x.does();
            });
            wheel.appendChild(b);
        });
    });
    wheelFrom = from || null;
    wheel.hidden = false;
    var box = wheel.parentNode.getBoundingClientRect(), half = wheel.offsetWidth / 2;
    var within = function (v, most) { return Math.max(half, Math.min(most - half, v)) + 'px'; };
    wheel.style.left = at ? within(at.x - box.left, box.width) : '';
    wheel.style.top = at ? within(at.y - box.top, box.height) : '';
    wheel.querySelector('button').focus({ preventScroll: true });
}
wheel.addEventListener('keydown', function (e) {
    var items = [].slice.call(wheel.querySelectorAll('button')), at = items.indexOf(document.activeElement);
    if ('Escape' === e.key || (bound('wheel', e.code) && !e.repeat)) { e.preventDefault(); e.stopPropagation(); closeWheel(); return; }
    var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); items[(at + step + items.length) % items.length].focus(); }
});
wheel.addEventListener('contextmenu', function (e) { e.preventDefault(); });
//  R: in build mode, what's to do with the thing selected; else the faces
//  round the middle and the emoji round them
function openWheel(from) {
    if (building.on) { openBuildWheel(from); return; }
    showWheel('Faces and emoji (R)', [
        { r: 21, items: FaceList.map(function (f) { return { icon: f[1], label: f[2], does: function () { express({ face: f[0] }); } }; }) },
        { r: 41, items: EmojiList.map(function (em) { return { icon: em, label: 'Emoji ' + em, does: function () { express({ emoji: em }); } }; }) },
    ], from);
}
function closeWheel() {
    if (wheel.hidden) { return; }
    wheel.hidden = true;
    if (wheelFrom && wheelFrom.focus) { wheelFrom.focus(); }
    wheelFrom = null;
}
document.addEventListener('click', function (e) { if (!wheel.hidden && !wheel.contains(e.target) && e.target !== byId('face-open')) { closeWheel(); } });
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
try { if (webgl && '3d' === localStorage.getItem('hub-world-view')) { to3d(); } } catch (err) { /* the map */ }

connect();
loadNodes();
//  every 20 seconds while the page is in view, and on coming back to it
setInterval(function () { if (!document.hidden) { loadNodes(); } }, 20000);
document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadNodes(); } });
