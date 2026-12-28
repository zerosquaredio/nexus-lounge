//  One's own page (/me): picture, look, height, deck, voice, devices, whom one has
//  muted, the groups one is in, and the page the shared world opens on.
import { readFileSync } from 'node:fs';
import { modelSize } from './model_bounds.ts';
import { chatPane } from './chat_page.ts';
import { ControlsPath } from './controls_page.ts';
import { deckChoices, DeckChooser, DeckPath, deckTitle, plugForm } from './deck_page.ts';
import { arrangeByGalleries, libraryNameOf } from './gallery_pages.ts';
import { esc, page } from './html.ts';
import { ListenPath } from './listen_page.ts';
import { lookChoices, LookChooser, type LookOffers, LookPath } from './look_page.ts';
import type { Deck, FileCredit, LookRef } from './looks.ts';
import { mapPageBody } from './map_page.ts';
import { ModelsPath } from './models_page.ts';
import { blockText } from './moderation.ts';
import { type PageTheme, pageThemePicker, ThemeChoicePath } from './page_themes.ts';
import { MaxLookHeight, MinLookHeight, type Profile } from './profiles.ts';
import type { WebSession } from './signin.ts';
import type { LivePicture } from './site.ts';
import type { FigureLook, FigureLooks } from './building_figures.ts';
import { type LookOption, readOptions, readParts } from '../web/look_options.js';
import { spacePageBody } from './space_page.ts';
import { ThemePath } from './theme_page.ts';
import { fileVoiceId, isFileVoice, shaOfVoice, type VoiceFileOffer } from './voice_files.ts';
import { speakingVoice, type VoiceSettings, voiceTitle } from './voice_words.ts';
import type { SiteContext } from './site_context.ts';

//  What the look kept at |path| has of its own: how tall it is drawn where its
//  wearer set no height (web/space_wear.js: an avatar as made, unless that's no
//  person's height; a plain figure at a figure's), its options, and its parts
//  that may be coloured, its materials by name
interface LookFacts {
    tall: number;
    options: LookOption[];
    parts: string[];
}
function lookFacts(path: string | null): LookFacts {
    const none = { options: [], parts: [] };
    if (!path) {
        return { tall: 1.35, ...none };
    }
    try {
        const glb = readFileSync(path);
        const text = glb.toString('utf8', 20, 20 + glb.readUInt32LE(12));
        const json = JSON.parse(text) as { extras?: unknown; materials?: unknown };
        const y = modelSize(glb)?.y ?? 0;
        return {
            tall: !/"(VRM|VRMC_vrm)"/.test(text) ? 1.35 : y >= 0.3 && y <= 2.5 ? y : 1.7,
            options: readOptions(json.extras),
            parts: readParts(json.materials),
        };
    } catch {
        return { tall: 1.7, ...none };
    }
}

