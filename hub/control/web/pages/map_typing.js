//  Typing in a headset (H56): the keyboard the view stands before one there
//  (web/space_slate.js), its keys, and what they do to what's typed. Laid out as
//  a real one (US), less the keys with nothing to do in a few words. Both hands
//  may type, each press by itself as its trigger goes down; so does a real
//  keyboard, if one has it to hand.
//  Part of the map's script (map.js says how they go together).
var typing = null;
//  A string: a key each, two letters where Shift has another. The rows are all
//  as wide (16 keys), so what's under what is as on a real one
var KeyRows = [
    ['Esc', '`~ 1! 2@ 3# 4$ 5% 6^ 7& 8* 9( 0) -_ =+', 'Back'],
    ['', 'q w e r t y u i o p [{ ]} \\|', 'Del'],
    ['Caps', 'a s d f g h j k l ;: \'"', 'Enter', 'Home'],
    ['Shift', 'z x c v b n m ,< .> /?', 'Shift', '↑', 'End'],
    ['Clear', '', 'space', 'Done', '←', '↓', '→'],
];
//  how wide those are that aren't one key, in the order they come
var KeyWidths = [[1, 2], [1.5, 1.5, 1], [1.75, 2.25, 1], [2.25, 1.75, 1, 1], [2.25, 1.5, 6.25, 3, 1, 1, 1]];
//  |what|: { title, value, max, lines (seen at once; more than one, and it may
//  have new lines), done(value), which says why not, or '' }
function typeIn(what) {
    if (!headset) { return; }
    //  (holding: the hands on Shift; shifted: it's for the next letter;
    //  spent: something was typed while it was held)
    typing = { what: what, value: what.value, at: what.value.length, caps: false, shifted: false, holding: 0, spent: false };
    showKeys(true);
}
function closeTyping() {
    if (!typing) { return; }
    typing = null;
    if (headset) { headset.keys(null); }
}
function typed(text) {
    var k = typing;
    if (k.value.length + text.length > k.what.max) { setStatus('That’s as long as it may be: ' + k.what.max + ' letters.'); return; }
    k.value = k.value.slice(0, k.at) + text + k.value.slice(k.at);
    k.at += text.length;
    k.spent = true;
    if (!k.holding) { k.shifted = false; }
    showKeys(false);
}
//  Without the letter before where one is, or (|on|) the one after
function typeAway(on) {
    var k = typing, n = on ? nextLetter(k) : lastLetter(k), from = on ? k.at : k.at - n;
    k.value = k.value.slice(0, from) + k.value.slice(from + n);
    k.at = from;
    showKeys(false);
}
//  how long the letter before, or after, is: two for an emoji's halves
function lastLetter(k) { var all = Array.from(k.value.slice(0, k.at)); return all.length ? all[all.length - 1].length : 0; }
function nextLetter(k) { return (Array.from(k.value.slice(k.at))[0] || '').length; }
//  left, right; up, down, home, end go by the lines as the view has broken them
function typeMove(way) {
    var k = typing;
    k.at = 'left' === way ? k.at - lastLetter(k) : 'right' === way ? k.at + nextLetter(k) : headset.lineAt(way);
    showKeys(false);
}
function typeEnter() { if (typing.what.lines > 1) { typed('\n'); } else { typeDone(); } }
function typeDone() {
    var why = typing.what.done(typing.value);
    if (why) { setStatus(why); return; }
    closeTyping();
}
//  Shift: held by one hand while the other types; or tapped, for one letter, and
//  tapped again if it isn't wanted
function shiftDown() {
    var k = typing;
    if (!k.holding) { k.spent = k.shifted; }
    k.holding++;
    k.shifted = true;
    showKeys(false);
}
function shiftUp() {
    var k = typing;
    if (!k || !k.holding) { return; }
    k.holding--;
    if (!k.holding) { k.shifted = !k.spent; }
    showKeys(false);
}
//  The keys with a name: what's on them, and what they do
function namedKey(name) {
    var k = typing, move = function (way) { return { does: function () { typeMove(way); }, again: true }; };
    return {
        'Esc': { does: closeTyping, fill: '#5a2430' },
        'Back': { words: '⌫ Back', does: function () { typeAway(false); }, again: true, fill: '#3a2a35' },
        'Del': { does: function () { typeAway(true); }, again: true, fill: '#3a2a35' },
        'Caps': { words: 'Caps Lock', does: function () { k.caps = !k.caps; showKeys(false); }, on: k.caps },
        'Shift': { words: '⇧ Shift', does: shiftDown, up: shiftUp, on: k.shifted },
        'Enter': { words: '↵ Enter', does: typeEnter },
        'Home': move('home'), 'End': move('end'), '↑': move('up'), '↓': move('down'), '←': move('left'), '→': move('right'),
        'Clear': { words: 'Clear all', does: function () { k.value = ''; k.at = 0; showKeys(false); }, off: !k.value },
        'space': { does: function () { typed(' '); }, again: true },
        'Done': { does: typeDone, fill: '#1f6b45' },
    }[name];
}
function letterKey(pair) {
    var k = typing, low = pair[0], other = pair[1];
    //  (Caps Lock is for letters alone, and Shift undoes it, as on a real one)
    var x = other ? (k.shifted ? other : low) : k.shifted !== k.caps ? low.toUpperCase() : low;
    return { words: x, small: other ? (k.shifted ? low : other) : '', does: function () { typed(x); } };
}
function showKeys(anew) {
    var k = typing;
    var rows = KeyRows.map(function (row, r) {
        var cells = [], n = 0;
        row.forEach(function (one) {
            if (one.indexOf(' ') > 0) { one.split(' ').forEach(function (pair) { cells.push(letterKey(pair)); }); return; }
            //  (nothing: a gap, where a real one has Tab, or Alt)
            cells.push(Object.assign({ words: one, wide: KeyWidths[r][n++] }, one && namedKey(one)));
        });
        return { cells: cells };
    });
    headset.keys({ title: k.what.title, rows: rows, wide: 43.5, names: 0, em: 0.0155, typed: { value: k.value, at: k.at, lines: k.what.lines } }, {
        press: function (r, c) { var x = rows[r].cells[c]; if (!x.off) { x.does(); } },
        release: shiftUp,
        //  (its cross: as it was)
        closed: function () { typing = null; },
    }, anew);
}
//  A real keyboard while it's open; Ctrl and Enter is Done, whatever the lines
document.addEventListener('keydown', function (e) {
    if (!typing || !headset || e.metaKey || e.altKey || e.isComposing || (e.ctrlKey && 'Enter' !== e.key)) { return; }
    var way = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end' }[e.key];
    var does = way ? function () { typeMove(way); }
        : 'Backspace' === e.key ? function () { typeAway(false); }
        : 'Delete' === e.key ? function () { typeAway(true); }
        : 'Escape' === e.key ? closeTyping
        : 'Enter' === e.key ? (e.ctrlKey ? typeDone : typeEnter)
        : 1 === Array.from(e.key).length ? function () { typed(e.key); } : null;
    if (!does) { return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    does();
}, true);
