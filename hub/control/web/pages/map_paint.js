//  The paint gun's colours: round one's wheel while one holds it, the one it
//  has now in the middle; the last ones used, in a list; and any other, mixed or
//  typed. In a headset the list and the mixer are panels by one's hand
//  (space_slate.js). A colour chosen is the gun's own (everyone sees it), and
//  each thing clicked is painted with it, until one stops or puts it down.
//  Part of the map's script (map.js says how they go together).
var PaintsKept = 10, PaintsAt = 'hub-paint-colours';
var PaintRound = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'black'];
var paintBox = null, paintMix = null;
//  how it paints: a solid coat, or a model's pattern kept; all of a model, or
//  the part clicked
var paintSolid = false, paintWhole = false;
//  the finish the eyedropper took ({metal, rough, clear, bright}), painted on
//  with whatever colour, or null, each thing's own; and whether it takes one
var paintFinish = null;
//  what the eyedropper takes: colour, finish too, or texture too (all)
var paintTakes = 'all';
//  the texture in the gun, or null: the library's ({name, n, scale, words,
//  colour, url}), or a model's ({of, m, size, and the rest}); all the library
//  has, once asked for; the last taken of models, the newest first; and which
//  asking of the hub for one is the latest
var paintTexture = null, paintPictures = null, paintCopied = [], paintAsking = 0;
var CopiedKept = 6;

//  The colours last painted with, the newest first: this browser's own
function paintsUsed() {
    var list = null;
    try { list = JSON.parse(localStorage.getItem(PaintsAt)); } catch (err) { /* none */ }
    return (Array.isArray(list) ? list : []).filter(function (c) { return /^#[0-9a-f]{6}$/.test(c); }).slice(0, PaintsKept);
}
function paintUsed(c) {
    var list = [c].concat(paintsUsed().filter(function (x) { return x !== c; })).slice(0, PaintsKept);
    try { localStorage.setItem(PaintsAt, JSON.stringify(list)); } catch (err) { /* not kept */ }
}
//  What's typed as a colour: a name, a code (#d33b3b, d33b3b, #d33) or red,
//  green and blue (211, 59, 59); null for none of them
function paintRead(text) {
    var s = String(text).trim().toLowerCase(), m;
    if (Object.prototype.hasOwnProperty.call(Colours, s)) { return Colours[s]; }
    if ((m = /^#?([0-9a-f]{6})$/.exec(s))) { return '#' + m[1]; }
    if ((m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s))) { return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]; }
    m = /^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/.exec(s);
    return m && m.slice(1).every(function (n) { return n <= 255; }) ? paintHex(m.slice(1).map(Number)) : null;
}
function paintHex(rgb) { return '#' + rgb.map(function (n) { return ('0' + Math.round(n).toString(16)).slice(-2); }).join(''); }
function paintRgb(hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }); }
//  Hue (0 to 360), how full and how light (0 to 1), and back
function paintHsv(hex) {
    var c = paintRgb(hex).map(function (n) { return n / 255; }), most = Math.max.apply(null, c), d = most - Math.min.apply(null, c);
    var h = !d ? 0 : most === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : most === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    return { h: h * 60, s: most ? d / most : 0, v: most };
}
function paintOfHsv(x) {
    return paintHex([5, 3, 1].map(function (n) {
        var k = (n + x.h / 60) % 6;
        return 255 * (x.v - x.v * x.s * Math.max(0, Math.min(k, 4 - k, 1)));
    }));
}
function paintName(c) {
    return Object.keys(Colours).filter(function (n) { return Colours[n] === c; })[0] || c;
}

