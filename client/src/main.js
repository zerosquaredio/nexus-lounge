//  The Windows client: a hub's world in a window of its own, on the
//  computer's fast graphics card. The view is the hub's own page
//  (hub/control/web/space_3d.js), so whatever the hub learns to draw is here
//  too; at first it's set to Ultra. The pages get no more than they would in
//  a browser: no Node, no preload, sandboxed (docs/development/build_client.md)

import { app, BrowserWindow, dialog, Menu, session, shell } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Hush, keepPicture, saying } from './pictures.js';
import { DefaultHub, follow, forBrowser, hubOrigin, isHubs, mayUse, newWindow, plainAgent, sentOn } from './rules.js';

app.enableSandbox();
//  a laptop's own graphics card, not the one in its processor
app.commandLine.appendSwitch('force_high_performance_gpu');
app.userAgentFallback = plainAgent(app.userAgentFallback);

const kept = join(app.getPath('userData'), 'client.json');
let settings = {};
try {
    settings = JSON.parse(readFileSync(kept, 'utf8')) || {};
} catch {
    /* the first time */
}
const keep = more => {
    settings = { ...settings, ...more };
    writeFileSync(kept, JSON.stringify(settings, null, 4));
};

//  --hub=ADDRESS, for this run only; else the one kept
const said = process.argv.find(a => a.startsWith('--hub='))?.slice('--hub='.length);
const hub = hubOrigin(said) || hubOrigin(settings.hub) || DefaultHub;
const windowed = process.argv.includes('--window');

const pagePrefs = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false };
let main = null;

//  Whose page this is, in the title, whenever it isn't the hub's: there's no
//  address bar, and signing in asks for a password
function nameIt(win) {
    const url = win.webContents.getURL();
    const title = win.webContents.getTitle();
    win.setTitle(!url || 'about:blank' === url || isHubs(url, hub) ? title || 'Cyberclient' : `${new URL(url).host} | ${title}`);
}

//  Ultra, the first time this client opens a hub; what's chosen after stays
async function startAtUltra(win) {
    if ((settings.met || []).includes(hub) || !isHubs(win.webContents.getURL(), hub)) {
        return;
    }
    keep({ met: [...(settings.met || []), hub] });
    const set = await win.webContents.executeJavaScript(
        `(() => { try { if (localStorage.getItem('hub-detail-3d')) { return false; } localStorage.setItem('hub-detail-3d', 'ultra'); return true; } catch { return false; } })()`
    );
    if (set) {
        win.webContents.reload();
    }
}

function open() {
    main = new BrowserWindow({ width: 1600, height: 1000, show: false, backgroundColor: '#000000', title: 'Cyberclient', autoHideMenuBar: true, webPreferences: pagePrefs });
    main.once('ready-to-show', () => {
        if (!windowed) {
            main.maximize();
        }
        main.show();
    });
    main.on('closed', () => {
        main = null;
    });
    main.webContents.on('did-finish-load', () => startAtUltra(main).catch(e => console.error(`Ultra couldn't be set: ${e.message}`)));
    main.webContents.on('did-fail-load', async (_e, code, why, url, isMain) => {
        //  (-3: left for another page)
        if (!isMain || -3 === code || !main) {
            return;
        }
        main.show();
        const { response } = await dialog.showMessageBox(main, { type: 'warning', title: 'Cyberclient', message: `${forBrowser(url) ? new URL(url).host : 'The page'} couldn't be reached.`, detail: why, buttons: ['Try again', 'Close'], defaultId: 0, cancelId: 1 });
        if (0 === response) {
            main?.loadURL(`${hub}/space`).catch(() => {});
        } else {
            app.quit();
        }
    });
    main.loadURL(`${hub}/space`).catch(() => {});
}

