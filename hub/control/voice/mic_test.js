//  /me's mic and speakers (build_voice.md §2d): choosing them, and a test.
//  The test listens for a few seconds, showing how loud the mic hears one,
//  then plays it back through the speakers chosen, so one hears oneself
//  much as others will and knows both work. Asked, it writes the recording
//  down with the hub's model (words_worker.js), as it would be for those
//  reading. All of it in this browser: the recording goes nowhere but the
//  worker, and is gone when the page is.
//
//  The page has, in #voice-devices (data-model: the model to write with,
//  if the hub has one): #voice-mic and #voice-speakers (selects),
//  #voice-speakers-row and #voice-speakers-note, #voice-names-note,
//  #voice-test, #voice-level (a meter), #voice-again, #voice-write and
//  #voice-test-said.

import { VoiceDevices } from './voice_devices.js';

//  how long the test listens (s)
const Seconds = 5;
//  Whisper's rate
const Rate = 16000;
//  quieter than this all through, and nothing was heard
const Silent = 0.01;
const Sizes = { tiny: 'about 40 MB', base: 'about 80 MB' };

const byId = id => document.getElementById(id);
const root = byId('voice-devices');

let context = null;
let recording = null;
let worker = null;
let loaded = null;
let busy = false;

function say(text) {
    byId('voice-test-said').textContent = text;
}

//  The selects filled from the devices there are, the choice shown
async function fill() {
    let found;
    try {
        found = await VoiceDevices.list();
    } catch (e) {
        return;
    }
    const put = (select, devices, chosen) => {
        select.replaceChildren(new Option("The system's own", ''), ...devices.map(d => new Option(d.label, d.id)));
        select.value = devices.some(d => d.id === chosen) ? chosen : '';
    };
    put(byId('voice-mic'), found.mics, VoiceDevices.mic());
    put(byId('voice-speakers'), found.speakers, VoiceDevices.speakers());
    byId('voice-names-note').hidden = found.named;
}

async function sound() {
    if (!context) {
        context = new AudioContext();
    }
    await VoiceDevices.useSpeakers(context);
    await context.resume();
    return context;
}

//  How loud the mic hears one, on the meter, until stopped; the loudest
//  kept
function meter(ctx, stream) {
    const analyser = new AnalyserNode(ctx, { fftSize: 1024 });
    const source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const level = byId('voice-level');
    const heard = { loudest: 0, on: true };
    const tick = () => {
        if (!heard.on) {
            level.value = 0;
            source.disconnect();
            return;
        }
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) {
            sum += v * v;
        }
        const rms = Math.sqrt(sum / samples.length);
        heard.loudest = Math.max(heard.loudest, rms);
        level.value = Math.min(1, rms * 5);
        requestAnimationFrame(tick);
    };
    tick();
    return heard;
}

function play() {
    if (!recording) {
        return Promise.resolve();
    }
    return new Promise(done => {
        const node = new AudioBufferSourceNode(context, { buffer: recording });
        node.connect(context.destination);
        node.onended = done;
        node.start();
    });
}

async function test() {
    if (busy) {
        return;
    }
    busy = true;
    byId('voice-test').disabled = true;
    byId('voice-again').hidden = true;
    byId('voice-write').hidden = true;
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: VoiceDevices.micConstraints() });
    } catch (e) {
        say('The browser did not let this page use the mic. Allow it in the address bar, then try again.');
        busy = false;
        byId('voice-test').disabled = false;
        return;
    }
    //  now allowed, the devices have their names
    fill();
    try {
        const ctx = await sound();
        const heard = meter(ctx, stream);
        const recorder = new MediaRecorder(stream);
        const parts = [];
        recorder.ondataavailable = e => parts.push(e.data);
        const stopped = new Promise(r => (recorder.onstop = r));
        recorder.start();
        for (let left = Seconds; left > 0; left--) {
            say(`Say something: listening for ${left} more second${1 === left ? '' : 's'}…`);
            await new Promise(r => setTimeout(r, 1000));
        }
        recorder.stop();
        await stopped;
        heard.on = false;
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(parts, { type: recorder.mimeType });
        recording = await ctx.decodeAudioData(await blob.arrayBuffer());
        if (heard.loudest < Silent) {
            say("Nothing was heard. Check the mic chosen above, and that it isn't muted.");
        } else {
            say('Playing it back: this is about how others hear you.');
            await play();
            say('Done. Too quiet, or noisy? Try another mic, or move closer.');
        }
        byId('voice-again').hidden = false;
        byId('voice-write').hidden = !root.dataset.model;
    } catch (e) {
        stream.getTracks().forEach(t => t.stop());
        say("This browser couldn't record and play back the test.");
    }
    busy = false;
    byId('voice-test').disabled = false;
}

