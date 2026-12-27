//  A story file's machine: Infocom's Z-machine, version 3, as The Z-Machine
//  Standards Document 1.1 has it (Zork I, II and III are such files). Ours,
//  as a game's frame may not build code as it runs, which quicker ones do.
//  No page in it: run() goes on till the story wants a line typed, and what
//  it said since is in |said|; so it's tested by itself.

const Letters = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ' \n0123456789.,!?_#\'"/\\-:()'];
const signed = n => (n << 16) >> 16;

//  A state's bytes as text: those that differ from the story's own, runs of
//  the same left short
function packed(now, first) {
    let out = '';
    let same = 0;
    for (let i = 0; i <= now.length; i++) {
        const d = i < now.length ? now[i] ^ first[i] : 1;
        if (0 === d) {
            same++;
            continue;
        }
        while (same > 0) {
            const n = Math.min(256, same);
            out += String.fromCharCode(0, n - 1);
            same -= n;
        }
        if (i < now.length) {
            out += String.fromCharCode(d);
        }
    }
    return btoa(out);
}

function unpacked(text, first) {
    const from = atob(text);
    const now = first.slice();
    let at = 0;
    for (let i = 0; i < from.length; i++) {
        const c = from.charCodeAt(i);
        if (0 === c) {
            at += from.charCodeAt(++i) + 1;
        } else {
            now[at++] ^= c;
        }
    }
    if (at !== now.length) {
        throw new Error('Not a state of this story.');
    }
    return now;
}

export class Machine {
    //  |story|: the file's bytes. |keep|: { save(state) → kept or not,
    //  restore() → a state or null }; |random|() from 0 up to 1
    constructor(story, { keep = null, random = Math.random } = {}) {
        if (3 !== story[0]) {
            throw new Error('Not a story file of version 3.');
        }
        //  (a copy: Node's Buffer hands out the same memory again)
        this.story = Uint8Array.from(story);
        this.keep = keep;
        this.random = random;
        this.said = '';
        this.start();
    }

    start() {
        this.m = this.story.slice();
        this.fixed = this.word(0x0e);
        this.first = this.story.slice(0, this.fixed);
        this.globals = this.word(0x0c);
        this.objects = this.word(0x0a);
        this.brief = this.word(0x18);
        this.words = this.word(0x08);
        //  what this one can do: a status line, no upper window
        this.m[1] &= ~0x70;
        this.m[0x32] = 1;
        this.m[0x33] = 1;
        this.stack = [];
        this.frames = [{ locals: [], base: 0, back: 0, store: null }];
        this.pc = this.word(0x06);
        this.over = false;
        this.reading = null;
        this.rolls = null;
        this.tables = [];
    }

    //  ── Its memory ────────────────────────────────────────────────────
    byte(a) {
        return this.m[a] ?? 0;
    }
    word(a) {
        return (this.byte(a) << 8) | this.byte(a + 1);
    }
    setByte(a, v) {
        if (a >= this.fixed) {
            throw new Error('The story wrote where it may not.');
        }
        this.m[a] = v;
    }
    setWord(a, v) {
        this.setByte(a, (v >> 8) & 255);
        this.setByte(a + 1, v & 255);
    }

    get frame() {
        return this.frames[this.frames.length - 1];
    }
    push(v) {
        this.stack.push(v & 0xffff);
    }
    pop() {
        if (this.stack.length <= this.frame.base) {
            throw new Error('The story took what was not there.');
        }
        return this.stack.pop();
    }
    get(n) {
        return 0 === n ? this.pop() : n < 16 ? this.frame.locals[n - 1] ?? 0 : this.word(this.globals + (n - 16) * 2);
    }
    set(n, v) {
        v &= 0xffff;
        if (0 === n) {
            this.push(v);
        } else if (n < 16) {
            this.frame.locals[n - 1] = v;
        } else {
            this.setWord(this.globals + (n - 16) * 2, v);
        }
    }
    //  a variable named by an operand: the top of the stack is changed
    //  where it is
    peek(n) {
        const v = this.get(n);
        if (0 === n) {
            this.push(v);
        }
        return v;
    }
    poke(n, v) {
        if (0 === n) {
            this.pop();
        }
        this.set(n, v);
    }