//  Every window's pages, however it was opened
app.on('web-contents-created', (_e, page) => {
    const elsewhere = url => {
        if (forBrowser(url)) {
            shell.openExternal(url);
        }
    };
    page.on('will-attach-webview', e => e.preventDefault());
    page.on('will-navigate', e => {
        //  (a frame inside a page, such as a game's, has the hub's own rules)
        const to = follow(page.getURL(), e.url, hub);
        if ('stay' !== to) {
            e.preventDefault();
        }
        if ('browser' === to) {
            elsewhere(e.url);
        }
    });
    page.on('will-redirect', e => {
        if (e.isMainFrame && !sentOn(e.url, hub)) {
            e.preventDefault();
        }
    });
    page.setWindowOpenHandler(({ url, frameName }) => {
        const to = newWindow(page.getURL(), url, frameName, hub);
        if ('browser' === to) {
            elsewhere(url);
        }
        return 'window' === to ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#000000', webPreferences: pagePrefs } } : { action: 'deny' };
    });
    const win = () => BrowserWindow.fromWebContents(page);
    page.on('page-title-updated', e => {
        e.preventDefault();
        if (win()) {
            nameIt(win());
        }
    });
    page.on('did-navigate', () => win() && nameIt(win()));
});

//  What draws it: the card, and whether it's really the card
async function graphics() {
    const info = await app.getGPUInfo('complete');
    const at = app.getGPUFeatureStatus();
    const on = (info.gpuDevice || []).find(g => g.active) || {};
    const lines = [
        info.auxAttributes?.glRenderer || on.deviceString || 'unknown',
        `3D: ${at.webgl2 ?? at.webgl ?? 'unknown'}`,
        `WebGPU: ${at.webgpu ?? 'unknown'}`,
        `Chrome ${process.versions.chrome}, Electron ${process.versions.electron}`,
    ];
    return lines.join('\n');
}

//  Full screen: the world's own where it's drawn (its V key), else the window
async function full(win) {
    const page = win.webContents;
    const did = isHubs(page.getURL(), hub) && (await page.executeJavaScript(`(() => { const b = document.getElementById('world-full'); b?.click(); return !!b; })()`, true).catch(() => false));
    if (!did) {
        win.setFullScreen(!win.isFullScreen());
    }
}

//  A picture of what a window shows, kept in the user's Pictures
const pictures = () => join(app.getPath('pictures'), 'Cyberclient');
async function snap(win) {
    const page = win.webContents;
    const say = script => (isHubs(page.getURL(), hub) ? page.executeJavaScript(script).catch(() => {}) : null);
    await say(Hush);
    try {
        const shown = await page.capturePage();
        if (shown.isEmpty()) {
            throw new Error('nothing was drawn');
        }
        await say(saying(`Picture kept: ${keepPicture(pictures(), shown.toPNG())}`));
    } catch (e) {
        dialog.showMessageBox(win, { type: 'warning', title: 'Cyberclient', message: "The picture couldn't be kept.", detail: e.message });
    }
}

const focused = fn => () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) {
        fn(win);
    }
};

//  Alt shows it. No keys but the F row's: the others are the world's (Ctrl
//  is held to go down, and W walks: no Ctrl+W here)
function menu() {
    Menu.setApplicationMenu(
        Menu.buildFromTemplate([
            {
                label: '&World',
                submenu: [
                    { label: 'Back to the world', click: () => main?.loadURL(`${hub}/space`).catch(() => {}) },
                    { label: 'Read the page again', accelerator: 'F5', click: focused(w => w.webContents.reload()) },
                    { type: 'separator' },
                    { label: 'Quit', click: () => app.quit() },
                ],
            },
            {
                label: '&View',
                submenu: [
                    { label: 'Full screen', accelerator: 'F11', click: focused(full) },
                    { label: 'Take a picture', accelerator: 'F12', click: focused(snap) },
                    {
                        label: 'Pictures taken…',
                        click: () => {
                            mkdirSync(pictures(), { recursive: true });
                            shell.openPath(pictures());
                        },
                    },
                    { label: 'Developer tools', accelerator: 'Shift+F12', click: focused(w => w.webContents.toggleDevTools()) },
                    {
                        label: 'What draws it…',
                        click: async () => {
                            const detail = await graphics().catch(e => e.message);
                            dialog.showMessageBox({ type: 'info', title: 'Cyberclient', message: 'What draws the world here', detail });
                        },
                    },
                ],
            },
        ])
    );
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (main?.isMinimized()) {
            main.restore();
        }
        main?.focus();
    });
    app.on('window-all-closed', () => app.quit());
    app.whenReady().then(() => {
        const s = session.defaultSession;
        s.setPermissionRequestHandler((_page, permission, answer, details) => answer(mayUse(permission, details.requestingUrl, hub)));
        s.setPermissionCheckHandler((_page, permission, origin) => mayUse(permission, origin, hub));
        menu();
        open();
    });
}