//  The paint gun one holds, or null; and the colour in it
function paintGun() {
    var gun = null;
    if (state) { state.entities.forEach(function (e) { if (e.heldBy === you && 'built' === e.type && 'paint' === e.tool) { gun = e; } }); }
    return gun;
}
function paintNow(gun) { return (gun.play && gun.play.colour) || gun.colour || Colours.red; }
//  What's aimed: the gun's ({paint, and colour, pick or off}), only while one has it
function aimed() {
    if (useAim && useAim.paint && !paintGun()) { useAim = null; }
    return useAim;
}
//  What painting does now, said, and kept in the line by the view till one
//  stops: on a phone the status line is off the screen
var paintSaid = '';
function sayPaint(what, how) {
    paintSaid = what;
    setStatus(what + ': ' + how);
}
//  |c| put in the gun, and painting with it from now on: over a texture, if
//  there's one, tinting it
function paintWith(c) {
    closePaint(true);
    paintAsking++;
    useAim = { paint: true, colour: c };
    edit({ op: 'use', colour: c }, function (r) { if (!r.ok) { setStatus(String(r.said || '')); } }, true);
    sayPaint('Painting ' + paintName(c) + (paintTexture ? ' over ' + textureWords(paintTexture) : '') + (paintFinish ? ', ' + finishWords(paintFinish) : ''), pointing('click or tap each thing. Escape, or the gun’s wheel, stops.', 'point at each thing and press the trigger. The wheel’s button stops.'));
    if (state) { draw(); }
}
//  Its ring: the common colours, the last ones, and any other
function paintItems(gun, from, at) {
    var now = paintNow(gun), used = paintsUsed().filter(function (c) { return c !== now; });
    var item = function (c, name) { return { icon: '', fill: c, label: name, does: function () { paintWith(c); } }; };
    return PaintRound.map(function (n) { return item(Colours[n], n.charAt(0).toUpperCase() + n.slice(1)); })
        .concat(used.length ? [{ icon: '🕘', fill: used[0], label: 'The colours you used last', does: function () { showPaints(gun, at); } }] : [])
        .concat(threeD ? [{ icon: '🎯', label: 'Eyedropper: take the ' + TakesWords[paintTakes] + ' of what you point at', does: function () {
            useAim = { paint: true, pick: true };
            sayPaint('Eyedropper', pointing('click or tap what you want to copy.', 'point at what you want to copy and press the trigger.'));
            if (state) { draw(); }
        } }] : [])
        .concat([{ icon: '🖌', label: 'How it paints, and taking paint off', stays: true, does: function () { howWheel(gun, from, at); } }])
        .concat([{ icon: '🎨', label: 'Any colour: mix it, or type its code', does: function () { mixPaint(gun, at); } }]);
}

