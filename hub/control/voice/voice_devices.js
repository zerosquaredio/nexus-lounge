//  Which mic and which speakers voice uses (build_voice.md §2d), chosen on
//  /me and kept in this browser alone: a device's id means nothing in
//  another browser, so it isn't kept with the account. Two values, under
//  two keys, nothing else; an empty or missing one is the system's own
//  choice. Every page with voice reads them (the map's, the listening
//  page), and follows a change made in another tab.
//
//  Speakers can be chosen only where the browser lets a page send its
//  sound to one (AudioContext.setSinkId: Chrome and Edge); elsewhere the
//  system's own setting decides.

const MicKey = 'hub-voice-mic';
const SpeakersKey = 'hub-voice-speakers';

function read(key) {
    try {
        return localStorage.getItem(key) || '';
    } catch (e) {
        return '';
    }
}

function write(key, id) {
    try {
        if (id) {
            localStorage.setItem(key, id);
        } else {
            localStorage.removeItem(key);
        }
    } catch (e) {
        //  kept for this page only
    }
}

export const VoiceDevices = {
    //  the chosen mic's id, '' for the system's
    mic() {
        return read(MicKey);
    },
    speakers() {
        return read(SpeakersKey);
    },
    setMic(id) {
        write(MicKey, String(id || ''));
    },
    setSpeakers(id) {
        write(SpeakersKey, String(id || ''));
    },

    //  Whether this browser lets a page choose where its sound goes
    canChooseSpeakers() {
        return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
    },

    //  What the mic is opened with: the chosen one if it's still there,
    //  else the system's, and the same clean-up voice uses
    micConstraints() {
        const id = read(MicKey);
        return { deviceId: { ideal: id || 'default' }, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    },

    //  The chosen speakers for this page's sound, where the browser can;
    //  a device that's gone leaves the system's
    async useSpeakers(context) {
        if (!context || !this.canChooseSpeakers()) {
            return;
        }
        try {
            await context.setSinkId(read(SpeakersKey));
        } catch (e) {
            await context.setSinkId('').catch(() => {});
        }
    },

    //  The mics and speakers there are: { mics: [{ id, label }], speakers }.
    //  Their names only once the person has let a page here use the mic
    async list() {
        const all = navigator.mediaDevices ? await navigator.mediaDevices.enumerateDevices() : [];
        const of = kind =>
            all
                .filter(d => d.kind === kind && d.deviceId && 'default' !== d.deviceId && 'communications' !== d.deviceId)
                .map((d, i) => ({ id: d.deviceId, label: d.label || `${'audioinput' === kind ? 'Mic' : 'Speakers'} ${i + 1}` }));
        return { mics: of('audioinput'), speakers: of('audiooutput'), named: all.some(d => d.label) };
    },

    //  told when the choice changes in another tab of this browser
    watch(changed) {
        const on = e => {
            if (e.key === MicKey || e.key === SpeakersKey || null === e.key) {
                changed();
            }
        };
        window.addEventListener('storage', on);
        return () => window.removeEventListener('storage', on);
    },
};
