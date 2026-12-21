//  The Controls page (build_places_physics.md, decision 13): a person's keys
//  and controllers for moving in the world, set by doing: press the key,
//  move the axis or press the button. Its script fills the tables in and
//  saves the whole set to the hub, which checks it (controls.ts).

export const ControlsPath = '/me/controls';
export const ControlsScriptPath = '/me/controls.js';

export function controlsBody(notice = ''): string {
    return `${notice}
<p>How you move in the world on the map: with the keyboard while the map has focus, and with a game controller
(Xbox, PlayStation and others) or a flight stick and throttle, several at once. They're kept on your profile
here, so they follow you to another device.</p>
<noscript><p class="warn">Assigning keys and buttons needs this page's script.</p></noscript>
<h2>Keys</h2>
<table id="keys"><tr><th>Action</th><th>Keys</th><th></th></tr></table>
<h2>Controllers and joysticks</h2>
<p class="hint">A controller the browser knows the layout of (most Xbox and PlayStation ones) works as it
comes. Others (flight sticks, throttles) start from the preset below; assign each action by doing: press
"Assign", then move the axis or press the button you want. Press a controller's button first so the browser
shows it.</p>
<p><label for="preset">Unknown controllers start from</label>
<select id="preset"><option value="controller">a game controller</option><option value="flight">a flight stick and throttle</option></select>
<label for="dead">Dead zone</label> <input id="dead" type="number" min="0" max="0.9" step="0.05"></p>
<div id="pads"><p class="dim">No controller seen yet.</p></div>
<form method="post" action="${ControlsPath}" id="save">
<input type="hidden" name="controls" id="controls">
<p><button>Save</button> <span id="said" class="dim" role="status"></span></p>
</form>
<form method="post" action="${ControlsPath}"><input type="hidden" name="reset" value="yes">
<p><button>Reset to defaults</button></p></form>
<p><a href="/space">Back to the space</a></p>
<script src="${ControlsScriptPath}" defer></script>`;
}

