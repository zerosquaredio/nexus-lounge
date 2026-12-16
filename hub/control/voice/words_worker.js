//  Spoken lines (build_voice.md §2b): Whisper, in a worker of its own so
//  the page never waits on it. transformers.js runs it on the graphics card
//  (WebGPU) where the browser has one, else on WebAssembly. Every file
//  comes from the hub's own address: the engine and the model as the
//  admin installed them (voice_words.ts); transformers.js may fetch nothing
//  else, and the hub serves this worker with a policy that lets it reach
//  nothing else. Kept nowhere but the browser's own cache.
//
//  Asked:  { type: 'load', model: 'tiny' | 'base' }
//          { type: 'words', id, audio: Float32Array at 16 kHz }
//  Says:   { type: 'ready', gpu }  { type: 'failed', why }
//          { type: 'words', id, text, ms }

import { env, pipeline } from './engine/transformers.min.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/voice/models/';
//  the loader and the WebAssembly fetched as they are, not made into blob:
//  scripts, which this worker's policy wouldn't run
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
    mjs: '/voice/engine/ort-wasm-simd-threaded.asyncify.mjs',
    wasm: '/voice/engine/ort-wasm-simd-threaded.asyncify.wasm',
};
//  one thread: more needs the page isolated from other sites, which
//  would change every page's headers
env.backends.onnx.wasm.numThreads = 1;

let hear = null;

async function load(model) {
    let gpu = false;
    try {
        gpu = !!(self.navigator.gpu && (await self.navigator.gpu.requestAdapter()));
    } catch (e) {
        gpu = false;
    }
    const open = device => pipeline('automatic-speech-recognition', `whisper-${model}`, { device, dtype: 'q8' });
    try {
        hear = await open(gpu ? 'webgpu' : 'wasm');
    } catch (e) {
        if (!gpu) {
            throw e;
        }
        //  a graphics card that won't run it: WebAssembly instead
        gpu = false;
        hear = await open('wasm');
    }
    return gpu;
}

self.onmessage = async e => {
    const m = e.data;
    if ('load' === m.type) {
        try {
            const gpu = await load(/^(tiny|base)$/.test(m.model) ? m.model : 'tiny');
            self.postMessage({ type: 'ready', gpu });
        } catch (err) {
            self.postMessage({ type: 'failed', why: String((err && err.message) || err) });
        }
    } else if ('words' === m.type && hear) {
        const t0 = performance.now();
        let text = '';
        try {
            const out = await hear(m.audio, { task: 'transcribe' });
            text = String((out && out.text) || '');
        } catch (err) {
            text = '';
        }
        self.postMessage({ type: 'words', id: m.id, text, ms: performance.now() - t0 });
    }
};