export function makeProfilePages(site: SiteContext) {
    const {
        deps, config, registry, profiles, voiceFiles, voiceOffers, voiceUsable, presence, chat, world,
        pageThemeOf, pickable,
    } = site;

    //  Someone's picture on the map, as they chose it: a board's portrait
    //  (while they still confirm that board, and it still offers one), or
    //  their Bluesky picture, or none
    function pictureOf(did: string): LivePicture {
        const profile = profiles?.get(did);
        if (!profile) {
            return null;
        }
        if (profile.portraitFrom) {
            const bbs = registry.get(profile.portraitFrom);
            if (!bbs || !presence || 'confirmed' !== presence.answerOf(did, bbs.name)) {
                return null;
            }
            const member = `did:${did}`;
            return deps.memberAssets?.portrait(bbs.name, member, presence.isOn(bbs, member)) ?? null;
        }
        return deps.pictures && profile.picture ? deps.pictures.pictureOf(did) : null;
    }

    //  The look someone wears in 3D, as they chose it (looks.ts)
    function lookOf(did: string): LookRef | null {
        const looks = deps.worldLooks;
        if (!looks) {
            return null;
        }
        const profile = profiles?.get(did);
        const look = looks.person(profile?.lookFrom ?? null, presence?.confirmedBoards(did) ?? []);
        //  drawn as tall as they set it, where they did, with what they
        //  chose of its options and its parts' colours
        return look && profile
            ? {
                  ...look,
                  ...(profile.lookHeight ? { heightCm: profile.lookHeight } : {}),
                  ...(profile.lookOptions ? { options: profile.lookOptions } : {}),
                  ...(profile.lookColours ? { colours: profile.lookColours } : {}),
              }
            : look;
    }

    //  The look |from| as |did| may have it now, and what it has, for
    //  their avatar standing as a thing; null where it's gone, or they are
    //  (building_figures.ts)
    const factsOf = new Map<string, LookFacts>();
    function factsFor(look: LookRef): LookFacts {
        let facts = factsOf.get(look.sha256);
        if (!facts) {
            facts = lookFacts((deps.worldLooks?.file(look.sha256) ?? deps.hubLooks?.file(look.sha256))?.path ?? null);
            factsOf.set(look.sha256, facts);
        }
        return facts;
    }
    function figureLook(did: string, from: string): FigureLook | null {
        const looks = deps.worldLooks;
        if (!looks || !profiles?.get(did)) {
            return null;
        }
        const board = from.startsWith('board:') ? from.slice(6) : null;
        const look = from.startsWith('offer:')
            ? looks.offeredLook(from.slice(6))
            : board
              ? ((presence?.confirmedBoards(did) ?? []).includes(board) ? looks.boardLook(board, 'person') : null)
              : looks.pick(null, ['person']);
        if (!look) {
            return null;
        }
        return { look, ...factsFor(look) };
    }

    //  What a copy of |from| is called where it stands
    function lookTitle(from: string): string {
        const offered = from.startsWith('offer:') ? deps.hubLooks?.offered().find(o => `offer:${o.sha256}` === from)?.title : null;
        return offered ?? (from.startsWith('board:') ? `${from.slice(6)} avatar` : 'avatar');
    }

    //  The parts |did| may colour of a look they choose (null: chosen for them)
    function lookParts(did: string, from: string | null): string[] {
        const look = from ? figureLook(did, from)?.look : deps.worldLooks?.person(null, presence?.confirmedBoards(did) ?? []);
        return look ? factsFor(look).parts : [];
    }

    //  What |did| wears now, to stand a copy of: which look it is, however
    //  they came by it, and how they have it
    function figureWorn(did: string): ReturnType<FigureLooks['worn']> {
        const profile = profiles?.get(did);
        const worn = lookOf(did);
        if (!profile || !worn) {
            return null;
        }
        const boards = (presence?.confirmedBoards(did) ?? []).map(b => `board:${b}`);
        const from = [...(profile.lookFrom ? [profile.lookFrom] : boards), 'hub'].find(f => figureLook(did, f)?.look.sha256 === worn.sha256);
        if (!from) {
            return null;
        }
        return {
            from,
            title: lookTitle(from),
            ...(profile.lookHeight ? { height: profile.lookHeight } : {}),
            ...(profile.lookOptions ? { options: profile.lookOptions } : {}),
            ...(profile.lookColours ? { colours: profile.lookColours } : {}),
            ...('none' === profile.deckFrom ? {} : { deck: profile.deckFrom ?? 'auto' }),
        };
    }

    //  What avatars standing as things are made of (building_figures.ts)
    const figures: FigureLooks = {
        worn: figureWorn,
        look: figureLook,
        title: lookTitle,
        decks: () => (deps.worldLooks?.decks() ?? []).map(d => ({ name: d.name, title: deckTitle(d) })),
        deck: name => deps.worldLooks?.personDeck(name),
        wearing: did => {
            const p = profiles?.get(did);
            return p ? { lookFrom: p.lookFrom, lookHeight: p.lookHeight, lookOptions: p.lookOptions, lookColours: p.lookColours, deckFrom: p.deckFrom } : null;
        },
        wear: (did, w) => void profiles?.wear(did, w),
    };

    //  The looks offered someone, and what they wear now in words; null
    //  where there's nothing to choose (looks.ts person)
    function lookOffers(profile: Profile): { offers: LookOffers; now: string } | null {
        const looks = deps.worldLooks;
        if (!looks || !site.live) {
            return null;
        }
        const confirmed = presence?.confirmedBoards(profile.did) ?? [];
        const boards = confirmed.filter(b => looks.boardLook(b, 'person'));
        const offered = (deps.hubLooks?.offered() ?? []).flatMap(o => {
            const look = looks.offeredLook(o.sha256);
            return look ? [{ sha256: o.sha256, title: o.title, look }] : [];
        });
        const hub = looks.pick(null, ['person']);
        if (!boards.length && !offered.length && !hub) {
            return null;
        }
        const from = profile.lookFrom;
        const auto = looks.person(null, confirmed);
        const autoFrom = auto && boards.length ? `the look of ${boards[0]!}, the first of your boards that offers one` : "the hub's look";
        const offer = from?.startsWith('offer:') ? offered.find(o => `offer:${o.sha256}` === from) : null;
        const now = from?.startsWith('board:')
            ? boards.includes(from.slice(6))
                ? `<p><strong>${esc(from.slice(6))}'s look,</strong> the one it offers its members.</p>`
                : `<p><strong>${esc(from.slice(6))}'s look,</strong> which it doesn't offer you now: you wear the hub's until it does.</p>`
            : offer
              ? `<p><strong>${esc(offer.title)},</strong> a look this hub offers.</p>`
              : 'hub' === from || from
                ? `<p><strong>The hub's look${hub ? '' : ' (a plain figure)'}.</strong></p>`
                : `<p><strong>Chosen for you:</strong> ${esc(autoFrom)}.</p>`;
        return {
            offers: { auto, autoFrom, hub, boards: boards.map(b => ({ name: b, look: looks.boardLook(b, 'person')! })), offered },
            now,
        };
    }

    //  /me: the look they wear in 3D, and where to choose
    function lookSection(profile: Profile): string {
        const o = lookOffers(profile);
        return o
            ? `<h2>Your look in 3D</h2>
${o.now}
<p>What others see you as in the 3D view. Your boards may offer a look for their members (you can wear one of a board you've confirmed), and the hub offers its own. <a href="${LookPath}">Choose your look</a>.</p>
${heightForm(profile)}`
            : '';
    }

    //  /me: how tall their look is drawn, whatever its file says (null:
    //  as made). A door is 2.3 m, a chair's seat 0.45 m
    function heightForm(profile: Profile): string {
        const now = profile.lookHeight;
        return `<h3>Your height</h3>
<p>${now ? `Drawn <strong>${(now / 100).toFixed(2)} m</strong> tall, whatever look you wear.` : 'As your look is made: some are made tiny or huge, so set a height if yours looks wrong beside the furniture.'} For scale, a door is 2.3 m tall.</p>
<form class="inline" method="post" action="/me/height"><label for="look-height" class="sr">Height in metres</label>
<input id="look-height" name="metres" type="number" min="${MinLookHeight / 100}" max="${MaxLookHeight / 100}" step="0.05" value="${now ? (now / 100).toFixed(2) : ''}" placeholder="1.75" style="width:6em"> m
<button>Set my height</button></form>${now ? ` <form class="inline" method="post" action="/me/height"><input type="hidden" name="metres" value="as-made"><button>As my look is made</button></form>` : ''}`;
    }

    //  /me/look: the looks to choose from, on a stage over a strip
    //  (chooser_page.ts)
    function lookPage(profile: Profile, o: { offers: LookOffers; now: string }): string {
        return LookChooser.page(
            `${o.now}
<p>What others see you as in the 3D view. Pick one below to see it; your choice is what everyone sees you as. Your boards may offer a look for their members (you can wear one of a board you've confirmed), and the hub offers its own.</p>`,
            arrangeByGalleries(deps.galleries?.list() ?? [], 'look', lookChoices(o.offers, profile.lookFrom), look => ('offered' in look ? `offer:${look.offered}` : null), 2 + o.offers.boards.length),
            undefined,
            profile.lookOptions ?? [],
            profile.lookColours ?? {}
        );
    }

    //  /me: the deck they carry (resource_node.md §1.2), and where to choose
    function deckSection(profile: Profile): string {
        const looks = deps.worldLooks;
        const decks = looks && site.live ? looks.decks() : [];
        if (!site.live) {
            return '';
        }
        if (!decks.length) {
            return plugForm(profile.plug).replace(/h3/g, 'h2');
        }
        return `<h2>Your deck</h2>
${deckNow(profile, decks)}
<p>The device you carry to work the electronics around you; with a node of your own, it's that node. <a href="${DeckPath}">Choose your deck</a>.</p>
${plugForm(profile.plug)}`;
    }

    //  A link to the models on nodes they may open, where there are any
    function modelsSection(did: string): string {
        const n = deps.nodeFiles?.models(did).length ?? 0;
        return n
            ? `<h2>Models on nodes</h2>\n<p>${n} ${1 === n ? 'model' : 'models'} on your nodes or shared with you. <a href="${ModelsPath}">See them turn</a>.</p>`
            : '';
    }

    //  The deck they carry now, in words
    function deckNow(profile: Profile, decks: Deck[]): string {
        const from = profile.deckFrom;
        const chosen = from ? decks.find(d => d.name === from) : null;
        return 'none' === from
            ? '<p><strong>None:</strong> you carry no deck.</p>'
            : chosen
              ? `<p><strong>${esc(deckTitle(chosen))}:</strong> ${esc(chosen.words)}${chosen.hip ? ', worn at your hip (hovering by you, where your look has no hips)' : ', hovering by you'}.</p>`
              : `<p><strong>Chosen for you:</strong> the first deck of its kind${from ? ` (the one you chose, ${esc(from)}, has gone)` : ''}: worn at your hip where your look has hips, else hovering by you.</p>`;
    }

    //  /me/deck: the decks to choose from, on a stage over a strip
    //  (chooser_page.ts)
    function deckPage(profile: Profile, decks: Deck[]): string {
        return DeckChooser.page(
            `${deckNow(profile, decks)}
<p>The device you carry to work the electronics around you. Pick one below to see it; your choice is what everyone sees you carry. Hip decks hang at your right hip where your look has hips, and hover by you where it doesn't.</p>`,
            arrangeByGalleries(deps.galleries?.list() ?? [], 'deck', deckChoices(decks, profile.deckFrom), libraryNameOf, 2)
        );
    }

    //  /me: the picture the map draws them with, and the choices
    function pictureSection(profile: Profile): string {
        const offers = (deps.memberAssets?.forDid(profile.did) ?? []).map(c => ({
            ...c,
            confirmed: 'confirmed' === presence?.answerOf(profile.did, c.bbs),
        }));
        const from = profile.portraitFrom;
        const chosen = from ? offers.find(c => c.bbs === from) : null;
        const now = from
            ? chosen?.portrait
                ? `<p><strong>${esc(from)}'s portrait:</strong> while you are shown, the map draws you with the
portrait ${esc(from)} offers for you${'on-leaf' === chosen.available ? `, while you're on ${esc(from)}` : ''}.</p>`
                : `<p><strong>${esc(from)}'s portrait,</strong> which ${chosen ? "the hub doesn't have yet" : `${esc(from)} doesn't offer now`}:
the map draws you as a dot until it does.</p>`
            : profile.picture && deps.pictures
              ? `<p><strong>Your Bluesky picture:</strong> while you are shown, the map draws you with your Bluesky
profile picture, a copy the hub keeps.</p>`
              : `<p><strong>A dot:</strong> the map draws you as a dot.</p>`;
        const choose = (value: string, label: string) =>
            `<form class="inline" method="post" action="/me/picture"><input type="hidden" name="picture" value="${esc(
                value
            )}"><button>${esc(label)}</button></form>`;
        const buttons = [
            deps.pictures && (from || !profile.picture) ? choose('on', 'Use my Bluesky picture') : '',
            from || profile.picture ? choose('off', 'Use a dot') : '',
        ].filter(Boolean);
        const list = offers.length
            ? `<h3>Portraits your systems offer</h3>
<ul>
${offers
    .map(c => {
        const img = c.portrait
            ? `<img src="${esc(c.portrait.url)}" alt="${esc(c.description || `portrait from ${c.bbs}`)}" width="48" height="48" style="object-fit:cover;vertical-align:middle"> `
            : '';
        const what = `${esc(c.portrait?.credit ?? `portrait from ${c.bbs}`)}${c.description ? `: ${esc(c.description)}` : ''}${
            'on-leaf' === c.available ? ` (only while you're on ${esc(c.bbs)})` : ''
        }`;
        const action = !c.confirmed
            ? ` <span class="hint">Confirm ${esc(c.bbs)} below to use it.</span>`
            : !c.portrait
              ? ` <span class="hint">The hub hasn't got it yet.</span>`
              : c.bbs === from
                ? ' <strong>(in use)</strong>'
                : ` ${choose(`board:${c.bbs}`, 'Use this portrait')}`;
        return `<li>${img}${what}${action}</li>`;
    })
    .join('\n')}