export const ControlsScript = String.raw`(function () {
    'use strict';
    var KeyLabels = { forward: 'Forward (north)', back: 'Back (south)', left: 'Left (west)', right: 'Right (east)', up: 'Up (where you can fly)',
        down: 'Down', run: 'Run', jump: 'Jump', use: 'Use, or go through a door or gate',
        configure: 'Status and settings of what you stand by',
        turnLeft: 'Turn left, where you stand', turnRight: 'Turn right, where you stand', sit: 'Sit on what you stand by, or stand up',
        talk: 'Talk: held, your mic is on (with Voice on)', labels: 'Labels: all, nearby, people only, or none, in turn',
        mic: 'Your mic on or off (with Voice on)', chat: 'To the chat: its text box, to type a line',
        fullscreen: 'Full screen, or back', firstPerson: 'First person, or back (in 3D)', throw: 'Throw what you hold, the way you face: held, the longer the harder',
        wheel: 'Faces and emoji: the wheel', neutral: 'Face: none (as you were)', happy: 'Face: happy', sad: 'Face: sad', angry: 'Face: angry',
        surprised: 'Face: surprised', relaxed: 'Face: relaxed' };
    var PadLabels = { moveX: 'Move left and right (an axis: push right)', moveY: 'Move forward and back (an axis: pull back)',
        turn: 'Turn (an axis: push right)', throttle: 'Throttle, the speed (an axis: push to full)', up: 'Up', down: 'Down', run: 'Run', jump: 'Jump', use: 'Use, or go through a door or gate', configure: 'Status and settings of what you stand by' };
    var AxisActions = { moveX: 1, moveY: 1, turn: 1, throttle: 1 };
    var byId = function (id) { return document.getElementById(id); };
    var controls = null, listening = null, padSeen = {};
    var text = function (tag, t) { var e = document.createElement(tag); e.textContent = t; return e; };
    function button(label, fn) { var b = text('button', label); b.type = 'button'; b.addEventListener('click', fn); return b; }
    function say(t) { byId('said').textContent = t; }
    var KeyNames = { Comma: '< (comma)', Period: '> (full stop)', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '\u0060', Backslash: '\\' };
    function keyName(code) { return KeyNames[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '') + (/^Arrow/.test(code) ? ' arrow' : ''); }
    function drawKeys() {
        var table = byId('keys');
        while (table.rows.length > 1) { table.deleteRow(1); }
        Object.keys(KeyLabels).forEach(function (a) {
            var row = table.insertRow();
            row.insertCell().textContent = KeyLabels[a];
            row.insertCell().textContent = (controls.keys[a] || []).map(keyName).join(', ') || '(none)';
            var c = row.insertCell();
            c.appendChild(button(listening && listening.key === a ? 'Press a key…' : 'Assign a key', function () {
                listening = { key: a };
                say('Press the key for "' + KeyLabels[a] + '" (Escape to stop).');
                drawKeys();
            }));
            c.appendChild(document.createTextNode(' '));
            c.appendChild(button('Clear', function () { controls.keys[a] = []; drawKeys(); }));
        });
    }
    function pads() {
        var list = navigator.getGamepads ? navigator.getGamepads() : [], out = [];
        for (var i = 0; i < list.length; i++) { if (list[i] && list[i].connected) { out.push(list[i]); } }
        return out;
    }
    function bindingText(b) {
        if (!b) { return '(the preset’s)'; }
        return 'number' === typeof b.button ? 'button ' + b.button : 'axis ' + b.axis + (b.invert ? ', reversed' : '');
    }
    function drawPads() {
        var box = byId('pads'), list = pads();
        if (!list.length) { return; }
        box.textContent = '';
        list.forEach(function (pad) {
            box.appendChild(text('h3', pad.id + ('standard' === pad.mapping ? ' (a known layout)' : '')));
            var table = document.createElement('table'), mine = controls.pads[pad.id] || {};
            Object.keys(PadLabels).forEach(function (a) {
                var row = table.insertRow();
                row.insertCell().textContent = PadLabels[a];
                row.insertCell().textContent = bindingText(mine[a]);
                var c = row.insertCell();
                var waiting = listening && listening.pad === pad.id && listening.action === a;
                c.appendChild(button(waiting ? 'Move or press it…' : 'Assign', function () {
                    listening = { pad: pad.id, action: a, rest: pad.axes.slice() };
                    say('Now ' + (AxisActions[a] ? 'move the axis' : 'press the button') + ' for "' + PadLabels[a] + '" (Escape to stop).');
                    drawPads();
                }));
                c.appendChild(document.createTextNode(' '));
                c.appendChild(button('Clear', function () {
                    if (controls.pads[pad.id]) { delete controls.pads[pad.id][a]; }
                    drawPads();
                }));
            });
            box.appendChild(table);
        });
    }
    //  A key pressed while assigning
    document.addEventListener('keydown', function (e) {
        if (!listening) { return; }
        e.preventDefault();
        if ('Escape' === e.code) { listening = null; say(''); drawKeys(); drawPads(); return; }
        if (!listening.key) { return; }
        var list = controls.keys[listening.key] = (controls.keys[listening.key] || []).filter(function (c) { return c !== e.code; });
        list.unshift(e.code);
        controls.keys[listening.key] = list.slice(0, 4);
        say(keyName(e.code) + ' is now "' + KeyLabels[listening.key] + '". Save to keep it.');
        listening = null;
        drawKeys();
    });
    //  Controllers: a button pressed, or an axis moved well away from rest
    function frame() {
        var list = pads();
        list.forEach(function (pad) {
            if (!padSeen[pad.id]) { padSeen[pad.id] = true; drawPads(); }
            if (!listening || listening.pad !== pad.id) { return; }
            var a = listening.action, got = null;
            if (AxisActions[a]) {
                pad.axes.forEach(function (v, i) {
                    var moved = v - (listening.rest[i] || 0);
                    if (!got && Math.abs(moved) > 0.6) {
                        //  each is asked for its positive way (right, back,
                        //  full); moved the other way, it's reversed
                        got = { axis: i, invert: moved < 0 };
                    }
                });
            } else {
                pad.buttons.forEach(function (b, i) { if (!got && (b.pressed || b.value > 0.5)) { got = { button: i }; } });
            }
            if (got) {
                controls.pads[pad.id] = controls.pads[pad.id] || {};
                controls.pads[pad.id][a] = got;
                say(bindingText(got) + ' is now "' + PadLabels[a] + '". Save to keep it.');
                listening = null;
                drawPads();
            }
        });
        requestAnimationFrame(frame);
    }
    byId('save').addEventListener('submit', function () {
        controls.preset = byId('preset').value;
        var d = parseFloat(byId('dead').value);
        if (d >= 0 && d <= 0.9) { controls.dead = d; }
        byId('controls').value = JSON.stringify(controls);
    });
    fetch('/me/controls.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (c) {
        controls = c;
        byId('preset').value = c.preset;
        byId('dead').value = c.dead;
        drawKeys();
        drawPads();
        requestAnimationFrame(frame);
    }).catch(function () { say('Your controls could not be read. Reload the page to try again.'); });
})();
`;