    //  ── Its words ─────────────────────────────────────────────────────
    say(text) {
        const table = this.tables[this.tables.length - 1];
        if (undefined === table) {
            this.said += text;
            return;
        }
        for (const c of text) {
            const n = this.word(table);
            this.setByte(table + 2 + n, '\n' === c ? 13 : c.charCodeAt(0) & 255);
            this.setWord(table, n + 1);
        }
    }

    //  the text at |a|: { text, end }
    text(a, short = false) {
        const z = [];
        for (;;) {
            const w = this.word(a);
            a += 2;
            z.push((w >> 10) & 31, (w >> 5) & 31, w & 31);
            if (w & 0x8000 || a >= this.m.length) {
                break;
            }
        }
        let out = '';
        let set = 0;
        for (let i = 0; i < z.length; i++) {
            const c = z[i];
            const from = set;
            set = 0;
            if (0 === c) {
                out += ' ';
            } else if (c < 4) {
                if (i + 1 < z.length && !short) {
                    out += this.text(this.word(this.brief + 2 * (32 * (c - 1) + z[i + 1])) * 2, true).text;
                }
                i++;
            } else if (c < 6) {
                set = c - 3;
            } else if (2 === from && 6 === c) {
                if (i + 2 < z.length) {
                    out += this.letter((z[i + 1] << 5) | z[i + 2]);
                }
                i += 2;
            } else {
                out += Letters[from][c - 6];
            }
        }
        return { text: out, end: a };
    }
    letter(n) {
        return 13 === n ? '\n' : n >= 32 && n < 127 ? String.fromCharCode(n) : 0 === n ? '' : '?';
    }

