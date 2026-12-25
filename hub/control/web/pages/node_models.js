//  A model on "Your node" (node_page.ts) in 3D: its picture pressed, a small
//  window opens under it with the hub's viewer (web/model_viewer.js, read
//  only then). One at a time: another's picture closes it, and so do the
//  same one, its Close button and Escape. Without scripts, or with a key
//  held to open a new tab, the picture is a link to the model's own page.

let open3d = null;

function close3d() {
    if (!open3d) {
        return;
    }
    const { link, box, viewer } = open3d;
    open3d = null;
    if (viewer) {
        viewer.dispose();
    }
    box.remove();
    link.setAttribute('aria-expanded', 'false');
}

//  |inside| under |link|: a line of its own under the model's in the list,
//  or after its picture
function putUnder(link, inside) {
    const row = link.closest('tr');
    if (!row) {
        link.after(inside);
        return inside;
    }
    const line = document.createElement('tr');
    const cell = line.insertCell();
    cell.colSpan = row.cells.length;
    cell.append(inside);
    row.after(line);
    return line;
}

async function show3d(link) {
    close3d();
    const inside = document.createElement('section');
    inside.className = 'node-3d';
    inside.setAttribute('aria-label', `${link.dataset.name} in 3D`);
    const head = document.createElement('header');
    const name = document.createElement('strong');
    name.textContent = link.dataset.name;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'small';
    close.textContent = 'Close';
    close.addEventListener('click', () => {
        close3d();
        link.focus();
    });
    head.append(name, close);
    const stage = document.createElement('div');
    stage.id = 'model-viewer';
    const more = document.createElement('p');
    const page = document.createElement('a');
    page.href = link.href;
    page.target = '_blank';
    page.rel = 'noopener';
    page.textContent = 'Open it in a new tab';
    more.append(page);
    inside.append(head, stage, more);
    const mine = { link, box: putUnder(link, inside), viewer: null };
    open3d = mine;
    link.setAttribute('aria-expanded', 'true');
    inside.scrollIntoView({ block: 'nearest' });
    try {
        const { createModelViewer } = await import('/web/model_viewer.js');
        //  another may have been pressed while that was read
        if (open3d !== mine) {
            return;
        }
        mine.viewer = createModelViewer(stage, link.dataset.model, { label: link.dataset.name, spin: true, backdrop: true });
        await mine.viewer.load();
    } catch {
        if (!mine.viewer) {
            stage.textContent = 'The 3D view couldn’t be opened here.';
        }
    }
    if (open3d === mine) {
        inside.scrollIntoView({ block: 'nearest' });
    }
}

for (const link of document.querySelectorAll('.node-pic')) {
    link.setAttribute('role', 'button');
    link.setAttribute('aria-expanded', 'false');
    link.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
            return;
        }
        e.preventDefault();
        if (open3d && open3d.link === link) {
            close3d();
        } else {
            show3d(link);
        }
    });
    //  as buttons do
    link.addEventListener('keydown', e => {
        if (' ' === e.key) {
            e.preventDefault();
            link.click();
        }
    });
}
document.addEventListener('keydown', e => {
    //  (Escape leaves a full screen first)
    if ('Escape' === e.key && open3d && !document.fullscreenElement && !open3d.box.querySelector('[data-expanded="true"]')) {
        const { link } = open3d;
        close3d();
        link.focus();
    }
});
