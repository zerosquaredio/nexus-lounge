//  A thing's model taken away as it looks now, to be worked on in Blender or
//  any other tool, and brought back in its place (model_trips.ts): the panel's
//  Model file.
//  Part of the map's script (map.js says how they go together).

var ModelName = 'Model file', ownModelList = null, modelBusy = false;
//  the folders of one's node that take files from here (null: no node now),
//  the one last saved in, and where each thing's model was last saved,
//  and as what (its bytes' hash, to tell whether it's been worked on)
var FolderKey = 'hub-model-folder', ownFolders = null, nodeAway = false, savedModels = {}, savedAs = {};
function ownModelAt(path) {
    return (ownModelList || []).filter(function (m) { return m.path === path; })[0];
}
//  one's node's models and folders, asked for again; |now|: as they are there
//  this moment, not as the hub last read them
function askOwnModels(now) {
    return fetch('/space/model/mine' + (now ? '?now=1' : ''), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (r) { ownModelList = r.models || []; ownFolders = r.into || null; nodeAway = !!r.away; })
        .catch(function () { ownModelList = []; ownFolders = null; nodeAway = false; });
}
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
//  the same, saved in |folder| of one's own node
function saveModelToNode(t, folder, done) {
    edit({ op: 'export', thing: t.id.replace(/^built:/, '') }, function (r) {
        if (!r.ok || !r.taking) { done(); return; }
        modelSaid('Making the file, and sending it to your node…', true);
        fetch('/space/model/save/' + r.taking.url.split('/').pop() + '?in=' + encodeURIComponent(folder), { method: 'POST', credentials: 'same-origin' })
            .then(function (got) { return got.json(); })
            .then(function (got) {
                if (!got.kept) { throw new Error(got.error || 'That failed.'); }
                savedModels[t.id] = got.kept;
                modelSaid('Saved on your node: ' + got.kept + '. Work on it there, then Bring it back.', true);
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
    var save = press('Save to my node', 'The same file, put in a folder of your own node', function () {
        try { localStorage.setItem(FolderKey, into.value); } catch (e) { /* not kept */ }
        busy(true);
        //  (the list too: the panel isn't filled again while it's in use)
        saveModelToNode(t, into.value, function () { askOwnModels().then(function () {
                var m = ownModelAt(savedModels[t.id]);
                savedAs[t.id] = m ? m.sha256 : '';
                relist();
                busy(false);
            }); });
    }, out);
    var into = document.createElement('select');
    into.title = 'The folder of your node it goes in';
    into.setAttribute('aria-label', into.title);
    out.appendChild(into);
    box.appendChild(out);
    var none = html('p', '', 'dim');
    box.appendChild(none);
    var fillInto = function () {
        var was = into.value;
        try { was = was || localStorage.getItem(FolderKey); } catch (e) { /* none kept */ }
        while (into.firstChild) { into.removeChild(into.firstChild); }
        (ownFolders || []).forEach(function (f) { into.appendChild(html('option', f)); });
        if (ownFolders && ownFolders.indexOf(was) >= 0) { into.value = was; }
        save.hidden = !ownFolders || !ownFolders.length;
        into.hidden = !ownFolders || ownFolders.length < 2;
        none.textContent = nodeAway ? 'Your node isn’t connected, so nothing can be saved on it now.'
            : 'To save it on your node, let one of its folders take files from the hub, on the node’s own settings page.';
        none.hidden = !nodeAway && (!ownFolders || !!ownFolders.length);
    };
    var relist = fillInto;
    fillInto();
    box.appendChild(html('p', 'As it looks now, its changed parts and materials made part of it, with its maker’s credit. What’s hidden or taken off is left out.', 'dim'));
    if (!building.uploads) { askOwnModels().then(fillInto); return; }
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
        [['', ownModelList ? 'none' : 'looking…']].concat((ownModelList || []).map(function (m) { return [m.path, m.path]; })).forEach(function (x) {
            var o = html('option', x[1]);
            o.value = x[0];
            own.appendChild(o);
        });
        own.value = file.files && file.files.length ? '' : savedModels[t.id] || '';
        if (!own.value) { own.value = ''; }
        own.parentNode.hidden = !!ownModelList && !ownModelList.length;
    };
    line('or from your node', own);
    fillOwn();
    relist = function () { fillInto(); fillOwn(); };
    askOwnModels().then(relist);
    file.addEventListener('change', function () { own.value = ''; });
    own.addEventListener('change', function () { file.value = ''; savedModels[t.id] = own.value; });
    var keep = document.createElement('input');
    keep.type = 'checkbox';
    keep.checked = true;
    line('As large as it is in the file, on the same spot', keep).title = 'Unticked: made as tall as this is now, standing where this does';
    var back = html('div', undefined, 'row');
    press('Bring it back', 'This is then drawn as that file (Undo brings the old one back)', function () {
        var f = file.files && file.files[0];
        if (!f && !own.value) { modelSaid('Choose a .glb file first.', false); return; }
        var path = f ? '' : own.value, asFile = keep.checked, over = function () { busy(false); };
        busy(true);
        if (f) { bringModelBack(t, f, '', asFile, over); return; }
        //  (as it is there now: worked on since the list was read, say)
        modelSaid('Asking your node…', true);
        askOwnModels(true).then(function () {
            var m = ownModelAt(path);
            if (m && m.sha256 === savedAs[t.id]) {
                modelSaid(path + ' is still as it was exported. If you’ve just saved it, try again in a few seconds.', false);
                over();
                return;
            }
            if (m) { bringModelBack(t, null, m.sha256, asFile, over); return; }
            modelSaid(path + ' isn’t on your node now, or it isn’t connected.', false);
            over();
        });
    }, back);
    box.appendChild(back);
    box.appendChild(html('p', 'For this model, changed: it keeps its maker’s credit, with your name as who changed it. The hub keeps a copy, so it stays when your computer is off. A model of another kind goes up by Upload a look.', 'dim'));
}