    //  |word| as the dictionary has it: six of its letters, in four bytes
    coded(word) {
        const z = [];
        for (const c of word) {
            const a = Letters[0].indexOf(c);
            const p = Letters[2].indexOf(c, 2);
            if (a >= 0) {
                z.push(a + 6);
            } else if (p >= 0) {
                z.push(5, p + 6);
            } else {
                z.push(5, 6, c.charCodeAt(0) >> 5, c.charCodeAt(0) & 31);
            }
        }
        while (z.length < 6) {
            z.push(5);
        }
        return [(z[0] << 10) | (z[1] << 5) | z[2], 0x8000 | (z[3] << 10) | (z[4] << 5) | z[5]];
    }
    look(word) {
        const [a, b] = this.coded(word);
        const skip = this.byte(this.words) + 1;
        const size = this.byte(this.words + skip);
        const count = this.word(this.words + skip + 1);
        let lo = 0;
        let hi = count - 1;
        const at = this.words + skip + 3;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const e = at + mid * size;
            const d = this.word(e) - a || this.word(e + 2) - b;
            if (0 === d) {
                return e;
            }
            if (d < 0) {
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return 0;
    }

    //  ── Its things ────────────────────────────────────────────────────
    thing(n) {
        return this.objects + 62 + (n - 1) * 9;
    }
    kin(n, which) {
        return n ? this.byte(this.thing(n) + which) : 0;
    }
    remove(n) {
        const parent = this.kin(n, 4);
        if (!n || !parent) {
            return;
        }
        const next = this.kin(n, 5);
        let c = this.kin(parent, 6);
        if (c === n) {
            this.setByte(this.thing(parent) + 6, next);
        } else {
            while (c && this.kin(c, 5) !== n) {
                c = this.kin(c, 5);
            }
            if (c) {
                this.setByte(this.thing(c) + 5, next);
            }
        }
        this.setByte(this.thing(n) + 4, 0);
        this.setByte(this.thing(n) + 5, 0);
    }
    name(n) {
        return n ? this.text(this.word(this.thing(n) + 7) + 1).text : '';
    }
    //  its properties, each { n, size, at }: from the highest number down
    *props(n) {
        let a = this.word(this.thing(n) + 7);
        a += 1 + this.byte(a) * 2;
        for (let b = this.byte(a); b; b = this.byte(a)) {
            const size = (b >> 5) + 1;
            yield { n: b & 31, size, at: a + 1 };
            a += 1 + size;
        }
    }
    prop(n, p) {
        for (const x of n ? this.props(n) : []) {
            if (x.n === p) {
                return x;
            }
        }
        return null;
    }

    //  ── Its run ───────────────────────────────────────────────────────
    next() {
        return this.byte(this.pc++);
    }
    next2() {
        this.pc += 2;
        return this.word(this.pc - 2);
    }
    store(v) {
        this.set(this.next(), v);
    }
    branch(on) {
        const b = this.next();
        let to = b & 63;
        if (!(b & 64)) {
            to = (((b & 63) << 8) | this.next()) << 18 >> 18;
        }
        if (!!on !== !!(b & 128)) {
            return;
        }
        if (0 === to || 1 === to) {
            this.back(to);
        } else {
            this.pc += to - 2;
        }
    }
    back(v) {
        const f = this.frames.pop();
        if (!this.frames.length) {
            throw new Error('The story came back from nowhere.');
        }
        this.stack.length = f.base;
        this.pc = f.back;
        this.set(f.store, v);
    }
    call(to, args) {
        const store = this.next();
        if (!to) {
            this.set(store, 0);
            return;
        }
        let a = to * 2;
        const n = this.byte(a++);
        const locals = [];
        for (let i = 0; i < n; i++, a += 2) {
            locals.push(args[i] ?? this.word(a));
        }
        this.frames.push({ locals, base: this.stack.length, back: this.pc, store });
        this.pc = a;
    }

    //  On till a line is wanted ('read') or the story is over ('over')
    run() {
        for (let steps = 0; !this.over && !this.reading; steps++) {
            if (steps > 50_000_000) {
                throw new Error('The story went round and round.');
            }
            this.step();
        }
        return this.over ? 'over' : 'read';
    }

    operand(kind) {
        return 0 === kind ? this.next2() : 1 === kind ? this.next() : this.get(this.next());
    }

    step() {
        const at = this.pc;
        const op = this.next();
        if (op < 0x80) {
            const a = this.operand(op & 64 ? 2 : 1);
            const b = this.operand(op & 32 ? 2 : 1);
            this.two(op & 31, [a, b]);
        } else if (op < 0xb0) {
            this.one((op & 15), this.operand((op >> 4) & 3));
        } else if (op < 0xc0) {
            this.none(op & 15, at);
        } else {
            const kinds = this.next();
            const args = [];
            for (let s = 6; s >= 0; s -= 2) {
                const k = (kinds >> s) & 3;
                if (3 === k) {
                    break;
                }
                args.push(this.operand(k));
            }
            if (op < 0xe0) {
                this.two(op & 31, args);
            } else {
                this.many(op & 31, args, at);
            }
        }
    }

    two(op, args) {
        const [a, b] = args;
        const x = signed(a);
        const y = signed(b);
        switch (op) {
            case 1: return this.branch(args.slice(1).includes(a));
            case 2: return this.branch(x < y);
            case 3: return this.branch(x > y);
            case 4:
            case 5: {
                const v = signed(this.peek(a) + (4 === op ? -1 : 1));
                this.poke(a, v);
                return this.branch(4 === op ? v < y : v > y);
            }
            case 6: return this.branch(this.kin(a, 4) === b);
            case 7: return this.branch((a & b) === b);
            case 8: return this.store(a | b);
            case 9: return this.store(a & b);
            case 10: return this.branch(a && this.byte(this.thing(a) + (b >> 3)) & (128 >> (b & 7)));
            case 11:
            case 12: {
                if (a) {
                    const at = this.thing(a) + (b >> 3);
                    const bit = 128 >> (b & 7);
                    this.setByte(at, 11 === op ? this.byte(at) | bit : this.byte(at) & ~bit);
                }
                return;
            }
            case 13: return this.poke(a, b);
            case 14:
                if (a && b) {
                    this.remove(a);
                    this.setByte(this.thing(a) + 4, b);
                    this.setByte(this.thing(a) + 5, this.kin(b, 6));
                    this.setByte(this.thing(b) + 6, a);
                }
                return;
            case 15: return this.store(this.word((a + 2 * b) & 0xffff));
            case 16: return this.store(this.byte((a + b) & 0xffff));
            case 17: {
                const p = this.prop(a, b);
                return this.store(!p ? this.word(this.objects + (b - 1) * 2) : 1 === p.size ? this.byte(p.at) : this.word(p.at));
            }
            case 18: return this.store(this.prop(a, b)?.at ?? 0);
            case 19: {
                if (!a) {
                    return this.store(0);
                }
                const all = [...this.props(a)].map(p => p.n);
                return this.store((0 === b ? all[0] : all[all.indexOf(b) + 1]) ?? 0);
            }
            case 20: return this.store(x + y);
            case 21: return this.store(x - y);
            case 22: return this.store(Math.imul(x, y));
            case 23:
            case 24:
                if (!y) {
                    throw new Error('The story divided by nothing.');
                }
                return this.store(23 === op ? Math.trunc(x / y) : x % y);
        }
        throw new Error(`The story asked for what isn't there (2:${op}).`);
    }

    one(op, a) {
        switch (op) {
            case 0: return this.branch(0 === a);
            case 1:
            case 2: {
                const n = this.kin(a, 1 === op ? 5 : 6);
                this.store(n);
                return this.branch(n);
            }
            case 3: return this.store(this.kin(a, 4));
            case 4: return this.store(a ? (this.byte(a - 1) >> 5) + 1 : 0);
            case 5: return this.poke(a, this.peek(a) + 1);
            case 6: return this.poke(a, this.peek(a) - 1);
            case 7: return this.say(this.text(a).text);
            case 9: return this.remove(a);
            case 10: return this.say(this.name(a));
            case 11: return this.back(a);
            case 12: this.pc += signed(a) - 2; return;
            case 13: return this.say(this.text(a * 2).text);
            case 14: return this.store(this.peek(a));
            case 15: return this.store(~a);
        }
        throw new Error(`The story asked for what isn't there (1:${op}).`);
    }

    none(op) {
        switch (op) {
            case 0:
            case 1: return this.back(1 - op);
            case 2:
            case 3: {
                const t = this.text(this.pc);
                this.pc = t.end;
                this.say(t.text);
                if (3 === op) {
                    this.say('\n');
                    this.back(1);
                }
                return;
            }
            case 4: return;
            //  kept with the place its answer goes: on being taken up
            //  again, the story hears that it was saved
            case 5: return this.branch(!!this.keep?.save(this.state()));
            case 6: {
                const s = this.keep?.restore();
                return this.branch(!!s && this.take(s));
            }
            case 7: {
                const { said } = this;
                this.start();
                this.said = said;
                return;
            }
            case 8: return this.back(this.pop());
            case 9: this.pop(); return;
            case 10: this.over = true; return;
            case 11: return this.say('\n');
            case 12: return;
            case 13: return this.branch(true);
        }
        throw new Error(`The story asked for what isn't there (0:${op}).`);
    }

    many(op, args, at) {
        const [a, b, c] = args;
        switch (op) {
            case 0: return this.call(a, args.slice(1));
            case 1: return this.setWord((a + 2 * b) & 0xffff, c);
            case 2: return this.setByte((a + b) & 0xffff, c & 255);
            case 3: {
                const p = this.prop(a, b);
                if (!p) {
                    throw new Error('The story set what is not there.');
                }
                return 1 === p.size ? this.setByte(p.at, c & 255) : this.setWord(p.at, c);
            }
            case 4: this.reading = { text: a, words: b, at }; return;
            case 5: return this.say(this.letter(a));
            case 6: return this.say(String(signed(a)));
            case 7: return this.store(this.roll(signed(a)));
            case 8: return this.push(a);
            case 9: {
                const v = this.pop();
                return this.poke(a, v);
            }
            case 10:
            case 11:
            case 20:
            case 21: return;
            case 19:
                if (3 === signed(a)) {
                    this.setWord(b, 0);
                    this.tables.push(b);
                } else if (-3 === signed(a)) {
                    this.tables.pop();
                }
                return;
        }
        throw new Error(`The story asked for what isn't there (v:${op}).`);
    }

    //  1 to |n|; asked for 0 or less, the same rolls each time from here on
    //  (0: by chance again)
    roll(n) {
        if (n <= 0) {
            let seed = -n;
            this.rolls = n ? () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000 : null;
            return 0;
        }
        return 1 + Math.floor((this.rolls ?? this.random)() * n);
    }

    //  ── A line typed ──────────────────────────────────────────────────
    type(line) {
        const { text, words } = this.reading;
        this.reading = null;
        const most = this.byte(text) - 1;
        const typed = [...line.toLowerCase()].map(c => (c >= ' ' && c <= '~' ? c : ' ')).join('').slice(0, most);
        for (let i = 0; i < typed.length; i++) {
            this.setByte(text + 1 + i, typed.charCodeAt(i));
        }
        this.setByte(text + 1 + typed.length, 0);
        const marks = String.fromCharCode(...this.m.slice(this.words + 1, this.words + 1 + this.byte(this.words)));
        const found = [];
        let from = -1;
        const end = i => {
            if (from >= 0) {
                found.push([typed.slice(from, i), from]);
                from = -1;
            }
        };
        for (let i = 0; i < typed.length; i++) {
            if (' ' === typed[i]) {
                end(i);
            } else if (marks.includes(typed[i])) {
                end(i);
                found.push([typed[i], i]);
            } else if (from < 0) {
                from = i;
            }
        }
        end(typed.length);
        const all = found.slice(0, this.byte(words));
        this.setByte(words + 1, all.length);
        all.forEach(([w, i], n) => {
            this.setWord(words + 2 + n * 4, this.look(w));
            this.setByte(words + 4 + n * 4, w.length);
            this.setByte(words + 5 + n * 4, i + 1);
        });
    }

    //  The line at the top: where one is, and the score and turns, or the time
    status() {
        const [a, b] = [this.word(this.globals + 2), this.word(this.globals + 4)];
        return { place: this.name(this.word(this.globals)), ...(this.m[1] & 2 ? { time: `${a}:${String(b).padStart(2, '0')}` } : { score: signed(a), turns: b }) };
    }

    //  ── All of it, to take up again later ─────────────────────────────
    //  (waiting for a line: from where it asks)
    state() {
        return {
            release: this.story.slice(0x12, 0x18).join() + this.story.slice(2, 4).join(),
            pc: this.reading ? this.reading.at : this.pc,
            stack: [...this.stack],
            frames: this.frames.map(f => [f.back, f.base, f.store, ...f.locals]),
            memory: packed(this.m.subarray(0, this.fixed), this.first),
        };
    }
    take(s) {
        if (!s || s.release !== this.story.slice(0x12, 0x18).join() + this.story.slice(2, 4).join()) {
            return false;
        }
        const memory = unpacked(s.memory, this.first);
        this.m.set(memory);
        this.stack = [...s.stack];
        this.frames = s.frames.map(([back, base, store, ...locals]) => ({ back, base, store, locals }));
        this.pc = s.pc;
        this.reading = null;
        this.over = false;
        this.tables = [];
        return true;
    }
}
