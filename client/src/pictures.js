//  Pictures of the world, kept by F12 (the owner's, 2026-12-27): PNG files in
//  a folder of the user's Pictures, named by when. Nothing is sent anywhere

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const two = n => String(n).padStart(2, '0');

//  |when|, by this computer's clock, as a file's name that sorts by time
export function pictureName(when, again = 1) {
    const day = [when.getFullYear(), two(when.getMonth() + 1), two(when.getDate())].join('-');
    const time = [when.getHours(), when.getMinutes(), when.getSeconds()].map(two).join('.');
    return `Cyberclient ${day} ${time}${again > 1 ? ` (${again})` : ''}.png`;
}

//  |png| kept in |folder| (made if need be), never over another: its name
export function keepPicture(folder, png, when = new Date()) {
    mkdirSync(folder, { recursive: true });
    for (let again = 1; ; again++) {
        const name = pictureName(when, again);
        try {
            writeFileSync(join(folder, name), png, { flag: 'wx' });
            return name;
        } catch (e) {
            if ('EEXIST' !== e.code || again >= 100) {
                throw e;
            }
        }
    }
}

//  Scripts for the hub's page: the last word taken away before a picture (and
//  drawn so), and a word said over the world for a moment, full screen or not
export const Hush = `new Promise(done => {
    document.getElementById('client-word')?.remove();
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
    setTimeout(done, 250);
})`;
export const saying = words => `(() => {
    document.getElementById('client-word')?.remove();
    const p = document.createElement('div');
    p.id = 'client-word';
    p.setAttribute('role', 'status');
    p.textContent = ${JSON.stringify(words)};
    Object.assign(p.style, { position: 'fixed', left: '50%', bottom: '3rem', transform: 'translateX(-50%)', zIndex: 2147483647, padding: '.5rem 1rem', borderRadius: '.4rem', background: 'rgba(0,0,0,.8)', color: '#fff', font: '1rem system-ui', pointerEvents: 'none' });
    (document.fullscreenElement || document.body).append(p);
    setTimeout(() => p.remove(), 2500);
})()`;