</ul>`
            : '';
        return `<h2>Your picture on the map</h2>
${now}
<p>${buttons.join(' ')}</p>
${list}`;
    }

    //  /me: voice (build_voice.md §2b), where the hub has it: what they hear
    //  of others, whether what they say is written down, and with which model
    function voiceSection(did: string): string {
        if (!deps.voice || !profiles) {
            return '';
        }
        const s = profiles.voice(did);
        const models = deps.voiceWords?.models() ?? [];
        const button = (name: string, value: string, label: string) =>
            `<form class="inline" method="post" action="/me/voice"><input type="hidden" name="${name}" value="${value}"><button>${esc(label)}</button></form>`;
        const Hear: Record<string, string> = {
            both: '<strong>Sound and text:</strong> you hear people in the place you stand in, and the chat shows what they say aloud.',
            audio: "<strong>Sound only:</strong> you hear people; what they say aloud isn't shown in your chat.",
            text: '<strong>Text only:</strong> the map fetches nobody\'s voice; what people say aloud is shown in your chat.',
        };
        const hear = s.hear ?? 'both';
        const others = (['both', 'audio', 'text'] as const).filter(h => h !== hear);
        const write = !s.write
            ? `<p><strong>Off:</strong> what you say isn't written down. Those reading the place are told you're speaking, "(not written down)".</p>
