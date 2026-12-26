# Terms and rules, for hubs, boards and nodes

What the software comes with, so that someone running a hub, a board or a
node as a hobby needs no lawyer to start. Nobody who wrote this is a lawyer
either: it's a sensible starting point, not legal advice, and no lawyer has
reviewed it.

## What you get

| You run | What covers it |
|---|---|
| A **hub** | Standard terms and a privacy notice, at `/terms` and `/privacy` from the first start. People agree to them as they sign in |
| A **board** | [board-rules.txt](../templates/board-rules.txt), to show to new users. What it shows through a hub is under that hub's terms too |
| A **node** | The hub's terms: you answer for what you share from it |

**For a hub,** set who you are and where people can write to you, in
`hub.json`:

```json
"policy": { "operator": "Ana's Hub", "minimumAge": 16, "law": "Oregon, USA" },
"contact": { "abuse": "ana@example.org" }
```

Everything there may be left out: people then use the report form.

**For a board,** put your board's name and yours in the text and show it where
new users will see it, such as before the new user form.

## What they say

- **What someone brings stays theirs.** The hub may copy, convert and show it
  while it's there, and nothing more.
- **Bring only what you may use:** what you made, what its licence allows, or
  what its maker said yes to. The hub takes people's word for it.
- **Don't sell what isn't yours to sell.**
- **If something of yours is here, say so,** and it's looked at and taken down.
- **No promises:** free, as it is.

## What they ask of you

Not much. You needn't check licences or watch what people do. You do need to:

1. **Read reports,** and act on them. On a hub:

   ```sh
   sudo hubctl abuse reports        # the open ones
   sudo hubctl asset block HASH --reason "its maker asked"
   sudo hubctl abuse close ID --outcome "taken down"
   ```

   A file on someone's **node** is on their own computer: you can't delete it,
   only keep it off your hub. By steps, each easily undone:

   | Step | What it does |
   |---|---|
   | `hubctl asset block HASH` | Refuses that very file, from every node and to everyone |
   | `hubctl node hold NAME FOLDER` | Keeps a folder, or a file, to its owner. Use it when changed copies keep coming |
   | `hubctl node hold NAME` | **Probation:** the node stays connected, but nothing on it reaches anyone but its owner |
   | `hubctl suspend NAME` | Cuts the node off until you `resume` it |
   | `hubctl remove NAME`, `hubctl ban DID` | Off the hub for good |

   Give a `--reason`: the owner sees it. All but `remove` are on the admin page
   too (**Systems**, and **Block this file** on a report). A block knows a file by
   its exact contents, so a changed copy gets past it. What people already
   saved, no hub can take back.

   If you run a board, take down what's on the board itself, and report what's on
   a node to the hub's admin.

2. **Take a look when the report is about selling.** **Selling what isn't
   theirs to sell** is a kind of its own on the report form. It's where the
   real harm to a maker is, and where the real trouble for you would come from.
3. **Be careful with what you add yourself.** You can't say that someone else
   brought it. Things for everyone to use, such as a hub's library, are best
   kept to CC0, public domain, CC BY, and what you made.
4. **Turn away the few who keep doing it.**

**In the USA,** a site can be shielded from claims over what its users bring,
if it takes things down when told, turns away repeat infringers, and has
registered a contact (a "designated agent") with the Copyright Office. That
costs [$6, and lapses after three years](https://www.copyright.gov/dmca-directory/faq.html)
unless renewed. It's worth doing for a hub that strangers can join. Other
countries have their own rules.

## When to write your own

The standard texts are for a hobby. Get your own, from someone who knows the
law where you are, before you:

- run it as a company, or have people working for you;
- take money: memberships, advertising, a shop, or a share of what others sell;
- allow adult material, or people younger than the standard age;
- keep more about people than the software does.

On a hub, put yours in two HTML files (without `<html>` or `<body>`: the hub
puts its own page around them), and name them:

```json
"policy": { "termsFile": "/srv/hub/policy/terms.html", "privacyFile": "/srv/hub/policy/privacy.html" }
```

They're read each time, so a change shows at once.
