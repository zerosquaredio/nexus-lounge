//  Where the client's windows may go (src/rules.js)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { follow, forBrowser, hubOrigin, mayUse, newWindow, plainAgent, sentOn } from '../src/rules.js';

const hub = 'https://hub.example';

test("a hub's address: https, or this computer's own", () => {
    assert.equal(hubOrigin('hub.example'), hub);
    assert.equal(hubOrigin(' https://hub.example/space?x=1 '), hub);
    assert.equal(hubOrigin('http://127.0.0.1:7777'), 'http://127.0.0.1:7777');
    for (const bad of ['', null, 'http://hub.example', 'file:///c:/x', 'javascript:alert(1)', 'https://me:pw@hub.example', 'http://127.0.0.1.evil.example']) {
        assert.equal(hubOrigin(bad), null, String(bad));
    }
});

test('links: the hub stays, others go to the browser, and signing in goes on over https', () => {
    assert.equal(follow(`${hub}/space`, `${hub}/art`, hub), 'stay');
    assert.equal(follow(`${hub}/space`, 'https://elsewhere.example/', hub), 'browser');
    assert.equal(follow(`${hub}/space`, 'http://127.0.0.1:8830/', hub), 'browser', "one's own node's page");
    assert.equal(follow(`${hub}/space`, 'https://hub.example.evil.example/', hub), 'browser');
    assert.equal(follow('https://signin.example/a', 'https://signin.example/b', hub), 'stay');
    assert.equal(follow('https://signin.example/a', 'http://signin.example/b', hub), 'no');
    for (const bad of ['file:///c:/windows/x.exe', 'ms-settings:display', 'javascript:1', 'nonsense']) {
        assert.equal(follow(`${hub}/`, bad, hub), 'no', bad);
        assert.equal(follow('https://signin.example/', bad, hub), 'no', bad);
        assert.equal(forBrowser(bad), false, bad);
        assert.equal(sentOn(bad, hub), false, bad);
    }
    assert.equal(sentOn('https://signin.example/oauth', hub), true);
    assert.equal(sentOn('http://signin.example/oauth', hub), false);
});

test("new windows: the hub's own and boards' terminals; the rest in the browser", () => {
    const from = `${hub}/space`;
    assert.equal(newWindow(from, `${hub}/listen`, '_blank', hub), 'window');
    assert.equal(newWindow(from, 'about:blank', 'bbs-one', hub), 'window');
    assert.equal(newWindow(from, 'https://board.example/', 'bbs-one', hub), 'window');
    assert.equal(newWindow(from, 'http://board.example/', 'bbs-one', hub), 'no');
    assert.equal(newWindow(from, 'about:blank', '', hub), 'no');
    assert.equal(newWindow(from, 'https://sketchfab.example/', '', hub), 'browser');
    assert.equal(newWindow('https://signin.example/', 'https://signin.example/terms', 'bbs-one', hub), 'browser');
});

test("what pages may use: the hub's, and only what the world does", () => {
    assert.equal(mayUse('media', `${hub}/`, hub), true);
    assert.equal(mayUse('media', 'https://signin.example/', hub), false);
    for (const p of ['geolocation', 'display-capture', 'usb', 'openExternal', 'notifications']) {
        assert.equal(mayUse(p, `${hub}/`, hub), false, p);
    }
});

test("the program isn't named to servers", () => {
    assert.equal(plainAgent('Mozilla/5.0 (X) AppleWebKit/537.36 (KHTML, like Gecko) cyberclient/0.1.0 Chrome/150.0.0.0 Electron/45.8.2 Safari/537.36'), 'Mozilla/5.0 (X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');
});
