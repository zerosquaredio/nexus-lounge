//  What one says while one's mic is on, written down (build_voice.md §2b),
//  for any page with voice: the map's and the listening page. SpaceVoice
//  hands it the mic's track (its page's mic(track, context, words)); this
//  starts SpaceWords on it the first time, tells the person once what
//  happens to their words, and lets it rest while the mic is off.
//
//  The page gives it:
//
//      new MicWords({
//          said: text => Promise,  a line, to the hub as one's own
//          unwritten: () => Promise,  "speaking, not written down", to the hub
//          say: text => void,  what to tell the person
//      })
//
//  mic(track, context, words) as SpaceVoice calls it; stop() when voice
//  is turned off.

import { SpaceWords } from './space_words.js';

export class MicWords {
    constructor(page) {
        this.page = page;
        this.words = null;
        this.told = false;
    }

    mic(track, context, w) {
        if (!track || !w) {
            if (this.words) {
                this.words.quiet();
            }
            return;
        }
        if (!this.told) {
            this.told = true;
            this.page.say(
                w.model
                    ? "While your mic is on, what you say is also written in this place's chat, for those reading it, and kept as chat is. You can turn that off on your profile."
                    : w.write
                      ? "Your words can't be written down on this hub; those reading are told you're speaking."
                      : "Your words aren't written down (your choice); those reading are told you're speaking."
            );
        }
        if (!this.words) {
            this.words = new SpaceWords({
                model: w.model,
                said: text => this.page.said(text),
                unwritten: () => this.page.unwritten(),
                say: text => this.page.say(text),
            });
        }
        this.words.listen(track, context).catch(() => this.page.say("Your words can't be written down here."));
    }

    stop() {
        if (this.words) {
            this.words.stop();
        }
        this.words = null;
    }
}
