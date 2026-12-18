//  The listening page (build_voice.md step 3, decision 3): voice for
//  someone in the world without a view to hear it in, from a BBS's door or
//  the chat. A terminal plays no live sound, so they open this page in a
//  browser beside it, signed in as themselves. It plays the voices of the
//  place they stand in, evenly (no spot to hear them from), and follows
//  them as they move; a Talk switch lets them be heard too, their words
//  written down as on the map (voice/mic_words.js). It asks the hub where
//  they and those near them stand (GET /space/voice/near) every few seconds,
//  and, while listening, for the lines typed there since it last asked,
//  which it speaks (build_voice.md §2e, voice/speak_lines.js).

export const ListenPath = '/listen';
export const ListenScriptPath = '/listen.js';
export const NearPath = '/space/voice/near';

//  |panel|: the mute and report panel (moderation_page.ts), opened from
//  the names of those here
export function listenBody(panel = ''): string {
    return `<p>For when you're in the world from a BBS's door or from the chat: keep this page open beside it, and
it plays the voices of the place you stand in, following you as you move. Press <strong>Listen</strong>
to start: browsers play nothing until asked.</p>
<noscript><p class="warn">Listening needs this page's script.</p></noscript>
<p id="listen-where" role="status" class="dim">Finding where you are…</p>
<p><button type="button" id="listen-on" aria-pressed="false">Listen</button>
<button type="button" id="listen-mic" aria-pressed="false" hidden>Talk</button>
<label for="listen-volume">Volume</label> <input id="listen-volume" type="range" min="0" max="1" step="0.05" value="1"></p>
<p id="listen-said" role="status" class="dim"></p>
<section aria-label="People here"><p id="listen-nobody" class="dim" hidden>Nobody else is here.</p><ul id="listen-here" class="people-list"></ul></section>
<p class="hint">Only the nearest few speakers in your place are played. Nothing is recorded. People you muted
aren't played. Whether spoken lines also show in your chat (sound and text, sound only, or text only) is on
<a href="/me#voice">your profile</a>, or <code>/voice</code> in the door or the chat. What people type here is spoken too,
where the hub offers it, unless you turned that off on your profile. Press a name to mute them, or only
their sound, or to report them.</p>
${panel}
<script src="${ListenScriptPath}" defer></script>`;
}

