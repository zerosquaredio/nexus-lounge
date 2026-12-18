# Voice in the Common Space

For anyone using a hub's common space from its map page, a board's door or
the chat: how to talk and listen, who hears you, what's kept, and how
muting, blocking and reports work with voice, how what's said is written
down, and how to choose and test your mic and speakers. Last updated
2026-12-16.

## Talking and listening

- **You need to be signed in with your AT account** (Bluesky or any other)
  and standing in the world, on the hub's map page.
- **Press Voice** to start listening to the place you're in. Nothing plays,
  and nothing is sent, until you do. It says "Joining…" until it's in; if it
  can't get in, Voice turns off again, why is shown in red, and **Try
  again** tries once more.
- **Press Mic** to be heard (it appears once voice is on). It's off until you press it, and your browser
  asks for permission the first time. Press it again to stop.
- **Or hold Z to talk:** your mic is on while you hold it, and off when you
  let go. You can change the key in Controls (it's called Talk).
- **Voices come from where people stand.** Someone beside you is clear;
  further off they're quieter, and past about 25 metres you don't hear them.
  In the 3D view you hear from the camera; on the 2D map, from your own spot.
- **Who's speaking** is named under the buttons ("Ana is speaking"), and
  has a ring round them on the map, and at their feet in the 3D view.
- **Each place is its own room.** When you walk into another place, you
  hear that place instead. Channels are text only.
- In a crowded place you hear the nearest eight speakers.

## From a board's door, or the chat

A terminal can't play live sound, so the hub has a **listening page** to
keep open in a browser beside it: `/listen` on the hub (type `/listen` in
the door or the chat to get the address). Sign in there as yourself.

- **Press Listen** and it plays the voices of the place you stand in,
  wherever you're in the world from, and follows you as you move. Voices are
  played evenly, not from where people stand, since there's no view to
  place them in. There's a volume slider.
- **Press Talk** to be heard too, and press it again to stop. What you say
  is written down as on the map (below), so others in the door see it.
- It plays the nearest eight speakers, leaves out people you muted, and
  plays nothing if you chose to hear voices as text only.
- **Voice is on in one page at a time.** Turn it on in the map (or another
  tab) and the listening page stops, saying so; the newest one keeps it.

## Your mic and speakers, and a test

On your profile (`/me`), under Voice, **Your mic and speakers**:

- **Choose a mic** and **choose speakers** (or a headset). "The system's
  own" follows your computer's sound settings. Their names show once
  you've let the page use your mic: press **Test my mic** once.
- **Kept in this browser only.** A device belongs to one computer and one
  browser, so the choice isn't kept with your account: choose again in
  another browser. If the chosen one is unplugged, voice uses the
  system's own.
- **Changing it while voice is on** in another tab (the map, the listening
  page) changes it there at once.
- **Speakers can be chosen in Chrome and Edge.** In Firefox and Safari the
  page can't send its sound to chosen speakers, and says so; your
  computer's sound settings decide.
- **Test my mic** listens for five seconds, with a meter showing how loud
  it hears you, then plays you back through the speakers chosen: about
  how others hear you. **Play it again** repeats it.
- **Write it down** (where the hub writes down spoken lines) shows how
  your recording reads as text, as it would in the chat. The first time,
  your browser fetches the model, as when your mic is first on.
- **Nothing leaves your browser** in the test: not the recording, not the
  words. They're gone when you leave the page.

## A room's own sound

Those with the say over a place (its owners, the hub's admins and
moderators, a board's sysops in its rooms, and those a board gives room
rights there) can change its sound for everyone there:

- **Lower everyone's voices,** say to 30%, while a stream or a film plays
  there, so the show is heard over the talk.
- **Turn voices off,** so everyone uses text until they're back on. Nobody
  can join the place's voice, and lines said aloud stop with it.
- **For a time or until changed:** an hour, two, a day.

Everyone there is told when it changes, in the chat and a board's door
("Ana turned voices off here: text only for now."), and anyone who
arrives while it lasts sees it: above the people on the map, on the
listening page, and when they look around in the chat or the door. Owners
change it from **Room sound** on the map, with `/roomsound` in the chat or
a board's door (`/roomsound off`, `/roomsound 30`, `/roomsound on`, then
`1h`, `2h` or `1d` if you like), or from **Your places**. Room sound and
Your places have the same control: everyone's voices at a volume (a
slider), **Voices off: text only**, **For** how long, **Set for everyone
here**, and **Back to normal** (voices on, at full volume).

