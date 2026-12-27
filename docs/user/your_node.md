# Your Node

For anyone with a node on a hub, using its **Your node** page (`/node`): to
see, find, add and tidy your files from any device you're signed in on.
Last updated 2026-12-25.

A **node** is a small program on your own computer. It shows the hub the
folders you choose, so your files open in the shared world without being
uploaded somewhere first. To set one up, see
[the node's own guide](../../node/README.md): for now that means using a
command line.

## Getting one

1. Sign in to the hub and open **Register**. Under **A resource node**, give
   it a name and press **Ask for a node**.
2. On most hubs an admin approves it first. **Your node** joins the menu at
   the top of every page, and says whether you're still waiting.
3. Once it's approved, press **New token** there, save the two files it gives
   you, and follow the node's guide. The token is your node's password: keep
   it private.

When your node has connected, its files show on the page within a few
minutes.

## Two pages, and what each is for

| Page | Where it opens | What it does |
|---|---|---|
| **Your node**, on the hub | Any device you're signed in on | Your files: look, find, add, move, delete, and say what they are |
| **The node's settings** | Only the computer the node runs on, while it's running | Which folders are shown, who can see them, and what the hub's page may do in each |

**Open my node's settings**, on the hub's page, goes to the second. The
first time in a browser, open the file `open-settings.html` in the node's
`node-data` folder instead; after that the browser is remembered.

The hub can't change those settings. So adding files, and moving or deleting
them, stay off until you allow each one, folder by folder, on your own
computer.

## Looking around

- **Folders** open as you'd expect, and the line above the list takes you
  back up.
- **Click a file** to open it: pictures, text, ANSI art and 3D models. Music
  and voices are listed but have no page of their own. A file that's too
  large, or of a kind the hub doesn't open, is listed too.
- **3D models** show their picture. Click it, and the model opens in a small
  window underneath, where you can turn it and play its movements. Only one
  is open at a time: click another picture, the same one again, or **Close**.
  **Open it in a new tab** shows it larger.
  The picture is the file with the same name beside the model (`door.glb`
  and `door.png`), and isn't listed again by itself.
- **Find a file** looks in every folder at once, in names, titles, makers,
  licences and tags. With several words, a file must have them all.
- **Tags** under the search box are the ones most of your files have. Click
  one, there or beside a file, to see everything with it.

In the world, your files are in your node's panel: click the small diamond
beside you on the map (in 3D, on the small map beside the view).

## Adding files

*First, on the node's settings page: under the folder, **Add files to it from
the hub's page**, then **Allow it**.*

Open the folder on the hub's page, then choose files or drop them on the box.
On a phone, choosing opens your pictures and files. Stay on the page until
each one says **added**.

- **What it takes:** pictures, text, ANSI art, 3D models and what they're
  made from, animations, sounds, voices, and objects' programs.
- **What it doesn't:** zips (unpack them first), and anything your computer
  would run with a double click.
- **How large:** the page says; 64 MB each unless the hub's admin or your
  own settings say otherwise.
- **Nothing is replaced.** If the name is taken, the new file gets a number.
- **Who sees them:** whoever can see the folder.

The files go through the hub to your computer, so your node has to be
connected. On the computer it runs on, just copy files into the folder.

## Moving, renaming and deleting

*First, on the node's settings page: under the folder, **Move, rename and
delete its files from the hub's page**, then **Allow it**.*

- **Move:** tick the files or folders, choose where to, and press **Move**.
  Folders other people can see are marked **(others can see it)**.
- **New folder:** open the folder it should go in, then **New folder in …**
  under the list.
- **Rename:** press **Edit** beside a file, or open a folder, then
  **Rename or delete …**. A file keeps its ending, such as `.png`.
- **Delete:** tick them and press **Move them to the bin**.

A model's picture goes with it when you move, rename, delete or put back the
model. If two models share a picture, it stays with the one left behind.

Nothing is ever replaced: a moved file whose name is taken gets a number,
and you can't rename a file to a name that's in use.

**The bin** has a link under the files whenever there's something in it.
**Put back** returns a thing to where it was, with a number if its name has
been taken since. The bin is on your computer and
still takes up room there. Only the node's settings page can empty it, and
that's for good.

**Before you move something the world uses:**

- A gallery or page that names a file by its folder and name won't find it
  after a move or a rename.
- A file your node's settings use, such as a station's tracks, can't be
  moved until you change those settings.

## Titles, makers, descriptions and tags

Your node works out what each file is: its title, maker, licence,
description, where it's from and what was changed in it from a `CREDITS.md` beside it, or for a model from the file
itself, and tags from the names of the file and its folders. It sometimes
guesses badly.

- **To correct a file,** press **Edit** beside it, change what's wrong, and
  **Save**. Put commas between tags. **Undo all my changes to this file**
  goes back to what your node worked out.
- **To tag many at once,** tick files or whole folders, write the tags in the
  box under the list, and press **Add** or **Take off**. A folder means
  everything in it.
- **To describe many files, or a folder,** put a text file called `CREDITS.md`
  in the folder. Anything you leave out is simply not shown:

  ```
  Description: Gates for streets and gardens.

  | File | Work | Maker | Licence | Description | Changes |
  |---|---|---|---|---|---|
  | gate.glb | [Torii Gate](https://example.com/gate) | Julio C. | CC BY 4.0 | A red gate with dragons | Made 6 m tall |
  ```

  The `Description:` line, before the table, is about the whole folder. What
  you write with **Edit** counts before what's in this file.
- **To credit someone else's work properly,** give its maker, its licence with
  the version (**CC BY 4.0**), a link to where you found it, and what you
  changed. Creative Commons licences that begin with BY ask for all four.
  The licence is linked to its own page for you; for other licences, write a
  link in `CREDITS.md`, as for the work. If it's made from several works,
  link each of them under **Work**, and all are shown.
- **To be rid of a tag everywhere,** click it, then **Hide the tag … everywhere**. It's
  listed under **Hidden tags**, below your folders, if you want it back.

What you write is kept on your node and follows a file you move or rename.
The file itself isn't changed. Files from Dropbox can't be corrected yet.

## Who can see your files

Only you, until you share a folder. On the node's settings page, open
**Change who can see it** under the folder, and choose people by handle or
anyone signed in. Others see it only if the hub's admin also lets your node
share.

They also see each file's title, maker, licence, description, where it's
from and what was changed, and what's
said of the folders those files are in, so that the maker is credited wherever
the file is shown. Tags are for you alone. Don't write anything in a
description that you wouldn't tell the people you share the file with.

The hub sees the names, sizes and contents of what's in the folders you
show, and nothing else on your computer. It keeps copies of files that have
been opened, and of small ones, so they still open while your computer is
off.

**The hub's admin can hold back** a folder, a file or everything on your node
from others, for instance when its maker asks. **Your node** says so, with the
reason. You still see what's held back, and nothing on your computer changes.
A single file the admin blocks isn't opened for anyone, you included.

## If something's wrong

| What you see | What to do |
|---|---|
| **not connected** | Check that the computer is on and the node is running. You can still look through the list, and open the files the hub has a copy of |
| The settings page says **It needs a new token** | The hub no longer accepts your node's token, as when a newer one was made. Press **New token** on **Your node**, paste the token into the box on the settings page, and press **Save it and connect**. If **Your node** says it's suspended, ask the hub's admin |
| A file you added on your computer isn't there | Give it a minute, then load the page again. Hidden files and shortcuts are never shown |
| No boxes beside the files, or no place to add any | It isn't allowed for that folder, or the node isn't connected. The two are allowed separately |
| **Can't be opened** beside a file | It says why; often it's larger than the hub opens. It's still safe on your computer |
| **it's open in a program…** | Close the file on your computer and try again |
| The settings page won't open | It opens only on the computer the node runs on. If the browser isn't remembered, use `open-settings.html` in `node-data` |

**If you think someone else is using your account,** open the settings page
and press **Stop allowing it** for each folder. It takes effect at once,
whatever the hub says. Then secure the account you sign in with, and look in
the bin for anything you didn't delete.

**To leave,** press **Remove it** under **Its connection to the hub**. The
hub deletes everything it kept of your node; your own files stay as they
are.