export const ListenScript = String.raw`(function () {
    'use strict';
    var byId = function (id) { return document.getElementById(id); };
    var onBtn = byId('listen-on'), micBtn = byId('listen-mic'), volume = byId('listen-volume');
    //  where one is and who is near, as the hub last said
    var near = null, voice = null, words = null, told = false, naming = false, timer = null, speakingNow = {}, hushing = false;
    //  typed lines spoken (build_voice.md §2e): the last the hub numbered,
    //  and what speaks them while one listens
    var saidSeq = null, speakLines = null;
    //  how often to ask where one is: while listening, and while not
    var NearMs = 2000, IdleMs = 10000;
    function say(text) { byId('listen-said').textContent = text; }
    function where(text) { byId('listen-where').textContent = text; }
    function ask() {
        return fetch('${NearPath}' + (voice && null !== saidSeq ? '?after=' + saidSeq : ''), { credentials: 'same-origin' })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || 'The hub could not say where you are.'); } return j; }); })
            .then(function (j) {
                var was = near && near.place;
                near = j;
                //  lines typed here since the last ask, while listening; the
                //  number kept either way, so nothing from before is spoken
                if (voice && Array.isArray(j.lines)) { j.lines.forEach(speak); }
                if ('number' === typeof j.seq) { saidSeq = j.seq; }
                if (!j.place) {
                    where("You're not in the world now: enter it from a BBS's door or the chat, and this page follows.");
                } else {
                    where("You're in " + j.title + '.' + ('text' === j.hear ? " You chose to have voices as text only, so none are played: change it on your profile." : ''));
                }
                //  the place's own sound (§2f): off, voice stops here; lowered,
                //  played at that level
                var s = j.sound;
                if (s) {
                    where("You're in " + j.title + '. ' + (s.off ? 'Voices are off here: text only for now (set by ' + s.by + ').' : 'Voices are lowered here to ' + s.volume + '% (set by ' + s.by + ').'));
                    if (s.off && voice) { off(); }
                }
                onBtn.disabled = !!(s && s.off);
                if (voice) { voice.placeVolume(s && !s.off ? s.volume / 100 : 1); }
                if (voice && j.place && j.place !== was) { voice.follow(); }
                here();
            }, function (e) { where(e.message); });
    }
    function poll() {
        clearTimeout(timer);
        //  (often while a place's sound is changed, to follow it back on)
        ask().then(function () { timer = setTimeout(poll, voice || (near && near.sound) ? NearMs : IdleMs); });
    }
    function person(did) {
        var found = null;
        (near && near.people || []).forEach(function (p) { if (p.did === did) { found = p; } });
        return found;
    }
    //  who's here, each name a button opening the mute and report panel
    //  (build_voice.md §2f), marked while speaking and if one muted their
    //  sound
    function here() {
        var people = near && near.place ? near.people || [] : [];
        byId('listen-nobody').hidden = !(near && near.place) || people.length > 0;
        if (window.hubPeople) {
            window.hubPeople.render(byId('listen-here'), people.map(function (p) {
                return { id: 'person:' + p.did, label: p.label, sub: near.title ? 'In ' + near.title : '', speaking: !!speakingNow[p.did], hushed: !!p.hushed };
            }));
        }
        if (!hushing && window.hubWho) {
            hushing = true;
            window.hubWho.onMute(function (person, how) {
                var did = person.slice(7);
                var on = 'off' !== how;
                if (voice && 0 === person.indexOf('person:did:')) { voice.hush(did, on); }
                (near && near.people || []).forEach(function (p) { if (p.did === did) { p.hushed = on; } });
                if ('sound' === how) { here(); } else { ask(); }
            });
            window.hubWho.onVolume(function (person, v) {
                if (voice && 0 === person.indexOf('person:did:')) { voice.level(person.slice(7), v); }
            });
        }
    }
    function names(dids) {
        var shown = dids.map(function (d) { var p = person(d); return p ? p.label : (near && d === near.did ? 'You' : null); }).filter(Boolean);
        return shown.length ? shown.join(', ') + (1 === shown.length && 'You' !== shown[0] ? ' is' : ' are') + ' speaking' : '';
    }
    function send(body) {
        return fetch('/space/voice/said', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body })
            .then(function (r) { if (409 === r.status) { return r.json().then(function (j) { say(j.error || ''); }); } });
    }
    function mic(track, context, w) {
        if (!words && (!track || !w)) { return; }
        (words ? Promise.resolve(words) : import('/voice/mic_words.js').then(function (m) {
            if (!voice) { return null; }
            words = words || new m.MicWords({
                said: function (text) { return send('text=' + encodeURIComponent(text)); },
                unwritten: function () { return send('unwritten=yes'); },
                say: say,
            });
            return words;
        })).then(function (mw) { if (mw && voice) { mw.mic(track, context, w); } }).catch(function () {
            say("Your words can't be written down here.");
        });
    }
    function speak(l) {
        if (!l || 'string' !== typeof l.did || 'string' !== typeof l.text) { return; }
        var m = { person: 'person:' + l.did, text: l.text, voice: l.voice };
        (speakLines ? Promise.resolve(speakLines) : import('/voice/speak_lines.js').then(function (mod) {
            speakLines = speakLines || new mod.SpeakLines({ voice: function () { return voice; }, say: say });
            return speakLines;
        })).then(function (s) { if (voice) { s.line(m); } }).catch(function () {});
    }
    function off() {
        if (speakLines) { speakLines.stop(); speakLines = null; }
        if (words) { words.stop(); words = null; }
        //  let go first, as on the map: stopping calls back into this page
        var was = voice;
        voice = null;
        if (was) { was.stop(); }
        onBtn.setAttribute('aria-pressed', 'false');
        onBtn.textContent = 'Listen';
        micBtn.setAttribute('aria-pressed', 'false');
        micBtn.hidden = true;
        say('');
    }
    function on() {
        onBtn.setAttribute('aria-pressed', 'true');
        onBtn.textContent = 'Stop listening';
        micBtn.hidden = false;
        import('/voice/space_voice.js').then(function (m) {
            if ('true' !== onBtn.getAttribute('aria-pressed')) { return; }
            voice = new m.SpaceVoice({
                pass: function () {
                    return fetch('/space/voice/pass', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' })
                        .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || 'Voice is not available right now.'); } return j; }); });
                },
                //  heard evenly: one's ears at one's own spot, each voice there too
                flat: true,
                ears: function () { return near && near.me ? { x: near.me.x, y: 1.6, z: near.me.z, ahead: { x: 0, y: 0, z: -1 } } : null; },
                where: function (did) { var p = person(did); return p ? { x: p.x, y: 0, z: p.z } : null; },
                speaking: function (dids) {
                    speakingNow = {};
                    dids.forEach(function (d) { speakingNow[d] = true; });
                    here();
                    var line = names(dids);
                    if (line) { say(line); naming = true; } else if (naming) { say(''); naming = false; }
                },
                say: say,
                mic: mic,
                //  on in another page or tab: off here (it says why)
                elsewhere: off,
                //  one's sound off here (§2f): Talk off, and why; null, over
                silenced: function (text) {
                    micBtn.setAttribute('aria-pressed', 'false');
                    micBtn.disabled = !!text;
                    if (text) { say(text); }
                },
            });
            voice.volume(Number(volume.value));
            poll();
            return voice.start();
        }).catch(function () {
            say('Voice could not load.');
            off();
        });
    }
    onBtn.addEventListener('click', function () {
        if ('true' === onBtn.getAttribute('aria-pressed')) { off(); } else { on(); }
    });
    micBtn.addEventListener('click', function () {
        if (!voice) { return; }
        var want = 'true' !== micBtn.getAttribute('aria-pressed');
        if (want && !told) { told = true; say('Others in this place hear you while Talk is on. Nothing is recorded.'); }
        micBtn.setAttribute('aria-pressed', want ? 'true' : 'false');
        voice.setMic(want).then(function (now) { micBtn.setAttribute('aria-pressed', now ? 'true' : 'false'); });
    });
    volume.addEventListener('input', function () { if (voice) { voice.volume(Number(volume.value)); } });
    poll();
})();
`;
