//  One control for a place's own sound (build_voice.md §2f; ui_audit.md,
//  the voice bar's item 3): everyone's voices there at a volume, or off
//  (text only), for how long; the same on the map's Menu and on All places.
//  Pages put RoomSoundCss in their style and RoomSoundJs in their script,
//  which then has roomSoundControl(name, send).

export const RoomSoundCss = `.room-sound-ctl p { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s2); margin: var(--s1) 0; }
.room-sound-ctl label { display: inline-flex; align-items: center; gap: var(--s1); margin: 0; }
.room-sound-ctl input[type=range] { width: 9rem; }
.room-sound-ctl output { min-width: 3.5em; color: var(--dim); }
.room-sound-ctl button { margin: 0; }
.room-sound-ctl .said:empty { display: none; }`;

//  roomSoundControl(name, send): the control for the place called |name|
//  (for its fields' names), as { el, show(sound) }. |send|(fields) posts
//  { volume, off: 'yes'|'no', for? } and gives a promise of the words to
//  say; show(sound) sets the fields from the place's sound as it stands
//  ({ volume, off } or null), unless they're being changed
export const RoomSoundJs = String.raw`
    var roomSoundCount = 0;
    function roomSoundControl(name, send) {
        var n = ++roomSoundCount, mk = function (tag, text, cls) {
            var e = document.createElement(tag);
            if (text) { e.textContent = text; }
            if (cls) { e.className = cls; }
            return e;
        };
        var form = mk('form', '', 'room-sound-ctl');
        var row = mk('p'), volLabel = mk('label', "Everyone's voices at");
        var vol = document.createElement('input');
        vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.step = '5'; vol.value = '100';
        vol.id = 'room-sound-vol-' + n;
        vol.setAttribute('aria-label', 'Room volume' + (name ? ' for ' + name : ''));
        var out = mk('output', '100%');
        out.htmlFor = vol.id;
        vol.addEventListener('input', function () { out.textContent = vol.value + '%'; });
        volLabel.appendChild(vol);
        volLabel.appendChild(out);
        var offLabel = mk('label'), off = document.createElement('input');
        off.type = 'checkbox';
        offLabel.appendChild(off);
        offLabel.appendChild(document.createTextNode(' Voices off: text only'));
        off.addEventListener('change', function () { vol.disabled = off.checked; });
        row.appendChild(volLabel);
        row.appendChild(offLabel);
        var row2 = mk('p'), forLabel = mk('label', 'For'), lasting = document.createElement('select');
        [['1h', 'an hour'], ['2h', 'two hours'], ['1d', 'a day'], ['forever', 'until changed']].forEach(function (o) {
            var op = mk('option', o[1]); op.value = o[0]; lasting.appendChild(op);
        });
        lasting.value = 'forever';
        forLabel.appendChild(lasting);
        var apply = mk('button', 'Set for everyone here', 'primary');
        apply.type = 'submit';
        var reset = mk('button', 'Back to normal');
        reset.type = 'button';
        reset.title = 'Voices on, at full volume';
        var said = mk('span', '', 'said dim');
        said.setAttribute('role', 'status');
        row2.appendChild(forLabel);
        row2.appendChild(apply);
        row2.appendChild(reset);
        row2.appendChild(said);
        form.appendChild(row);
        form.appendChild(row2);
        var go = function (fields) {
            said.textContent = '';
            apply.disabled = reset.disabled = true;
            Promise.resolve(send(fields)).then(function (text) { said.textContent = text || ''; }, function () { said.textContent = 'That did not work.'; })
                .then(function () { apply.disabled = reset.disabled = false; });
        };
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            go({ volume: vol.value, off: off.checked ? 'yes' : 'no', 'for': lasting.value });
        });
        reset.addEventListener('click', function () { go({ volume: '100', off: 'no' }); });
        return {
            el: form,
            show: function (s) {
                if (form.contains(document.activeElement)) { return; }
                vol.value = String(s ? s.volume : 100);
                out.textContent = vol.value + '%';
                off.checked = !!(s && s.off);
                vol.disabled = off.checked;
            }
        };
    }
`;
