# Build: painting with textures

The eyedropper's third step (hub plan, "Painting models, and an eyedropper"; the
owner's idea, 2026-12-31): point at a surface, and paint its texture on something
else. Steps 1 and 2, its colour and its finish, are live.

Status: agreed 2026-12-31 (§8 as recommended). Step A live 2026-12-31; step B live
2027-01-01 (§9); step C on the test hub 2027-01-01 (§10); D not built.

## 1. What the paint keeps

Which texture, never the pixels the painter sees (the owner's, 2026-12-31): someone
at Low paints with the full one. It's one of:

- **a library picture**, by its name and number, as a room's floor and walls are kept;
- **a model's material**, by the model's sha256 and the material's place in its file.

It's kept as the coat is now, in the thing's `play.paint`, beside the colour and the
finish: a texture goes on in its own colours, or tinted by the colour in the gun: its
light and dark kept, in that colour, as a model's own pattern is when painted (only
multiplied, as first built, a dark leather stayed black in any colour).

## 2. Where the pictures come from

- **The library's** are there already: 22 of them (wood, tiles, brick, concrete, marble,
  cobbles, grating, carpet, plaster, planks, wallpaper), CC0, repeating, each with
  how many metres one copy covers. Colour only, 512 a side.
- **A model's:** the first time one is painted with, the hub takes that material's
  pictures (colour, bumps, roughness and metal) out of the full file, in its worker
  as it makes light copies, at up to 512, 1024 and 2048 a side. A viewer gets the
  size its Detail asks for, and none of the rest of the model. They're counted in
  the cache's limit, and go when the model does.
- With the full file read there, the eyedropper's finish can be checked against it
  too: now it's read from the copy the painter sees.

## 3. How it fits

Two things can go wrong, and they're separate:

- **The thing painted** has a layout made for its own picture. So a texture isn't put
  on by that layout: it's laid on from the thing's front, side and top, blended where
  they meet, and moves and turns with it. A brick is as big on a ball as on a wall.
  (On a copy of the same model, its own layout is used: it fits exactly.)
- **The texture** may be a sheet of cut-out pieces made for one model (a sofa's arms,
  back and feet side by side). Laid on anything else, it's a jumble. The hub can tell:
  a repeating one is laid over its model more than once.

How big it is comes from its model: how many metres of surface one copy covers there.
A wheel's choice makes it larger or smaller.

For a sheet that doesn't repeat, a **patch**: a square round the point clicked, no
larger than the piece it's in, its far edges blended into its near ones so that it
carries on (mirroring, as first planned, shows as butterfly shapes).
Good for leather, rust or fur; poor for anything with a pattern or words.

## 4. On the wheel

As built in A: **How it paints** has **Textures** (small pictures to pick from; in a
headset, a panel of their colours and names), **Texture size** (25% to 400%) and what the
eyedropper takes. The small ball in the gun's middle isn't built. Typed: `/paint ball with
wood 2`.

- **Eyedropper takes** gets a third choice: colour, finish and texture.
- **Textures:** the library's repeating ones and the last few used, as small pictures.
- **How it paints** gets the size, and drops the texture as it does the finish.
- The gun's middle shows the texture on a small ball before anything is painted.

## 5. Whose it is

- A texture carries its maker's credit and licence. Whatever wears one shows the credit
  with its own, and says it was taken from that model (CC BY asks for both).
- What may be copied: the library's models and pictures (CC0, public domain, CC BY),
  and one's own uploads. Not people's avatars, others' uploads, or a member's node's
  models, unless their owner lets others copy them. The eyedropper then takes the
  colour and finish, and says why not the texture.

## 6. What it costs to draw

Laying on from three sides reads each picture three times. So: at Low, the colour
picture alone, 512 a side; bumps and roughness from Medium; and at most eight
different textures painted on in one place, the ninth refused. To be measured on a
phone and the Quest before going live. (On the owner's PC, at four times the dots, no
difference could be measured, 2026-12-31; a phone and the Quest are still to be tried.)

## 7. Steps

| Step | What | For |
|---|---|---|
| A | The library's textures: on the wheel, or taken from a room's floor or wall | Seeing whether it's fun, at little risk: no new files, no licence questions |
| B | A model's repeating textures, taken out by the hub; credits | "Copy what I point at" |
| C | Patches, for the sheets that don't repeat | Most models |
| D | The same in Inspect, for builders, and in what's exported | Kept for good |

## 8. For the owner to decide

1. **Start with A?** Recommended: it settles the laying-on, the size and the speed.
2. **Patches (C), or refuse** what doesn't repeat? Recommended: patches, after B.
3. **Tinted by the gun's colour?** Recommended: its own colours when copied; choosing a
   colour after tints it, as the finish stays now.

## 9. Step B, as built (live 2027-01-01)

- **Which material:** the view sends the point clicked, in the model's own frame, and
  the hub finds the surface nearest it in the full file. So it works at Low, where what's
  drawn is a merged copy: twelve points on the Long Street gave the same answer from its
  Low copy as from its full file.
- **Whether it repeats:** at least a fifth of the surface is of pieces longer than one
  copy of the picture, across or up; where that's only one way, its edges must meet the
  other way. Of 418 pictured materials in our models, about 75 do (leather, cloth, walnut,
  plaster, road, bark, tiles); the rest wait for patches (C).
- **What's taken:** colour, bumps, and how rough and metal, up to 2048 a side, as JPEG, in
  `src/texture_cut.ts`; kept by `src/texture_cuts.ts` in `hub-textures` beside the
  database, 512 MB at most, the longest unwanted let go. Under a second each on the
  owner's PC, 2.4 to 3.7 on the public hub's server. Bumps and roughness are drawn from Medium up.
- **Its finish:** the texture's own as a whole, from the full file. A sheet's is still
  read from the copy the painter sees.
- **Whose:** the library's own, where the licence lets it be passed on, and one's own
  uploads. Others' uploads are refused: there's no way yet for an owner to allow it.
- **Credit:** in the panel of whatever wears it ("Painted with").
- **Not done:** textures that repeat mirrored count as sheets; the text views don't say
  the credit; exporting leaves painted textures out (D).
- **Cost:** with a box filling the view at four times the dots, about 0.1 ms a frame more
  on the owner's PC. A phone and the Quest are still to be tried.

## 10. Step C, patches, as built (on the test hub 2027-01-01)

- **Where:** a square of the picture, in the piece of the layout the point clicked is in,
  centred as near the point as fits. At most half a metre as it's seen, or 64 dots where
  that's wider; at least 32 dots, or it's refused as too small. The point is taken to the
  nearest 1/32 of the sheet, so clicks side by side mostly give the same patch.
- **How it carries on:** the last quarter of it, across and up, is blended into the first,
  and slow changes of light and dark are evened out. Bumps and roughness alike.
- **Kept** as `patch: [x, y, side]`, in 256ths of the sheet's longer side, beside `of` and
  `m` (space 1.75). Its credit says it's a part cut out and made to repeat.
- **How often it works:** of 14 points spread over each of eleven models, from half
  (paint gun, drinks cart) to all (rocket gate, gas station) gave a texture.
  Plain leather, wood and walls look whole; words and logos come out jumbled.
- **Time:** about half a second on the owner's PC.
- **Not done:** a skinned or moving model is read as it was made, so a limb that has
  moved may give another piece. Not tried on a phone or the Quest.