//  How it paints what's drawn as a model, and taking the paint off
function howWheel(gun, from, at) {
    var again = function (change) { return function () { change(); howWheel(gun, from, at); }; };
    showWheel('How it paints', [{ from: 3, to: 6.4, items: [
        { icon: paintSolid ? '⬛' : '▦', words: 'Coat', label: paintSolid ? 'A solid coat: the pattern covered' : 'A tint: the pattern shows through', state: paintSolid ? 'solid' : 'pattern kept', stays: true, does: again(function () { paintSolid = !paintSolid; }) },
        { icon: paintWhole ? '🪑' : '🧩', words: 'Paints', label: paintWhole ? 'All of the thing you click' : 'The part you click, where a model has parts', state: paintWhole ? 'whole thing' : 'one part', stays: true, does: again(function () { paintWhole = !paintWhole; }) },
        { icon: '🎯', words: 'Eyedropper takes', label: 'What the eyedropper takes: the colour; the finish too (metal, shine, glow, see-through); or the texture too', state: TakesWords[paintTakes], stays: true, does: again(function () { paintTakes = { colour: 'finish', finish: 'all', all: 'colour' }[paintTakes]; }) },
        { icon: '🧱', words: 'Textures', label: 'Paint with wood, brick, tiles and more', state: paintTexture ? textureWords(paintTexture) : 'none', does: function () { askPictures(function () { showTextures(gun, at); }); } },
    ].concat(paintTexture ? [
        { icon: '📏', words: 'Texture size', label: 'How large its pattern is', state: Math.round((paintTexture.scale || 1) * 100) + '%', stays: true, does: again(function () { var s = paintTexture.scale || 1; paintTexture.scale = s >= 4 ? 0.25 : s * 2; }) },
    ] : [], paintFinish ? [
        { icon: '✨', words: 'Finish', label: 'Painting with a copied finish: press to leave each thing’s own', state: finishWords(paintFinish), stays: true, does: again(function () { paintFinish = null; }) },
    ] : [], [
        { icon: '🧽', words: 'Remove paint', label: 'Take the paint off: then click each thing', does: function () {
            useAim = { paint: true, off: true };
            sayPaint('Taking paint off', pointing('click or tap each thing. Escape, or the gun’s wheel, stops.', 'point at each thing and press the trigger. The wheel’s button stops.'));
            if (state) { draw(); }
        } },
        { icon: '↩', words: 'Colours', label: 'Back to the colours', stays: true, does: function () { wheelOn(gun.id, from, at); } },
    ]) }], from, at, paintNow(gun));
}
var TakesWords = { colour: 'colour only', finish: 'colour and finish', all: 'colour, finish and texture' };
function textureWords(x) { return x.words || x.name; }
function modelTextureWords(x) { return (x.patch ? 'a patch of ' : '') + 'the ' + x.from + '’s texture'; }
//  The library's pictures, asked for once
function askPictures(then) {
    if (paintPictures) { then(); return; }
    edit({ op: 'library', suits: 'paint' }, function (r) {
        if (!r.ok || !r.library) { setStatus(String(r.said || '')); return; }
        paintPictures = [];
        r.library.forEach(function (l) { l.variants.forEach(function (v) { paintPictures.push({ name: l.name, n: v.n, words: v.words, colour: v.colour, url: v.url }); }); });
        then();
    }, true);
}
//  Texture |x| put in the gun, in its own colours, and painting with it
function layWith(x) {
    closePaint(true);
    paintAsking++;
    paintTexture = Object.assign({ scale: 1 }, x);
    useAim = { paint: true };
    sayPaint('Painting ' + textureWords(x) + (paintFinish ? ', ' + finishWords(paintFinish) : ''), pointing('click or tap each thing. Escape, or the gun’s wheel, stops.', 'point at each thing and press the trigger. The wheel’s button stops.'));
    if (state) { draw(); }
}
function noTexture() {
    closePaint(true);
    paintTexture = null;
    var gun = paintGun();
    if (gun) { paintWith(paintNow(gun)); }
}
//  The textures to choose from: small pictures; in a headset, their colours
//  and names
function showTextures(gun, at) {
    var all = paintCopied.concat(paintPictures);
    if (headset) {
        var cells = all.map(function (x) { return { words: x.words, fill: x.colour, wide: 3, ink: paintInk(x.colour || '#888888'), does: function () { closePaintSlate(); layWith(x); } }; }), rows = [];
        cells.push({ words: 'No texture', wide: 3, does: function () { closePaintSlate(); noTexture(); } });
        for (var i = 0; i < cells.length; i += 3) { rows.push({ name: '', cells: cells.slice(i, i + 3) }); }
        paintSlate(gun, 'Textures', rows);
        return;
    }
    var box = openPaint('Textures', 'textures', at);
    all.forEach(function (x) {
        var b = paintButton('', function () { layWith(x); }, 'swatch');
        b.style.background = (x.colour || '#888888') + ' url("' + x.url + '") center / cover';
        b.title = x.words;
        b.setAttribute('aria-label', x.words);
        box.appendChild(b);
    });
    box.appendChild(paintButton('No texture', noTexture));
}
//  A finish in words: "shiny metal", "matte", "shiny, see-through"
function finishWords(f) {
    var shine = f.rough < 0.35 ? 'shiny' : f.rough < 0.7 ? 'satin' : 'matte';
    return [f.metal >= 0.5 ? shine + ' metal' : shine].concat(f.clear > 0.05 ? ['see-through'] : [], f.bright > 0 ? ['glowing'] : []).join(', ');
}
//  What the eyedropper was pointed at: #rrggbb, or null where nothing's, and
//  its finish and its texture where the view says; or |from|, which model's it
//  is, for the hub to take out of its file
function pickedColour(c, finish, texture, from) {
    if (c && finish && 'colour' !== paintTakes) { paintFinish = finish; }
    if (c) { paintTexture = null; }
    if (c && texture && texture.of && 'all' === paintTakes) {
        layWith(Object.assign({ words: modelTextureWords(texture) }, texture));
        if (texture.tint && texture.colour) { paintWith(texture.colour); }
    }
    else if (c && texture && 'all' === paintTakes) {
        askPictures(function () {
            var x = paintPictures.filter(function (p) { return p.name === texture.name && p.n === texture.n; })[0];
            layWith(Object.assign({}, x || texture, { scale: texture.scale || 1 }));
            if (texture.tint && texture.colour) { paintWith(texture.colour); }
        });
    }
    else if (c) {
        paintWith(c);
        if (from && 'all' === paintTakes) { askTexture(from, c); }
    } else { setStatus('There’s no colour to take there: try something else, or Escape.'); }
}
//  Why a model's texture wasn't taken, after its colour was
var NoTextureWords = {
    plain: 'It has no texture, only its colour.',
    sheet: 'Its texture is cut to fit it and doesn’t repeat, so only its colour was taken.',
    small: 'Its texture is in pieces too small to copy there, so only its colour was taken: try a larger part of it.',
    notYours: 'Its texture isn’t one that may be copied, so only its colour was taken.',
    busy: 'The hub is busy with others’ textures, so only its colour was taken: try again in a minute.',
    failed: 'Its texture couldn’t be read, so only its colour was taken.',
};
//  The texture of the model |from| says, at the point it says: painted with
//  once it's here, unless one has chosen something else meanwhile; |c|, its
//  colour there, is painted with till then
function askTexture(from, c) {
    var mine = ++paintAsking, q = new URLSearchParams({ of: from.of, at: from.at.join(','), size: from.size });
    if (from.way) { q.set('way', from.way.join(',')); }
    if (undefined !== from.m) { q.set('m', from.m); }
    sayPaint('Painting ' + paintName(c), 'looking at its texture…');
    if (state) { draw(); }
    fetch('/space/texture?' + q.toString(), { method: 'POST', credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .catch(function () { return { no: 'failed' }; })
        .then(function (r) {
            if (mine !== paintAsking || !(aimed() || {}).paint) { return; }
            var t = r.texture;
            if (!t) { setStatus('Painting ' + paintName(c) + '. ' + (r.error || NoTextureWords[r.no] || NoTextureWords.plain)); return; }
            var sides = t.pictures.colour, x = { of: t.of, m: t.m, patch: t.patch, size: from.size, words: modelTextureWords(t), colour: t.colour, url: sides[Object.keys(sides)[0]] };
            //  (as the whole of it takes the light, not that one dot)
            if (paintFinish) { paintFinish = Object.assign({}, paintFinish, t.finish); }
            paintCopied = [x].concat(paintCopied.filter(function (p) { return p.of !== x.of || p.m !== x.m || String(p.patch) !== String(x.patch); })).slice(0, CopiedKept);
            layWith(x);
        });
}
//  What of the thing |id| the gun paints, put in |m|: |material| of its model
function paintAs(m, aim, material) {
    if (aim.off) { m.remove = true; return; }
    //  (none said: the texture's own colours)
    if (aim.colour) { m.colour = aim.colour; }
    if (paintTexture) {
        m.texture = paintTexture.of ? { of: paintTexture.of, m: paintTexture.m, size: paintTexture.size || 1 } : { name: paintTexture.name, n: paintTexture.n };
        if (paintTexture.patch) { m.texture.patch = paintTexture.patch; }
        m.texture.scale = paintTexture.scale || 1;
    }
    if (paintSolid) { m.how = 'plain'; }
    if (paintFinish) { m.finish = paintFinish; }
    if (!paintWhole && 'number' === typeof material) { m.material = material; }
}

//  ── On the page: a small window over the view, where the wheel was ─────
function openPaint(name, className, at) {
    closePaint();
    var box = paintBox = html('div', undefined, 'paint-box ' + className), over = wheel.parentNode, all = over.getBoundingClientRect();
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', name);
    box.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if ('Escape' === e.key) { e.preventDefault(); closePaint(true); }
    });
    box.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    over.appendChild(box);
    //  (once it's filled: whole within the view)
    setTimeout(function () {
        var b = box.getBoundingClientRect(), within = function (v, size, most) { return Math.max(4, Math.min(most - size - 4, v - size / 2)) + 'px'; };
        box.style.left = within(at ? at.x - all.left : all.width / 2, b.width, all.width);
        box.style.top = within(at ? at.y - all.top : all.height / 2, b.height, all.height);
        var first = box.querySelector('button, input');
        if (first) { first.focus({ preventScroll: true }); }
    }, 0);
    return box;
}
function closePaint(back) {
    paintMix = null;
    if (!paintBox) { return; }
    paintBox.remove();
    paintBox = null;
    if (back) { (threeD ? document.querySelector('#space-3d canvas') : svg).focus({ preventScroll: true }); }
}
document.addEventListener('pointerdown', function (e) { if (paintBox && !paintBox.contains(e.target)) { closePaint(); } });
function paintButton(words, does, className) {
    var b = html('button', words, className);
    b.type = 'button';
    b.addEventListener('click', does);
    return b;
}

