//  A thing's model taken away as it looks now, to be worked on in Blender or
//  any other tool, and brought back in its place (model_trips.ts): the panel's
//  Model file.
//  Part of the map's script (map.js says how they go together).

var ModelName = 'Model file', ownModelList = null, modelBusy = false;
function modelSaid(text, ok) {
    lastSaid = { text: text, ok: ok, at: Date.now() };
    showBuild();
}
//  Asked for as a file, so that one that can't be made says why here
function takeModelAway(t, done) {
    edit({ op: 'export', thing: t.id.replace(/^built:/, '') }, function (r) {
        if (!r.ok || !r.taking) { done(); return; }
        modelSaid('Making the file…', true);
        fetch(r.taking.url, { credentials: 'same-origin' })
            .then(function (got) {
                return got.ok ? got.blob() : got.json().then(function (j) { throw new Error(j.error); });
            })
            .then(function (blob) {
                var a = document.createElement('a'), at = URL.createObjectURL(blob);
                a.href = at;
                a.download = r.taking.name;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(function () { URL.revokeObjectURL(at); }, 60000);
                modelSaid(r.taking.name + ' is yours (' + (blob.size / 1048576).toFixed(1) + ' MB): in your downloads.', true);
            })
            .catch(function (e) { modelSaid(e.message || 'The hub didn’t answer.', false); })
            .then(done);
    }, true);
}
function bringModelBack(t, file, own, asFile, done) {
    var q = new URLSearchParams({ thing: t.id.replace(/^built:/, ''), size: asFile ? 'file' : 'thing' });
    if (own) { q.set('node', own); }
    modelSaid(own ? 'Fetching it from your node…' : 'Sending it…', true);
    fetch('/space/model/back?' + q.toString(), { method: 'POST', body: own ? null : file, credentials: 'same-origin', headers: { 'Content-Type': 'model/gltf-binary' } })
        .then(function (r) { return r.json(); })
        .then(function (r) { modelSaid(r.ok ? r.said : (r.error || 'That failed.'), !!r.ok); })
        .catch(function () { modelSaid('That failed: the hub didn’t answer.', false); })
        .then(done);
}
//  put in |box|: the two ways, and what goes with them
function modelRows(t, box) {
    var press = function (words, tip, does, into) {
        var b = html('button', words, 'small');
        b.type = 'button';
        b.title = tip;
        b.disabled = modelBusy;
        b.addEventListener('click', does);
        into.appendChild(b);
        return b;
    };
    var busy = function (on) {
        modelBusy = on;
        Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = on; });
        if (!on) { freshPanel(); freshStood(); }
    };
    var out = html('div', undefined, 'row');
    press('Export', 'Its model as it looks now, in one .glb file, which Blender opens', function () { busy(true); takeModelAway(t, function () { busy(false); }); }, out);
    box.appendChild(out);
    box.appendChild(html('p', 'As it looks now, its changed parts and materials made part of it, with its maker’s credit. What’s hidden or taken off is left out.', 'dim'));
    if (!building.uploads) { return; }
    var line = function (words, input) {
        var l = html('label', words + ' ');
        l.appendChild(input);
        box.appendChild(l);
        return input;
    };
    var file = document.createElement('input');
    file.type = 'file';
    file.accept = '.glb';
    line('Bring back', file);
    var own = document.createElement('select');
    var fillOwn = function () {
        while (own.firstChild) { own.removeChild(own.firstChild); }
        [['', ownModelList ? 'none' : 'looking…']].concat((ownModelList || []).map(function (m) { return [m.sha256, m.path]; })).forEach(function (x) {
            var o = html('option', x[1]);
            o.value = x[0];
            own.appendChild(o);
        });
        own.parentNode.hidden = !!ownModelList && !ownModelList.length;
    };
    line('or from your node', own);
    fillOwn();
    fetch('/space/model/mine', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (r) {
            var was = own.value;
            ownModelList = r.models || [];
            fillOwn();
            own.value = was;
        })
        .catch(function () { ownModelList = []; fillOwn(); });
    file.addEventListener('change', function () { own.value = ''; });
    own.addEventListener('change', function () { file.value = ''; });
    var keep = document.createElement('input');
    keep.type = 'checkbox';
    keep.checked = true;
    line('As large as it is in the file, on the same spot', keep).title = 'Unticked: made as tall as this is now, standing where this does';
    var back = html('div', undefined, 'row');
    press('Bring it back', 'This is then drawn as that file (Undo brings the old one back)', function () {
        var f = file.files && file.files[0];
        if (!f && !own.value) { modelSaid('Choose a .glb file first.', false); return; }
        busy(true);
        bringModelBack(t, f, own.value, keep.checked, function () { busy(false); });
    }, back);
    box.appendChild(back);
    box.appendChild(html('p', 'For this model, changed: it keeps its maker’s credit, with your name as who changed it. The hub keeps a copy, so it stays when your computer is off. A model of another kind goes up by Upload a look.', 'dim'));
}