//  The hub's model, in its worker, loaded once
function model() {
    if (loaded) {
        return loaded;
    }
    worker = new Worker('/voice/words_worker.js', { type: 'module' });
    loaded = new Promise((ready, failed) => {
        worker.onmessage = e => {
            if ('ready' === e.data.type) {
                ready();
            } else if ('failed' === e.data.type) {
                failed(new Error(e.data.why));
            }
        };
        worker.onerror = () => failed(new Error('the worker failed'));
    });
    worker.postMessage({ type: 'load', model: root.dataset.model });
    loaded.catch(() => {
        loaded = null;
        worker.terminate();
        worker = null;
    });
    return loaded;
}

//  The recording as Whisper takes it: one channel at 16 kHz
async function asWhisperHears(buffer) {
    const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * Rate), Rate);
    const node = new AudioBufferSourceNode(offline, { buffer });
    node.connect(offline.destination);
    node.start();
    const out = await offline.startRendering();
    return new Float32Array(out.getChannelData(0));
}

async function writeDown() {
    if (busy || !recording) {
        return;
    }
    busy = true;
    byId('voice-write').disabled = true;
    try {
        say(`Getting the model ready (the first time, your browser fetches it: ${Sizes[root.dataset.model] ?? 'a while'}; then it's kept)…`);
        await model();
        say('Writing it down…');
        const audio = await asWhisperHears(recording);
        const answer = new Promise(r => {
            worker.onmessage = e => {
                if ('words' === e.data.type) {
                    r(e.data);
                }
            };
        });
        worker.postMessage({ type: 'words', id: 1, audio }, [audio.buffer]);
        const m = await answer;
        const text = String(m.text || '').replace(/\s+/g, ' ').trim();
        const secs = (m.ms / 1000).toFixed(1);
        say(text ? `Written down as: "${text}" (in ${secs} s). Only you see this.` : 'Nothing was written down: try speaking a little closer to the mic, or louder.');
    } catch (e) {
        say("Your words can't be written down in this browser.");
    }
    busy = false;
    byId('voice-write').disabled = false;
}

if (root) {
    root.hidden = false;
    if (!VoiceDevices.canChooseSpeakers()) {
        byId('voice-speakers-row').hidden = true;
        byId('voice-speakers-note').hidden = false;
    }
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
        byId('voice-test').disabled = true;
        say("This browser can't use a mic here.");
    } else {
        fill();
        navigator.mediaDevices.addEventListener('devicechange', fill);
    }
    byId('voice-mic').addEventListener('change', e => {
        VoiceDevices.setMic(e.target.value);
        say('Chosen. Voice on in other tabs changes to it now.');
    });
    byId('voice-speakers').addEventListener('change', e => {
        VoiceDevices.setSpeakers(e.target.value);
        if (context) {
            VoiceDevices.useSpeakers(context);
        }
        say('Chosen. Voice on in other tabs changes to it now.');
    });
    byId('voice-test').addEventListener('click', test);
    byId('voice-again').addEventListener('click', () => {
        if (!busy) {
            sound().then(play);
        }
    });
    byId('voice-write').addEventListener('click', writeDown);
}