//  The last ones, one under another
function showPaints(gun, at) {
    var used = paintsUsed();
    if (headset) {
        paintSlate(gun, 'Colours you used last', used.map(function (c) { return { name: '', cells: [{ words: paintName(c), fill: c, wide: 3, ink: paintInk(c), does: function () { closePaintSlate(); paintWith(c); } }] }; }));
        return;
    }
    var box = openPaint('Colours you used last', 'paints', at);
    used.forEach(function (c) {
        var b = paintButton('', function () { paintWith(c); }, 'swatch');
        b.style.background = c;
        b.title = paintName(c);
        b.setAttribute('aria-label', paintName(c));
        box.appendChild(b);
    });
    box.addEventListener('keydown', function (e) {
        var step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [].slice.call(box.children);
        if (step) { e.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); }
    });
}
//  black or white, whichever is read more easily on |c|
function paintInk(c) {
    var x = paintRgb(c);
    return 0.3 * x[0] + 0.59 * x[1] + 0.11 * x[2] > 140 ? '#111111' : '#ffffff';
}

//  Any colour: how full and light in a square, its hue under it, and its code
function mixPaint(gun, at) {
    var was = paintNow(gun);
    if (headset) { paintMix = { gun: gun.id, rgb: paintRgb(was) }; mixSlate(); return; }
    var box = openPaint('Mix a colour', 'mixer', at), x = paintHsv(was);
    var square = html('div', undefined, 'square'), dot = html('span', undefined, 'dot'), hue = document.createElement('input'), code = document.createElement('input'), why = html('p', '', 'why');
    var before = html('span', undefined, 'before'), after = html('span', undefined, 'after'), pair = html('div', undefined, 'pair'), row = html('div', undefined, 'row');
    square.tabIndex = 0;
    square.setAttribute('role', 'slider');
    square.setAttribute('aria-label', 'How full and how light: the arrow keys');
    square.appendChild(dot);
    hue.type = 'range'; hue.min = 0; hue.max = 359; hue.className = 'hue';
    hue.setAttribute('aria-label', 'Hue');
    code.type = 'text'; code.maxLength = 24; code.spellcheck = false; code.autocomplete = 'off';
    code.title = 'Its code (#d33b3b), or its red, green and blue (211, 59, 59)';
    code.setAttribute('aria-label', code.title);
    before.style.background = was;
    before.title = 'As it is now';
    after.title = 'As it would be';
    var show = function (typing) {
        var c = paintOfHsv(x);
        square.style.setProperty('--hue', 'hsl(' + x.h + ' 100% 50%)');
        square.setAttribute('aria-valuetext', c);
        dot.style.left = x.s * 100 + '%';
        dot.style.top = (1 - x.v) * 100 + '%';
        after.style.background = c;
        hue.value = Math.round(x.h);
        why.textContent = '';
        if (!typing) { code.value = c; }
    };
    var to = function (e) {
        var b = square.getBoundingClientRect(), part = function (v) { return Math.max(0, Math.min(1, v)); };
        x.s = part((e.clientX - b.left) / b.width);
        x.v = 1 - part((e.clientY - b.top) / b.height);
        show();
    };
    square.addEventListener('pointerdown', function (e) { square.setPointerCapture(e.pointerId); to(e); });
    square.addEventListener('pointermove', function (e) { if (square.hasPointerCapture(e.pointerId)) { to(e); } });
    square.addEventListener('keydown', function (e) {
        var way = { ArrowLeft: ['s', -1], ArrowRight: ['s', 1], ArrowUp: ['v', 1], ArrowDown: ['v', -1] }[e.key];
        if (way) { e.preventDefault(); x[way[0]] = Math.max(0, Math.min(1, x[way[0]] + way[1] * 0.02)); show(); }
    });
    hue.addEventListener('input', function () {
        x.h = +hue.value;
        //  (white, black and grey look the same in every hue: a full colour)
        if (x.s < 0.15 || x.v < 0.2) { x.s = 0.85; x.v = 0.9; }
        show();
    });
    var read = function () {
        var c = paintRead(code.value);
        //  (a grey has no hue of its own: the one it had kept)
        if (c) { var h = x.h; x = paintHsv(c); if (!x.s) { x.h = h; } show(true); }
        return c;
    };
    code.addEventListener('input', read);
    var select = function () {
        var c = paintRead(code.value);
        if (!c) { why.textContent = 'That’s not a colour: try #d33b3b, or 211, 59, 59.'; code.focus(); return; }
        paintWith(c);
    };
    code.addEventListener('keydown', function (e) { if ('Enter' === e.key) { e.preventDefault(); select(); } });
    pair.appendChild(before);
    pair.appendChild(after);
    row.appendChild(pair);
    row.appendChild(code);
    var ends = html('div', undefined, 'row');
    ends.appendChild(paintButton('Select', select, 'primary'));
    ends.appendChild(paintButton('Cancel', function () { closePaint(true); }));
    [square, hue, row, why, ends].forEach(function (n) { box.appendChild(n); });
    show();
}

