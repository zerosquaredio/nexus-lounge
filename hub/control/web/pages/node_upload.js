//  Adding files to the folder shown on "Your node" (node_upload.ts): one
//  after another, each said as it goes; then the folder shown again. Names
//  are only ever set as text.

const box = document.getElementById('node-add');
const picker = document.getElementById('node-add-files');
const list = document.getElementById('node-add-list');
const said = document.getElementById('node-add-said');
const most = Number(box.dataset.max) * 1024 * 1024;
let waiting = [];
let sending = false;
let failed = 0;
let added = 0;

//  (a request whose progress can be shown, which fetch's can't)
function send(file, last, progress) {
    return new Promise(resolve => {
        const to = new URLSearchParams({ in: box.dataset.in, name: file.name });
        if (last) {
            to.set('last', '1');
        }
        const ask = new XMLHttpRequest();
        ask.open('POST', `${box.dataset.to}?${to}`);
        ask.setRequestHeader('Content-Type', 'application/octet-stream');
        ask.responseType = 'json';
        ask.upload.onprogress = e => progress(e.total ? e.loaded / e.total : 0);
        ask.onload = () => resolve(200 === ask.status && ask.response ? ask.response : { error: ask.response?.error ?? `The hub answered ${ask.status}.` });
        ask.onerror = () => resolve({ error: 'It couldn’t be sent: the connection to the hub broke.' });
        ask.send(file);
    });
}

async function go() {
    if (sending) {
        return;
    }
    sending = true;
    while (waiting.length) {
        const { file, line } = waiting.shift();
        const say = words => (line.textContent = `${file.name}: ${words}`);
        if (file.size > most) {
            say(`larger than ${box.dataset.max} MB, so not sent.`);
            failed++;
            continue;
        }
        say('sending…');
        const answer = await send(file, !waiting.length, part => say(part < 1 ? `sending, ${Math.floor(part * 100)}%` : 'your node is fetching it…'));
        if (answer.kept) {
            const name = answer.kept.split('/').pop();
            say(name === file.name ? 'added.' : `added as ${name}.`);
            added++;
        } else {
            say(answer.error);
            failed++;
        }
    }
    sending = false;
    if (added && !failed) {
        location.reload();
        return;
    }
    said.textContent = added ? `${added} added, ${failed} not. ` : '';
    if (added) {
        const again = document.createElement('a');
        again.href = location.pathname + location.search;
        again.textContent = 'Show the folder again';
        said.append(again);
    }
}

function add(files) {
    for (const file of files) {
        const line = document.createElement('li');
        line.textContent = `${file.name}: waiting`;
        list.append(line);
        waiting.push({ file, line });
    }
    void go();
}

picker.addEventListener('change', () => {
    add([...picker.files]);
    picker.value = '';
});
box.addEventListener('dragover', e => {
    e.preventDefault();
    box.classList.add('over');
});
box.addEventListener('dragleave', () => box.classList.remove('over'));
box.addEventListener('drop', e => {
    e.preventDefault();
    box.classList.remove('over');
    add([...e.dataTransfer.files]);
});
//  leaving the page stops what's under way: asked first
window.addEventListener('beforeunload', e => {
    if (sending) {
        e.preventDefault();
    }
});
