//  Typing in a headset (H56): the keyboard the view stands before one there
//  (web/space_slate.js), its keys, and what they do to what's typed. Both hands
//  may type, each press by itself as its trigger goes down; so does a real
//  keyboard, if one has it to hand.
//  Part of the map's script (map.js says how they go together).
var typing = null;
var KeyRows = {
    letters: ['1234567890', 'qwertyuiop', 'asdfghjkl\'', 'zxcvbnm,.?'],
    symbols: ['1234567890', '!@#$%^&*()', '-_=+[]{}\\|', ';:"/<>~`€£'],
};
//  |what|: { title, value, max, lines (seen at once; more than one, and it may
//  have new lines), done(value), which says why not, or '' }
function typeIn(what) {
    if (!headset) { return; }
    typing = { what: what, value: what.value, at: what.value.length, shift: '', symbols: false };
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
    //  (a capital, then small ones again, unless it's locked)
    if ('once' === k.shift) { k.shift = ''; }
    showKeys(false);
}
function typeBack() {
    var k = typing, n = lastLetter(k.value.slice(0, k.at));
    k.value = k.value.slice(0, k.at - n) + k.value.slice(k.at);
    k.at -= n;
    showKeys(false);
}
//  how long the last letter of |text| is: two for an emoji's halves
function lastLetter(text) { var all = Array.from(text); return all.length ? all[all.length - 1].length : 0; }
function typeMove(by) {
    var k = typing;
    k.at += by < 0 ? -lastLetter(k.value.slice(0, k.at)) : (Array.from(k.value.slice(k.at))[0] || '').length;
    showKeys(false);
}
function typeDone() {
    var why = typing.what.done(typing.value);
    if (why) { setStatus(why); return; }
    closeTyping();
}
function showKeys(anew) {
    var k = typing, many = k.what.lines > 1;
    var key = function (words, does, more) { return Object.assign({ words: words, does: does }, more); };
    var rows = KeyRows[k.symbols ? 'symbols' : 'letters'].map(function (row) {
        return { cells: row.split('').map(function (c) {
            var x = k.shift && !k.symbols ? c.toUpperCase() : c;
            return key(x, function () { typed(x); });
        }) };
    });
    rows[0].cells.push(key('⌫', typeBack, { again: true, wide: 1.6, fill: '#3a2a35' }));
    rows[3].cells.unshift(key('⇧', function () { k.shift = !k.shift ? 'once' : 'once' === k.shift ? 'lock' : ''; showKeys(false); }, { wide: 1.6, on: 'lock' === k.shift, fill: 'once' === k.shift ? '#3f4a63' : '', off: k.symbols }));
    rows.push({ cells: [
        key(k.symbols ? 'abc' : '#+=', function () { k.symbols = !k.symbols; showKeys(false); }, { wide: 1.6 }),
        key('Clear', function () { k.value = ''; k.at = 0; showKeys(false); }, { wide: 1.6, off: !k.value }),
        key('◀', function () { typeMove(-1); }, { again: true, off: !k.at }),
        key('space', function () { typed(' '); }, { wide: 4, again: true }),
        key('▶', function () { typeMove(1); }, { again: true, off: k.at >= k.value.length }),
    ].concat(many ? [key('↵', function () { typed('\n'); }, { wide: 1.3 })] : [], [key('Done', typeDone, { wide: 2, fill: '#1f6b45' })]) });
    headset.keys({ title: k.what.title, rows: rows, wide: 29, names: 0, em: 0.0155, typed: { value: k.value, at: k.at, lines: k.what.lines } }, {
        press: function (r, c) { var x = rows[r].cells[c]; if (!x.off) { x.does(); } },
        //  (its cross: as it was)
        closed: function () { typing = null; },
    }, anew);
}
//  A real keyboard while it's open
document.addEventListener('keydown', function (e) {
    if (!typing || !headset || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) { return; }
    var does = 'Backspace' === e.key ? typeBack
        : 'ArrowLeft' === e.key ? function () { typeMove(-1); }
        : 'ArrowRight' === e.key ? function () { typeMove(1); }
        : 'Escape' === e.key ? closeTyping
        : 'Enter' === e.key ? (e.shiftKey && typing.what.lines > 1 ? function () { typed('\n'); } : typeDone)
        : 1 === Array.from(e.key).length ? function () { typed(e.key); } : null;
    if (!does) { return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    does();
}, true);