## Turning someone's sound off

Those with the say over a place can turn a person's sound off, from that
person's card: **here**, **in all your places**, or (the hub's admins) **on
the whole hub**, for an hour, a day, a week or until lifted, with a reason
they're told. The person still hears everyone, and still types and reads;
they just aren't heard. If they're talking when it happens, they're cut off
within a few seconds and told why ("You can't be heard in the Workshop:
@ana turned your sound off there (music)."). Their card lists it for those
who set it, with **Let them be heard** to lift it; once lifted, they can
talk again without rejoining.

## Your places, and the hub's moderators

If you have the say over one or more places, **Your places** (linked under
the people on the map and the listening page) opens a page of its own: a
panel for each place, with who is there now, its sound (room volume and
voices off, as Room sound does), and whose sound is off there, each with
**Let them be heard**. Press a name for their card; its **In** button turns
their sound off in that place, wherever you are yourself. The page follows
as people come and go.

The hub's **moderators**, whom its root admin names, help the admins look
after everyone. Like the admins, they may turn someone's sound off on the
whole hub, send them to the entryway, and keep them out of the common
space for up to a week, from a person's card or by typing (`/silence`,
`/kick`, `/ban`: [the common space](the_common_space.md#moderating-where-you-have-the-say));
they have the say over every place's sound. A hub may give others some of
this too, such as its boards' sysops or event staff, each as far as it
says; your card shows what you may do. A place's owners may also name its
own **moderators**, who turn sound off there. Their page is **All places**, and **Everyone** lists everyone
in the space now and those who left in the last hour, wherever they are,
with whose sound is off on the hub and who is kept out. A moderator can't
act on an admin or another moderator. When it's the hub that turned your
sound off, you're told "its moderators turned your sound off".

## Typed lines spoken

Where the hub offers it, what people **type** in the place you stand in is
**spoken** to you too, from where they stand, as long as your voice is on
on the map (press **Voice**), or the [listening page](/listen) is
listening beside a board's door or the chat. Emotes (`/me waves`), channels and private
messages aren't spoken, nor lines already said aloud, nor anything from
people you muted or whose sound you muted. Long lines are cut at about 300
characters, and if several people type at once, only the newest two lines
from each wait their turn (they're all in the chat).

- **Your voice:** your own typed lines are spoken in a voice the hub picks
  for you, until you choose one on [your profile](/me#voice): one of the
  hub's voices, or **a blend of two** at the share you like ("60% Heart,
  40% Bella"), which is a voice of your own. None of them imitates a real
  person.
- **A voice file of your own:** a Kokoro voice file (522,240 bytes) on
  your resource node, named `.kokoro` (say `voices/dusk.kokoro`), or one a
  board you confirmed offers its members, shows in the same list on your
  profile under **Your own**, named from its file ("Dusk"), and can be
  blended with one of the hub's. Everyone who hears you fetches it from
  the hub, so use only one you may share, and never one made to sound like
  a real person: the hub's admin may stop one, and you're then given a
  voice the hub picks. If the file goes (your node stops sharing it, or
  the board stops offering it), the same happens until you choose again.
- **Not for you?** **Don't speak typed lines to me** on your profile, or
  `/voice spoken off` in the chat or a board's door, turns it off
  (`/voice spoken on` again); choosing **Text only** for voices turns it
  off too.
- **Made in your browser:** the speech is made on your own device, the
  first time after a download of about 95 MB, then kept by your browser.
  If your device can't make it quickly enough, typed lines aren't spoken
  there, and you're told; you still read them.

## Mouths moving

In the 3D view, a figure's mouth moves while its person speaks, for looks
that have mouth shapes (VRM avatars, such as Revali, and models with
VRChat's mouth shape keys). A typed line spoken moves it with the sounds
of the words; a voice moves it with how loud it is and how it sounds,
worked out in your own browser from what you hear (nothing more is sent).
Your own figure's mouth follows your mic while it's on. Looks without
mouth shapes still show the ring at the speaker's feet.

## Who hears you

- **Only people in the same place,** who have pressed Voice, and are near
  enough. People elsewhere in the world, and people who aren't signed in,
  can't hear you.
- **Being seen as speaking:** people in the place see that you're speaking
  whenever your mic is on and you talk.
- **Your mic is never on unless you turned it on,** and it goes off when you
  leave the page.

## What's written down

So that people reading a place in text (in the chat, or from a board's
door) aren't left out, **what you say is written down** while your mic is
on, and shows in the place's chat as your line: `* Ana says aloud, "Over
here!"`. The hub tells you the first time your mic comes on.

- **It happens in your own browser.** Your browser fetches a speech model
  from the hub once (about 40 MB) and keeps it. Your voice itself never
  goes to the hub, only the words.
- **Only finished lines**, cut where you pause.
- **You can turn it off** on your profile (`/me`, under Voice). Then people
  reading see that you're speaking, "(not written down)", but not what you
  say.
- **On a phone** or a slower computer, your browser may not keep up. It then
  stops writing your words down and tells you; readers see "(not written
  down)".
- **What you hear of others** is your choice too, on `/me` or by typing
  `/voice text`, `/voice audio` or `/voice both` in the chat or a board's
  door: sound and text (the default), sound only (spoken lines left out of
  your chat, and the door's: you hear them on the listening page), or text
  only.

## What's kept

**Your voice: nothing.** It's passed live from you to the people listening
and isn't recorded or stored by the hub or its voice server. **Spoken
lines** are chat lines: kept only as chat is (in memory, for a few minutes,
so a report can include them), and gone after.

## Muting, blocking and reports

- **People here:** under the voice buttons on the map, and on the
  listening page, everyone in your place, with a ring round whoever is
  speaking. Press someone for **their card**: where they are, **their
  volume for you** (from silent to twice as loud, kept on your profile for
  every device), mute their sound, hide them, or report them. Their name
  in "… is speaking" and in the chat opens it too. The card opens by the
  name you pressed (on a phone, along the bottom of the screen), in parts
  by whom each touches: **For you** (only you; they aren't told), **For
  everyone** (their sound off for all, for those who may), what a board's
  sysop or the hub's admins may do, and **Report them**. What reaches
  others asks for a second press. Close it, or press Esc, and you're back
  on the name.
- **Hiding someone** silences their voice for you, and hides what they
  write. As in chat, it works one way: they can still hear you.
- **Mute their sound** (in the same panel) only stops you hearing them:
  what they type or say is still shown. For someone whose words are fine
  but whose sound isn't (music, noise, a loud room). Your profile lists
  them as "their sound only".
- **Both are switches**: shown pressed while they're on, and pressed again
  to undo (or unmute them from your profile). While someone is hidden,
  Mute their sound shows pressed and can't be changed on its own; show
  them again first.
- **Nobody can be much louder than speech:** every voice goes through a
  limiter in your browser, so music or shouting is held down to about a
  speaking level.
- **The hub keeps each room to the rules.** If you leave a place, are kept
  out of it by its board, or are blocked by the hub's admins, you're taken
  out of its voice within a few seconds, whatever your browser does.
- **Reporting** someone works as for chat: report them from their name.
  Their spoken lines from the last few minutes go with the report, as
  chat does; there's no recording of their voice, so say what happened.

## Trouble

- **"The browser did not let voice use the mic":** allow the microphone for
  the hub's site in your browser's settings, then press Mic again.
- **"Voice could not reach its server":** your network may block the ports
  voice uses. It tries again by itself; if it keeps failing, try another
  network.
- **You hear nobody:** check that the others pressed Voice and Mic, that
  you're in the same place, and that your device's sound is on. Test your
  speakers on your profile (Test my mic plays you back).
- **Others can't hear you, or you're too quiet:** test your mic on your
  profile, and choose another there if the meter barely moves.