<p>${button('write', 'on', 'Write down what I say')}</p>`
            : models.length
              ? `<p><strong>On:</strong> while your mic is on, your browser writes down what you say, and it's said in the place's chat as yours ("says aloud"), for those reading. Nothing leaves your browser but the words; they're kept and reported as chat is.</p>
<p>${button('write', 'off', "Don't write down what I say")}</p>`
              : `<p><strong>On,</strong> but this hub doesn't offer it yet: those reading are told you're speaking.</p>
<p>${button('write', 'off', "Don't write down what I say")}</p>`;
        const Sizes: Record<string, string> = { tiny: 'quick, about 40 MB', base: 'better, about 80 MB' };
        const model =
            s.write && models.length > 1
                ? `<p>Your browser fetches the model once and keeps it: <strong>${esc(s.model)}</strong> (${esc(Sizes[s.model] ?? '')}).
${models
    .filter(m => m !== s.model)
    .map(m => button('model', m, `Use ${m} (${Sizes[m] ?? ''})`))
    .join(' ')}</p>`
                : '';
        return `<h2 id="voice">Voice</h2>
<h3>Hearing others</h3>
<p>${Hear[hear]}</p>
<p>${others.map(h => button('hear', h, { both: 'Sound and text', audio: 'Sound only', text: 'Text only' }[h])).join(' ')}</p>
<h3>Writing down what you say</h3>
${write}
${model}
<p class="hint">In the chat or a BBS's door, /voice text, /voice audio or /voice both does the same as the buttons above.</p>
${speechSection(did, s)}
<h3>Listening beside a door or the chat</h3>
<p>In the world from a BBS's door, or from the chat alone? <a href="${ListenPath}">The listening page</a> plays the voices of the place you stand in, beside it, and lets you talk.</p>
${devicesSection(s.write && models.includes(s.model) ? s.model : (models[0] ?? ''))}`;
    }

    //  /me: typed lines spoken (build_voice.md §2e), where the hub has
    //  Kokoro: hearing others' typed lines, and the voice one's own are in
    function speechSection(did: string, s: VoiceSettings): string {
        const installed = deps.voiceWords?.speech().voices ?? [];
        if (!installed.length) {
            return '';
        }
        const button = (name: string, value: string, label: string) =>
            `<form class="inline" method="post" action="/me/voice"><input type="hidden" name="${name}" value="${value}"><button>${esc(label)}</button></form>`;
        const offers = voiceOffers(did);
        const now = speakingVoice(did, s.as, installed, voiceUsable(did))!;
        //  a voice's name: Kokoro's, or a voice file's, and where it's from
        const from = (v: VoiceFileOffer) => ('node' === v.source ? `from ${v.origin}` : `${v.origin}'s`);
        const title = (name: string) => {
            if (!isFileVoice(name)) {
                return voiceTitle(name);
            }
            const v = offers.find(o => o.sha256 === shaOfVoice(name)) ?? voiceFiles.get(shaOfVoice(name));
            return v ? `${v.title} (${from(v)})` : 'a voice of your own';
        };
        const said = (v: { a: string; b: string | null; k: number }) =>
            v.b ? `a blend: ${Math.round(v.k * 100)}% ${title(v.a)}, ${Math.round((1 - v.k) * 100)}% ${title(v.b)}` : title(v.a);
        const option = (value: string, label: string, chosen: string | null) =>
            `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`;
        const options = (chosen: string | null, none: string) =>
            (none ? `<option value="">${esc(none)}</option>` : '') +
            (offers.length ? '<optgroup label="The hub\'s voices">' : '') +
            installed.map(v => option(v, voiceTitle(v), chosen)).join('') +
            (offers.length
                ? `</optgroup><optgroup label="Your own: from your nodes and boards">${offers.map(v => option(fileVoiceId(v.sha256), `${v.title} (${from(v)})`, chosen)).join('')}</optgroup>`
                : '');
        //  the credits of the voice files in use, as their licences ask
        const link = (text: string, url?: string) => (url && /^https:\/\//.test(url) ? `<a href="${esc(url)}" rel="noopener nofollow ugc">${esc(text)}</a>` : esc(text));
        const creditHtml = (c: FileCredit) => `${link(c.text, c.url)}${c.licence ? `, ${link(c.licence, c.licenceUrl)}` : ''}`;
        const credits = [now.a, now.b]
            .filter((n): n is string => !!n && isFileVoice(n))
            .map(n => offers.find(o => o.sha256 === shaOfVoice(n)) ?? voiceFiles.get(shaOfVoice(n)))
            .filter((v): v is VoiceFileOffer => !!v?.credit)
            .map(v => `${esc(v.title)}: ${creditHtml(v.credit!)}`);
        const shares = [9, 8, 7, 6, 5, 4, 3, 2, 1]
            .map(t => `<option value="${t * 10}"${Math.round(now.k * 10) === t ? ' selected' : ''}>${t * 10}% the first, ${100 - t * 10}% the second</option>`)
            .join('');
        return `<h3>Typed lines spoken</h3>
<p>${
            s.speak
                ? "<strong>On:</strong> what others type in the place you stand in is spoken to you, from where they stand, once you've turned voice on on the map."
                : "<strong>Off:</strong> others' typed lines are only shown, not spoken."
        } ${button('speak', s.speak ? 'off' : 'on', s.speak ? "Don't speak typed lines to me" : 'Speak typed lines to me')}</p>
<p>Your typed lines are spoken to others in <strong>${esc(said(now))}</strong>${s.as ? '' : ', picked for you until you choose'}.</p>
<form method="post" action="/me/voice" class="speech-voice">
<p><label for="speech-as">Your voice</label> <select id="speech-as" name="as">${options(now.a, '')}</select>
<label for="speech-blend">blended with</label> <select id="speech-blend" name="blend">${options(now.b, 'no other')}</select>
<label for="speech-share" class="sr">How much of each</label> <select id="speech-share" name="share">${shares}</select>
<button>Use this voice</button></p></form>
${s.as ? `<p>${button('as', 'default', 'Let the hub pick my voice')}</p>` : ''}
${credits.length ? `<p class="hint">${credits.join('<br>')}</p>` : ''}
<p class="hint">The hub's voices are Kokoro's (hexgrad, Apache 2.0); none imitates a real person, and a blend of two is a voice of your own.
A voice file of your own (a Kokoro voice, named <code>.kokoro</code> on your node, or one a board you confirmed offers) is heard by everyone who hears you:
use only one you may share, never one made to sound like a real person; this hub's admin may stop one.
Speech is made in each listener's browser (a download of about 95 MB the first time), and nothing you type leaves the hub's chat.</p>`;
    }

    //  /me: the mic and speakers, and a test (build_voice.md §2d), run by
    //  voice/mic_test.js; kept in this browser, so nothing here is posted.
    //  |model|, the one to write the test down with, if the hub has one
    function devicesSection(model: string): string {
        return `<h3>Your mic and speakers</h3>
<noscript><p class="hint">Choosing them and the test need this page's script.</p></noscript>
<div id="voice-devices"${model ? ` data-model="${esc(model)}"` : ''} hidden>
<p class="hint">Kept in this browser only: choose again in another. Voice on in other tabs changes to them at once.</p>
<p><label for="voice-mic">Mic</label> <select id="voice-mic"><option value="">The system's own</option></select></p>
<p id="voice-speakers-row"><label for="voice-speakers">Speakers</label> <select id="voice-speakers"><option value="">The system's own</option></select></p>
<p id="voice-speakers-note" class="hint" hidden>This browser can't send a page's sound to chosen speakers: your system's sound settings decide.</p>
<p id="voice-names-note" class="hint" hidden>Their names show once you've let this page use your mic: test it below.</p>
<p><button type="button" id="voice-test">Test my mic</button> <meter id="voice-level" min="0" max="1" value="0" aria-label="How loud the mic hears you"></meter>
<button type="button" id="voice-again" hidden>Play it again</button>${model ? ' <button type="button" id="voice-write" hidden>Write it down</button>' : ''}</p>
<p id="voice-test-said" role="status" class="dim"></p>
<p class="hint">The test listens for five seconds and plays you back through the speakers chosen${model ? '; <strong>Write it down</strong> shows how your words would read in the chat' : ''}. Nothing leaves your browser.</p>
</div>
<script type="module" src="/voice/mic_test.js"></script>`;
    }

    function profilePage(who: WebSession, profile: Profile, view: PageTheme = pageThemeOf(undefined)): string {
        const shown = profile.presence
            ? `<p><strong>On:</strong> others in the common space can see that you are around, and which
system you are on.</p>
<form method="post" action="/me/presence"><input type="hidden" name="presence" value="off"><button>Stop showing me</button></form>`
            : `<p><strong>Off:</strong> nobody in the common space sees you, whatever system you are on.</p>
<form method="post" action="/me/presence"><input type="hidden" name="presence" value="on"><button>Show me</button></form>`;
        const picture = (deps.pictures || deps.memberAssets ? pictureSection(profile) : '') + lookSection(profile) + deckSection(profile) + modelsSection(profile.did);
        const signOnSection = config.signOn.enabled
            ? `<h2>Signing in to boards</h2>
${
    profile.signOn
        ? `<p><strong>On:</strong> opening a board from this hub signs you in there, where the board takes it.
The board learns who you are (your account and handle), as it would if you signed in there yourself.</p>
<form method="post" action="/me/signon"><input type="hidden" name="signon" value="off"><button>Stop signing me in</button></form>`
        : `<p><strong>Off:</strong> boards you open from this hub ask you to log in as usual.</p>
<form method="post" action="/me/signon"><input type="hidden" name="signon" value="on"><button>Sign me in to boards</button></form>`
}`
            : '';
        return page(
            'Your profile',
            `<table>
<tr><th>Signed in as</th><td>${esc(profile.handle ? `@${profile.handle}` : '(no handle)')}</td></tr>
<tr><th>Account</th><td><code>${esc(profile.did)}</code></td></tr>
<tr><th>On this hub since</th><td>${esc(profile.createdAt.slice(0, 10))}</td></tr>
</table>
${blockNotice(who.did)}
<h2>Being shown in the common space</h2>
${shown}
<p class="hint">Off unless you turn it on. A system that reports who is on it has its own setting for you
too, and the stricter one wins.</p>
${picture}
${voiceSection(profile.did)}
${signOnSection}
${membershipsSection(who)}
${mutesSection(who)}
${site.mudKeysSection(who)}
<h2>Controls</h2>
<p>The keys and game controllers you move with in the world: <a href="${ControlsPath}">Controls</a>.</p>
<h2>Page theme</h2>
<p>How the hub's pages look to you: colours, fonts, and how art is drawn. Kept with you, so it follows
you to your other devices and to systems' own pages here.</p>
<p>${pageThemePicker(view, '/me', ThemeChoicePath, pickable(who.did, view))}</p>
<p><a href="${ThemePath}">Make your own theme, or use one someone shared</a></p>
<h2>What this hub holds about you</h2>
<p>A copy of everything the hub keeps about you, as a ZIP of files any program can read, with a note on
what each holds. No one else's data, and no secrets. Once an hour.</p>
<form method="get" action="/me/data"><button>Download what this hub holds about you</button></form>
<h2>Remove your profile</h2>
<form method="post" action="/me/forget"><button class="danger">Remove it and sign out</button></form>
<p class="hint">Removing it deletes at once your profile and choices, your sessions (signing you out
everywhere), the hub's groups you're in, whom you muted, your drafts, kits and themes, your node, and your
keys; signing in again starts a new profile, with presence off. Download your copy first if you want it.
What the hub keeps about what was done stays: bans, silences and keep-outs on you, reports you made, and
your edits in places' history. Its logs are kept three months, as its privacy notice says.</p>`,
            who
        );
    }

    //  The admin's block on someone, as they are told it
    function blockedFrom(did: string, scope: 'space' | 'room'): string | null {
        const block = presence?.blockOf(did, scope);
        return block ? blockText(block, config.domain) : null;
    }

    function blockNotice(did: string): string {
        const text = blockedFrom(did, 'space') ?? blockedFrom(did, 'room');
        return text ? `<p class="warn">${esc(text)}</p>` : '';
    }

    function mutesSection(who: WebSession): string {
        const list = site.moderation?.mutes(who.did) ?? [];
        if (!list.length) {
            return '';
        }
        const rows = list
            .map(
                m => `<tr><td>${esc(m.label)}${m.sound ? ' <span class="dim">(their sound only)</span>' : ''}</td><td class="dim">since ${esc(m.createdAt.slice(0, 10))}</td><td>
<form class="inline" method="post" action="/me/unmute"><input type="hidden" name="person" value="${esc(
                    m.person
                )}"><button>Unmute</button></form></td></tr>`
            )
            .join('');
        return `<h2>People you muted</h2>
<p class="hint">Hidden from you in the common space and its chat, here and in BBS doors; or, for "their sound only", not heard, their words still shown. They aren't told.</p>
<table>${rows}</table>`;
    }

    function membershipsSection(who: WebSession): string {
        const list = presence?.memberships(who.did) ?? [];
        if (!list.length) {
            return `<h2>Systems you belong to</h2>
<p class="dim">No system on this hub has said you are a member yet. A system tells the hub once you turn on
being shown in its own settings.</p>`;
        }
        const row = (m: (typeof list)[number]) => {
            const form = (answer: string, label: string) =>
                `<form class="inline" method="post" action="/me/bbs"><input type="hidden" name="bbs" value="${esc(
                    m.bbs
                )}"><input type="hidden" name="answer" value="${answer}"><button>${label}</button></form>`;
            const state =
                'confirmed' === m.answer
                    ? 'Confirmed: you are shown as yourself there'
                    : 'denied' === m.answer
                      ? 'Denied: what it says about you is ignored'
                      : `Not confirmed: you are shown as "${esc(m.name)} via ${esc(m.bbs)}"`;
            const actions = [
                'confirmed' !== m.answer ? form('confirmed', 'That is me') : '',
                'denied' !== m.answer ? form('denied', 'Not me') : '',
            ].join('');
            return `<tr><td><strong>${esc(m.bbs)}</strong><br><span class="dim">as ${esc(m.name)}, a member since ${esc(
                m.memberSince.slice(0, 10)
            )}</span></td><td>${state}</td><td>${actions}</td></tr>`;
        };
        return `<h2>Systems you belong to</h2>
<p class="hint">These systems say you are a member. Until you confirm one, the hub shows you there only by
the name the system gives, never as your own account.</p>
<table>${list.map(row).join('')}</table>`;
    }

    //  only: 'map' for the map on its own page, popped out of the space's
    function spacePage(who: WebSession, only?: 'map'): string {
        const blocked = blockedFrom(who.did, 'space');
        if (blocked) {
            return page(
                'Cyberspace',
                `<p class="warn">${esc(blocked)}</p>
<p><a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
                who
            );
        }
        if (!presence?.mayJoin(who.did)) {
            const hint = presence?.joinHint(who.did);
            return page(
                'Cyberspace',
                hint
                    ? `<p class="warn">${esc(hint)}</p>`
                    : `<p>This hub's common space is for members of its systems. Once a system here says you are a member
(turn on being shown in its own settings), you can join.</p>
<p><a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
                who
            );
        }
        const people = presence.around();
        const byBbs = new Map<string, typeof people>();
        for (const p of people) {
            byBbs.set(p.bbs, [...(byBbs.get(p.bbs) ?? []), p]);
        }
        const groups =
            [...byBbs.entries()]
                .map(
                    ([bbs, list]) => `<article>
<h3>${esc(bbs)} <span class="dim">${list.length} on</span></h3>
<p>${list.map(p => esc(p.label)).join(', ')}</p>
</article>`
                )
                .join('\n') || '<p class="dim">Nobody is around right now.</p>';
        if (site.live) {
            const panel = site.panelFor(who);
            //  the map beside the chat, unless only the map was asked for
            if (chat && 'map' !== only) {
                //  someone in the world lately rejoins at once, where they were
                const back = !!who && !!world?.recentlyIn(who.did);
                return page('Cyberspace', spacePageBody(groups, !!deps.voice, chatPane(config.space.chat.room, !back), panel), who);
            }
            return page('Cyberspace', mapPageBody(groups, !!chat, panel, !!deps.voice), who);
        }
        return page(
            'Cyberspace',
            `${groups}
<p class="hint">Only people who chose to be shown appear here.</p>
<p>${chat ? '<a href="/space/chat">Chat</a> · ' : ''}<a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
            who
        );
    }
    return { pictureOf, lookOf, figures, lookParts, lookOffers, lookPage, deckPage, profilePage, blockedFrom, spacePage };
}
