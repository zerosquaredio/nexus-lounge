//  The terms and privacy notice a hub has until its admin gives their own
//  (policy.termsFile, policy.privacyFile): for a hub run as a hobby, by one
//  person or a few, that takes no money. They say only what holds for any
//  hub run on this software; docs/admin/policies.md says when to write one's
//  own. A change to what they say is a new StockPolicyVersion.

import type { HubConfig } from './config.ts';
import { esc } from './html.ts';

export const StockPolicyVersion = '1, 26 December 2026';

type Policied = Pick<HubConfig, 'domain' | 'policy' | 'contact' | 'directory'>;

const who = (c: Policied): string => (c.policy.operator ? esc(c.policy.operator) : 'its admin');

const reach = (c: Policied): string => {
    const at = c.contact.abuse;
    return `the <a href="/report">report form</a>${at ? `, or <a href="mailto:${esc(at)}">${esc(at)}</a>` : ''}`;
};

const head = (c: Policied): string => `<p class="dim">For ${esc(c.domain)}. The hub software's standard text, version ${StockPolicyVersion}.</p>`;

export function stockTerms(c: Policied): string {
    const age = c.policy.minimumAge;
    const grown = c.directory.ratings.some(r => 'general' !== r);
    return `${head(c)}
<p>This hub is run by <strong>${who(c)}</strong> as a hobby. By signing in, connecting a system or a node, or
adding anything here, you agree to these terms. If you don't, please don't use the hub.</p>

<h2>1. Be decent</h2>
<p>${age ? `You must be <strong>${age} or older</strong> to sign in. ` : ''}Don't use the hub, or anything on it, to:</p>
<ul>
<li>break the law;</li>
<li>harass or threaten anyone, or share their private information;</li>
<li>pretend to be someone you aren't;</li>
<li>send spam, run scams, spread malware, or attack or overload anything;</li>
<li>${grown ? "show adult or graphic material where it isn't rated for it" : 'show adult or graphic material: everything here should suit a general audience'};</li>
<li><strong>sell, or take money for, models, art, music, games or anything else you don't have the right to sell.</strong></li>
</ul>

<h2>2. What you bring stays yours</h2>
<ul>
<li>You keep every right you have in what you add, publish or share here: art, models, sounds, programs, words.</li>
<li>You let this hub copy it, check it, convert it (to a smaller copy, say) and show or run it here, for as long as
you leave it here. That's all the hub gets.</li>
<li>Bring only what you made, what its licence lets you use this way, or what its maker said you may. Being able to
download or export something isn't permission. Say truthfully whose it is, and its licence if it has one.</li>
<li>Others may do with it what its licence says. If it has none, they may see and use it on this hub, and nothing
more. Anything shown in a browser can be saved, so don't add what must stay secret.</li>
<li>Take it back whenever you like: the hub stops offering it. Copies in backups go as the backups do.</li>
</ul>

<h2>3. If you run a system or a node here</h2>
<p>You answer for what's on it, and for what you share from it. Keep its token private. These terms hold for it as far
as it shows through this hub; it may have rules of its own besides.</p>

<h2>4. If something here is yours, or is wrong</h2>
<p>The hub doesn't check who owns what people bring, or watch what they do. Tell us, with ${reach(c)}. If it's your
work, say what it is, where it is here, how to reach you, and that you're its owner or act for them. We'll look, and
take down what shouldn't be here. Someone who keeps bringing what they've no right to loses their access.</p>

<h2>5. What the hub may do</h2>
<p>The hub's admin may refuse, hold back or remove anything, and suspend or ban anyone, to keep the hub safe, lawful and
pleasant. They may change or close the hub, and these terms with it.</p>

<h2>6. No promises</h2>
<p>The hub is free, and offered as it is, with no warranty of any kind. As far as the law allows, the people who run it
and the people who wrote its software aren't liable for any loss that comes of using it, or of what others do or bring
here. Keep your own copies of what matters to you.</p>
${c.policy.law ? `<p>These terms are under the law of ${esc(c.policy.law)}.</p>\n` : ''}
<p>What the hub keeps about you is in its <a href="/privacy">privacy notice</a>.</p>`;
}

export function stockPrivacy(c: Policied): string {
    return `${head(c)}
<p>This hub is run by <strong>${who(c)}</strong> as a hobby. This says what its software keeps about you. The hub sells
none of it.</p>

<h2>1. When you sign in</h2>
<p>You sign in with your AT Protocol account (such as a Bluesky account). The hub learns its permanent ID and your
handle, never your password. A cookie keeps you signed in for some days. Another remembers how you like the pages to
look. If you open a system from here that takes sign-ins from the hub, it's told your ID and handle; you can turn that
off on <a href="/me">your profile</a>.</p>

<h2>2. What it keeps</h2>
<ul>
<li>Your profile and your choices on it, and a copy of your account's public picture while it's shown here.</li>
<li>What you add, build or publish here, with your name to it, and the lists of files your node offers. Files you
share are shown to those you share them with; the hub may keep copies of them for a while.</li>
<li>The systems and nodes you run, when they were last connected, and how much traffic they carried.</li>
<li>Which systems you belong to, as they report it, and your answer.</li>
<li>Where you stood, for a short while after you leave.</li>
<li>Reports you make, until they're dealt with, and a record of what the admin and moderators do.</li>
</ul>
<p>The common space's chat isn't written down, except that a report about someone keeps what was just said, until it's
dealt with.</p>

<h2>3. Who sees it</h2>
<p>People in the common space, and the systems connected to this hub, see who's shown there and what's said. Things you
publish from your account are public. The hub's admin can see what the hub keeps. So, if they had to, could the company
whose machine it runs on, and the authorities where the law requires it. Some things here read outside services, such
as a weather service; they see the hub asking, not you. Systems here are run by others, who have their own ways.</p>

<h2>4. Logs and backups</h2>
<p>The hub logs what its programs do, with account IDs and some internet addresses, and its admin may keep backups. How
long is up to them: ask if you want to know.</p>

<h2>5. Your say</h2>
<p>On <a href="/me">your profile</a> you can choose what's shown, download what the hub holds about you, and remove
yourself. Bans and moderation records stay. For anything else, use ${reach(c)}.${c.policy.minimumAge ? ` The hub isn't for
anyone under ${c.policy.minimumAge}.` : ''}</p>`;
}
