//  Spoken lines (build_voice.md §2b): the mic's sound as Whisper hears it,
//  one channel at 16 kHz, handed to the page a tenth of a second at a time.
//  An AudioWorklet, so it runs beside the page's sound, not in its way.
//  Each sample out is the mean of the samples it stands for, which keeps
//  sounds too high for 16 kHz from folding back into speech.

const Rate = 16000;
//  a tenth of a second, out
const Chunk = 1600;

class WordsCapture extends AudioWorkletProcessor {
    constructor() {
        super();
        //  input samples to one out (3 at 48 kHz)
        this.step = sampleRate / Rate;
        this.at = 0;
        this.sum = 0;
        this.count = 0;
        this.out = new Float32Array(Chunk);
        this.n = 0;
    }

    process(inputs) {
        const input = inputs[0] && inputs[0][0];
        if (!input) {
            return true;
        }
        for (let i = 0; i < input.length; i++) {
            this.sum += input[i];
            this.count++;
            this.at += 1;
            if (this.at >= this.step) {
                this.at -= this.step;
                this.out[this.n++] = this.sum / this.count;
                this.sum = 0;
                this.count = 0;
                if (this.n === Chunk) {
                    this.port.postMessage(this.out, [this.out.buffer]);
                    this.out = new Float32Array(Chunk);
                    this.n = 0;
                }
            }
        }
        return true;
    }
}

registerProcessor('words-capture', WordsCapture);