//  ── In a headset: the same as panels ──────────────────────────────────
function paintSlate(gun, title, rows, stays) {
    closeSlate();
    headset.slate({ id: gun.id, title: title, said: '', rows: rows }, {
        press: function (r, c) { rows[r].cells[c].does(); },
        closed: function () { paintMix = null; closeTyping(); },
    }, !stays);
}
function closePaintSlate() {
    paintMix = null;
    closeTyping();
    if (headset) { headset.slate(null); }
}
function mixSlate(stays) {
    var gun = paintGun(), mix = paintMix, c = paintHex(mix.rgb);
    if (!gun) { closePaintSlate(); return; }
    var add = function (i, by) { return function () { mix.rgb[i] = Math.max(0, Math.min(255, mix.rgb[i] + by)); mixSlate(true); }; };
    var rows = ['Red', 'Green', 'Blue'].map(function (n, i) {
        return { name: n, cells: [{ words: '−−', again: true, does: add(i, -25) }, { words: '−', again: true, does: add(i, -5) }, { words: String(mix.rgb[i]), wide: 1.7 }, { words: '+', again: true, does: add(i, 5) }, { words: '++', again: true, does: add(i, 25) }] };
    });
    rows.push({ name: 'Colour', cells: [{ words: c, fill: c, ink: paintInk(c), wide: 2 }, { words: 'Type its code…', wide: 2, does: function () {
        typeIn({ title: 'A colour’s code', value: c, max: 24, lines: 1, done: function (v) {
            var to = paintRead(v);
            if (!to) { return 'Try #d33b3b, or 211, 59, 59.'; }
            mix.rgb = paintRgb(to);
            paintMix = mix;
            mixSlate(true);
            return '';
        } });
    } }] });
    rows.push({ name: '', cells: [{ words: 'Select', fill: '#1f5a3a', does: function () { closePaintSlate(); paintWith(c); } }, { words: 'Cancel', does: closePaintSlate }] });
    paintSlate(gun, 'Mix a colour', rows, stays);
}
