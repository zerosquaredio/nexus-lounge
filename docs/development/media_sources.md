# Media Sources: Where Free Art Comes From

Last updated: 2026-12-11 (§3, the library's list, added)

Places to find pictures, textures, 3D models, sounds and fonts that the
project, or a sysop, may remix. What matters is the licence of **each
item**, not the site: many sites mix licences, and the item's own page
says which applies. Check it every time, and keep its name, author and
link with what you make from it.

## 1. What can go into the project's own art

The project's art (`art/` in the hub's repo, the fork's own theme, test
models) is released under **CC BY 4.0**, so anyone may reuse it. A source
can go into it only if its licence lets a remix be released that way:

| Licence of the source | Into our CC BY art? | What we owe |
|---|---|---|
| **CC0**, or public domain | Yes | Nothing, but credit anyway |
| **CC BY** (any version) | Yes | Credit the author, link the licence, say what we changed |
| **CC BY-SA** | No: a remix must stay BY-SA. Use it only in something released under BY-SA itself | Credit, and the same licence |
| **Any NC** (non-commercial) or **ND** (no derivatives) | No | — |
| **A site's own licence** (Pixabay, Unsplash, Pexels) | No, as far as we can tell: they allow modifying, but grant no right to release a remix under another licence, and only their full terms are binding | Fine for inspiration and colour schemes, and for a sysop's own board art |
| **No licence stated** | No: all rights reserved | — |

Not copyrightable, so free to use whatever the source: a **colour
scheme**, a **style** or genre (synthwave's grid and sun), an **idea**.
The first synthwave screen took its palette from a Pixabay image and
drew everything itself.

**AI-generated images** (decided 2026-11-27): treated as free to use,
since in the US a purely AI-generated image gets no copyright, which
needs a human author. With three cautions: the creator's word is what
says it is AI-generated (any hand-editing would be theirs); the site's
own terms still bind whoever downloads it (Pixabay's grant no right to
relicense, a small risk we accept); and an AI image can resemble
someone's work or a real person, so look first. Credit the source all
the same. Our own changes to one (drawn parts, hand finishing) are ours,
and released under CC BY with the rest. The first: the main menu's
figure, from BrianPenny's image on Pixabay (7499159).

**AI-generated 3D models** (decided 2026-12-11): the same as images,
for the same reason (no human author, no copyright), with the same
cautions and two more. **The service's terms bind whoever downloads,**
and they differ by service and plan: Meshy's community models are CC0
by its terms; Tripo's gallery mixes free makers' models (public, all
rights waived) with paid makers' (personal, non-commercial only), §3.1.
**What went in:** many are made from an uploaded picture, so a model
of someone's character, product or brand copies their design however
it was made; skip those. A model a person has worked over by hand
(retopologised, repainted) has their work in it: treat it as theirs.
Keep any mark that says it's AI-made (Tripo's terms forbid removing
one), and say so in its credit ("made with Tripo AI").

**The hub's library is stricter still.** The hub serves its library's
files to anyone at `/assets/<hash>`, and its starter content is in a
public repo, so a look in it is passed on, not only used. So the
library takes **CC0, public domain and CC BY** (credited) only; a
licence that says "free in your game, but don't redistribute the
files" (Quaternius's own, Mixamo's, many itch.io packs') rules it out,
however generous otherwise. So does **ND** (we convert and trim every
model), **NC**, and **no licence at all** (a free download isn't a
licence: Cocos's Cyberpunk demo, below).

Never, whatever the licence: **logos and trademarks** (the Khronos and
Cesium logos inside some sample models, NASA's insignia), and **people's
faces** without a model release.

## 2. Sites

### Free for anything (CC0 or public domain)

| Site | What | Notes |
|---|---|---|
| [Openverse](https://openverse.org) | Search across many sites' openly licensed pictures and sounds | Filter by licence (CC0, public domain); check the item's own page |
| [Wikimedia Commons](https://commons.wikimedia.org) | Pictures, diagrams, sounds, video | Licence per file: many CC0 and public domain, many BY-SA |
| [Poly Haven](https://polyhaven.com) | HDR skies, textures, 3D models | All CC0 |
| [ambientCG](https://ambientcg.com) | Textures and materials | All CC0 |
| [Kenney](https://kenney.nl) | Game art: sprites, tiles, UI, low-poly 3D models | CC0 |
| [Quaternius](https://quaternius.com) | Low-poly 3D models, many animated | **Mixed, see §3:** its site's own licence (QAL, 2026-08-28) forbids passing the files on; its itch.io pages still mark the packs CC0 |
| [NASA Image and Video Library](https://images.nasa.gov) | Space photos and video | Generally not copyrighted; insignia and some third-party images excepted |
| [Smithsonian Open Access](https://www.si.edu/openaccess) | Museum pictures and 3D scans | Items marked CC0 |
| [The Met Open Access](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access) | Artworks | Items marked Open Access are CC0 |

### Free with credit (check each item)

| Site | What | Notes |
|---|---|---|
| [Sketchfab](https://sketchfab.com) | 3D models | Filter to downloadable, CC BY or CC0; many are BY-NC or BY-SA |
| [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) | 3D models made to test glTF | Licence per model in its `metadata.json`: CC0, CC BY, and some others (SCEA for the Duck); several carry logos |
| [OpenGameArt](https://opengameart.org) | Game art, sounds, music | Mixed: CC0, CC BY, BY-SA, GPL per item |
| [Freesound](https://freesound.org) | Sound effects | Per sound: CC0, CC BY, or BY-NC |
| [Free Music Archive](https://freemusicarchive.org) | Music | Per track; many NC |

### Inspiration only, for the project's own art

| Site | What | Notes |
|---|---|---|
| [Pixabay](https://pixabay.com) | Photos and illustrations, much cyberpunk and synthwave | Pixabay Content License: modify freely, no credit needed, but no grant to relicense |
| [Unsplash](https://unsplash.com), [Pexels](https://www.pexels.com) | Photos | Their own licences, as for Pixabay |

### ANSI and text art

| Site | What | Notes |
|---|---|---|
| [Roy/SAC's ANSI gallery](http://www.roysac.com/roy_ansishow.html) | Roy of Superior Art Creations' own ANSI and ASCII art, nearly all of it, with a zip of the lot | **Public domain:** he released all his own ASCIIs and ANSIs in 2006 ([his post](http://www.roysac.com/blog/2006/07/important-decision-made-regarding-my-text-art/)), free to download, change and use. He asks, as thanks, not as a condition, for his name and a link to his site: give both. Only his own art: other artists' work on the site, the TheDraw font collection and his tools come with no such terms |
| [16colo.rs](https://16colo.rs) | The ANSI art scene's archive | The art belongs to its artists: ask before using any |

### Themes and colour schemes

| Source | What | Notes |
|---|---|---|
| [Netrunner theme for Omarchy](https://github.com/Pierre-Aoki/omarchy-netrunner-theme) | A cyberpunk desktop theme: a crimson, yellow and turquoise palette on red-tinted black, mapped onto all 16 ANSI colour slots (`colors.toml`), generated backgrounds built from text (hex grids, corner brackets), and the Python generators that drew them | **MIT** for the palette, the generators and the six backgrounds numbered `1-` to `6-` (keep the copyright notice). Its `wallhaven-*` backgrounds are **not** covered: their artists are unknown. Good for a hub view (assets spec §3.6) and for text-made screens. Some of it is styled after the game Cyberpunk 2077 ("Breach Protocol"): take the general look, not the game's own screens or names |

### Fonts

| Source | Notes |
|---|---|
| [The Ultimate Oldschool PC Font Pack](https://int10h.org/oldschool-pc-fonts/) | CC BY-SA 4.0; the hub draws art with its IBM VGA font (credited on the art page). Drawing with a font doesn't make the picture BY-SA |

### Tools

| Tool | What | Notes |
|---|---|---|
| [Moebius](https://github.com/blocktronics/moebius) | A free, open-source editor for ANSI art in the 16 colours and the IBM PC character set | For finishing art by hand: tidying stray pixels after a conversion, as ANSI artists do |
| The project's own scripts (`art-drafts/scripts/`, not in git yet) | Picture to 16-colour ANSI with half-blocks, with cleaning and a limited palette; a figure on a drawn, shaded background; pieces drawn from code; a preview drawn by the hub's own renderer | What made the first theme art |
| [ANSI-Art](https://github.com/EtoDemerzel0427/ANSI-art) (Apache-2.0) | Pictures and GIFs to coloured text in a terminal | **Truecolour only** (24-bit, Unicode): BBS clients and the hub show 16 colours in the IBM PC character set, so its output doesn't carry over. Its plain ASCII mode (characters chosen by how dark they look) does |
| [image-to-ansi](https://dom111.github.io/image-to-ansi/) | In the browser: a picture to coloured half-blocks | Truecolour too, as above |
| [image-to-3d-character](https://github.com/MengTo/Skills/tree/main/agent-skills/game-development/image-to-3d-character) (MengTo's agent skills, MIT) | A pipeline for an original character, from an approved design to a rigged, animated figure for three.js: turnaround views first, a detailed master in Tripo (an AI image-to-3D service), rigged with an idle, then a browser copy; its `prepare.mjs` and `inspect.mjs` (glTF Transform, meshoptimizer) cut triangles while sparing the head and hands, and check joints, bind poses and animation | **To come back to** for our own figures, and for meshopt (H35): its scripts could join `hub/control/looks/tools/` (keep the MIT notice). Tripo and Seedream are paid outside services, used offline by us, never by the hub; check the plan's terms on who owns the output (a free plan's is reportedly public CC BY) |
| [model-procedural-3d-cars](https://github.com/MengTo/Skills/tree/main/agent-skills/game-development/model-procedural-3d-cars) (the same, MIT) | Cars built in three.js code from measured body sections: panels, wheel arches, lamps, steering, lighter versions for traffic | Only if vehicles come up (hover cars): its tables are Tideworks' own designs; the method is what's useful |
| [CITY_NET](https://github.com/over2take/CITY_NET) (over2take, **AGPL-3.0**) | A self-hosted 3D cyberpunk city for tabletop play; its `frontend/src/cityGen/` makes a city from bounds, options and a seed: layouts (BSP, Voronoi), lots ringing each block, zoning, landmarks, parks, rivers and bridges, overpasses, signs on building faces | **Its code: don't copy** (the hub is BSD-2-Clause; AGPL would bind it, and its users' right to the source). **The approach** is free to learn from for a generator of our own (a district of places, later). **What it makes** is ours to use: its PNG/WebM exports (a skyline or backdrop; mind the watermark it draws in) and a saved map's layout (its database), which a small converter of ours could turn into a `hubctl world apply` file furnished from the library. Not its own files: the seven sign SVGs, logo and fonts stay under its licence, so not in the library |
| [Cyber-City](https://github.com/EdoEdoEdo/Cyber-City) (Edoardo, an R3F portfolio game; "MIT License" in its README, no LICENSE file) | A side-on cyberpunk walkway in three.js: rain, neon signs and neon text, an LED wall, a hologram, posters, bloom and glitch | **Its code:** MIT by its README (keep a copy of that README with anything taken): its rain, LED wall, hologram and neon-text effects are worth reading for our own. **Its art: no.** Its models, posters, video and sounds came from Sketchfab, Poly Pizza, Quaternius and others with their credits lost (its README says so and offers removal), so they carry their makers' licences, not MIT. Where one can be traced (its `scifi_building_1.glb` may be Daniyal Malik's CC BY "Scifi Building 1" in §3.1's Sketchfab collection), fetch it from its source |

## 3. For the hub's library: what to add, over time

The library (build_looks_content.md decision 11, §§6 to 8) takes
models, and later textures, skies and sounds. What each source offers
it, as the item's own page said on the date in each heading: check
again when fetching, and keep the licence file (or a saved copy of the
page) beside what's made from it, as `hub/control/looks/` does.

**Status:** **in** (in the library); **next** (chosen or CC0 and suited, to add); **later** (kept in mind for some other use);
**credit** (CC BY: fine, with the author's name kept in the variant's
credit); **check** (looks usable, terms not yet read in full);
**no** (can't go in, and why).

### 3.1 Models: rooms, furniture, props (checked 2026-12-11)

| Source | Licence | What | Status |
|---|---|---|---|
| [Kenney](https://kenney.nl): Furniture, Nature, Food, Mini Characters, Cube Pets | CC0 | The starter library | **in** |
| [KayKit](https://kaylousberg.itch.io): Adventurers, Character Animations | CC0 ("please don't resell unmodified copies") | The starter figures | **in** |
| [KayKit City Builder Bits](https://kaylousberg.itch.io/city-builder-bits), [Space Base Bits](https://kaylousberg.itch.io/space-base-bits) | CC0 | Low-poly city and space-base pieces, the starter set's style | **next** |
| [Quaternius Downtown City MegaKit](https://quaternius.itch.io/downtown-city-megakit) (300+ modular city pieces), [Modular Sci-Fi MegaKit](https://quaternius.itch.io/modular-sci-fi-megakit) (270+), [Sci-Fi Essentials Kit](https://quaternius.itch.io/sci-fi-essentials-kit) | itch.io page: CC0. Quaternius's own site: its QAL (dated 2026-08-28), no redistribution, "not retroactive" | Exactly the city and sci-fi pieces we want | **check**: CC0 as itch.io gives it, if the page still says so when downloaded (save it); a licence granted can't be taken back. Ask Quaternius if unsure |
| [Industrial Cyberpunk 3D Tilepack](https://slipperhat.itch.io/industrial-cyberpunk-3d-tilepack) (slipperhat) | CC0 | 24 PBR tiles (OBJ; check for glTF) | **next** |
| [Frosty Cyberpunk Interior Asset Pack](https://rbduck.itch.io/cold-cyberpunk-asset-pack) (rubberduck) | CC0 | Low-poly cyberpunk interior pieces, pipes | **next** |
| [Low Poly City Assets](https://stealthix.itch.io/low-poly-city-assets) (Stealthix) | CC0 | Buildings, houses | **next** |
| [Retro radio 龍聲 · Prank Agency (Hong Kong 1996)](https://skfb.ly/pQVvy) (ARTEL_3D_STUDIO, Sketchfab) | CC BY 4.0 | A 1990s Hong Kong radio, 3,796 triangles, a 4,096 picture: Kowloon Walled City dressing | **in** (2026-12-13: the test board's gallery, a trial of a board serving a model) |
| [Sphere Bot](https://skfb.ly/QsWV) (3DHaupt, Sketchfab) | CC BY-**NC-SA** 4.0 | A metal ball that opens into a walker, 6k triangles, 5 clips | **in** (2026-12-15: the test board's gallery only, credited; NC keeps it out of our own art and the library) |
| [Future PC](https://skfb.ly/oUDUu) (BYVIKTOR), [Sci-fi Computer](https://skfb.ly/6CPLM) (Tuuttipingu), [Sci-fi Terminal](https://skfb.ly/oDJur) (Tronin Dmitry), [Old retro-futuristic spaceship computer](https://skfb.ly/oAGIT) (Julius), [3D model of a retro futuristic computer](https://skfb.ly/pttHs) (meipal), [Cyberputer](https://skfb.ly/6RAr7) (LuddePudde), Sketchfab | CC BY 4.0 | Desk computers and a standing terminal, 2.6k to 81k triangles, each scaled to its real size | **in** (2026-12-15: the test board's gallery) |
| [Sci-fi Tablet](https://skfb.ly/osryn) (hirairmak, Sketchfab) | CC BY 4.0 | A rugged tablet, 12k triangles: stood on end, 22 cm, a deck worn at the hip | **prepared** (2026-12-15): its three *Cyberpunk: Edgerunners* logos painted out (colour, bump and shine maps) and its screen picture (possibly the show's art) replaced by our own; not in use yet |
| [Cyberdeck Computer (RPI DEV)](https://sketchfab.com/3d-models/cyberdeck-computer-rpi-dev-f462376de53e4bfe84a95bc31a004972) (Michael V, Sketchfab) | Sketchfab **Standard** | A cyberpunk desktop | **no**: its licence forbids making the file available standalone (§2.2(b), (h)) and is single-seat; the gallery and library do both |
| [Retro Sci-fi Computer Asset Pack](https://btl-games.itch.io/retro-sci-fi-computer-asset-pack) (BTL games) | Public domain ("all of my work is public domain") | 8 low-poly retro computers: a board's terminal | **next** |
| [Lab Assets](https://milkandbanana.itch.io/lab-assets), [Space Modular Buildings](https://wenrexa.itch.io/space-full-assets-pack), [SCI-FI SpaceShip](https://verzatiledev.itch.io/sci-fi-spaceship), [Spaceship Blocks](https://fertile-soil-productions.itch.io/spaceship-blocks-collection), [Free Sci-Fi Shipping Container](https://designersoup.itch.io/free-sci-fi-shipping-container-game-model) | CC0 (itch.io's licence field) | Sci-fi props and pieces | **check** each |
| [Neon town](https://opengameart.org/content/neon-town) (OpenGameArt) | CC0 | Low-poly neon city | **check** |
| [Cyber City](https://papptimus.itch.io/cyber-city), [HoverCars](https://papptimus.itch.io/hovercars) (papptimus) | CC BY 4.0 | Low-poly modular cyberpunk buildings and cars, pixel-art textures | **credit** |
| [Sketchfab: K3NMA's Cyberpunk collection](https://sketchfab.com/K3NMA/collections/cyberpunk-45b1756eb6ef413fb739f63041d1a4c9) | Per model: of 1,001, **760 downloadable CC BY**, none CC0; the rest NC, SA, ND, Sketchfab's Standard or Editorial, or not downloadable | Signs, neon, vending machines, consoles, street lamps, shop fronts, buildings; 310 of the CC BY ones under 15,000 faces | **credit**, one by one: skip fan art of others' work (a game's or a show's characters, logos, named products) whatever its upload licence says |
| [Poly Pizza](https://poly.pizza) | Per model: mostly CC BY, some CC0 (Google Poly's archive among them) | Low-poly everything | **credit** / **next**, per model |
| [Robotic Cat](https://sketchfab.com/3d-models/3fb895c3c5e04d67916213176611fbba) (thibsert, Sketchfab) | CC BY | A robot cat, 57k faces, 2 animations: the robot pets' cat | **in** (2026-12-13: test2's cat) |
| [Botdog](https://poly.pizza/m/1l7swaPrFcx) (Nikki Morin, Poly Pizza) | CC BY | A low-poly robot dog, see-through panels and wheel feet; not animated (a bob and waddle in code, or gliding) | **in** (2026-12-13: test2's dog) |
| [Catbot (rigged)](https://sketchfab.com/3d-models/35d1de79e6da46e6b79adacf4ccc280d) (gwim, Sketchfab) | CC BY | A rigged robot cat, 102k faces, 2 animations | **later**: kept in mind for something else |
| [Robocat](https://poly.pizza/m/d78wyEWCmTC) (Jordan Hill, Poly Pizza, from Google Poly) | CC BY | A cat piloting a mech suit | **later**: kept in mind |
| Robot dogs and cats not to use | — | Models of real products or characters (Unitree Go1, Spot, Aibo, K9, Hi-Fi Rush's 808, VOTOMS); [Inspection Hound](https://droneshotsbynb-byte.itch.io/inspection-hound-free-sample) (no licence stated: ask its author, it's ideal: 2,608 triangles, 7 clips); [Mechanical Wildlife](https://johnprod08.itch.io/mechanical-wildlife-free) (no redistribution) | **no** |
| [Doginx](https://tomate-salat.itch.io/doginx-assets) (Tomate Salat) | CC0 | A dog and a cat, low-poly, idle and walk | **check**: animated pets, not robots |
| [Poly Haven models](https://polyhaven.com/models) | CC0 | Realistic props | **check** for style and size |
| [Smithsonian Open Access](https://www.si.edu/openaccess) 3D | CC0 where marked | Museum scans | **check**: heavy; a statue for a garden |
| [Monogon / Max Parata's voxel packs](https://maxparata.itch.io/cyberpunkcity-monogon) (cyberpunk city, buildings, street, characters, cars) | CC BY-**ND** 4.0 | Hundreds of voxel cyberpunk pieces | **no**: no derivatives, and we convert and trim. Ask the author for an exception if wanted |
| [Low Poly Cyberpunk Pack](https://reodesuxz.itch.io/low-poly-cyberpunk-pack), [PSX Cyber Agent](https://isberg.itch.io/psx-cyber-agent), [GridForge starter](https://bbujjong.itch.io/gridforge-free-starter-4k-pbr-materials) | Their own: free to use, "do not redistribute" | — | **no**: no redistribution |
| [Cocos Cyberpunk demo](https://store.cocos.com/app/detail/4543) and its GitHub copies | None stated; free on the Cocos Store; Cocos's user agreement keeps its rights | A whole cyberpunk city | **no**: unlicensed. Ask Cocos in writing if ever wanted |
| [Meshy community models](https://www.meshy.ai/subcategory/cyberpunk) (AI-made; [outfits](https://www.meshy.ai/tags/cyberpunk-outfit) too) | **CC0 1.0** for 3D models published to its Community ([Terms of Use](https://www.meshy.ai/terms-of-use) §3.3, updated 2026-12-04); images uploaded with them are CC BY-**NC** 4.0, so leave those out. §3.7: no rights in third-party material a model contains | 15,000+ cyberpunk models, and outfits | **next**, one by one: skip any that copy someone's character, logo or product (Cyberpunk 2077's, a film's), as for Sketchfab. Downloads need a Meshy account (a subscription for some), so the owner fetches them; keep each model's page link. Our own generations on a paid plan would be ours |
| [Tripo gallery](https://studio.tripo3d.ai/3d-model-gallery/) (AI-made, 30M+ models) | By [its Terms](https://www.tripo3d.ai/terms) (updated 2026-11-13): a **free maker's** model is public and "anyone… may use, copy, modify, distribute or commercially exploit" it, without attribution (§5.2.1, a CC0-like waiver); a **paid maker's** public model is for other users' "personal, non-commercial purposes" only (§5.2.3). Its pages don't show which (signed out, at least). No removing its AI labels (§3.2) | Everything, of very mixed quality; many copy real products (a Ducati, a branded watch) or others' characters | **check**: only where a model can be shown to be a free maker's (ask Tripo how a downloader tells); skip brands and characters. Needs a Tripo account to download |

### 3.1b Stages for showing galleries (searched 2026-12-17)

**The owner's node, reorganised 2026-12-20** (the owner's): `glb_models/` gone; models by what they are: `avatars/` (`cyberpunk/` the VRM looks, `animations/` the .vrma clips, `quaternius/`, `revali/`), `objects/` (`computers/`, `robots/`, `displays/`), `rooms/` (`bedrooms/`), and `showcases/` (`stages/`: pedestals, podiums, pads, HoloProjector, the hover platform; `rooms/`: the two round galleries and the dome). A room is finished as it stands, the place itself the point; a showcase room is made to be filled (frames, plinths, plain walls, light on exhibits), what's shown in it the point. Each folder has its own CREDITS.md. Paths below are as they were when written. Also 2026-12-20, in `showcases/rooms/`: R-LAB's [Virtual Studio](https://skfb.ly/o8oL6) (a hall 11 by 30 m with hovering podiums, its materials made solid, 14.7 MB) and Shayan's [VR Store - Futuristic Stylized](https://skfb.ly/oQDEp) (a shop 22 by 13 m from the maker's own source file, with Poly Haven's CC0 brick and parquet, 2.8 MB); their pictures taken from above with the ceiling cut away in a copy for the picture alone. The Universal Animation Library (Quaternius) moved to `avatars/animations/quaternius/`. And in `objects/furniture/desks/`: PolyPhantom's [Lumen hologram Table](https://skfb.ly/pGBNo), a U-shaped hologram workstation 2.9 by 1.3 m, turned to face front, 7 MB. And in `avatars/worn/visors/` (worn items, hub plan's "Worn items": things fixed to a look's head): JohnThEchidna's [VR Visor - Concept](https://skfb.ly/MAzI), 21 cm across with its strap, no pictures, 0.6 MB; placed as a thing (standing on the floor, centred), to be fixed to a head once worn items are built. Then the same day `avatars/worn/` sorted by what each covers (the owner's): `eyewear/` (the VR Visor, moved; Viya27's [Futuristic VR Headset](https://skfb.ly/oxOtp), GAMICO's [VR Headset](https://skfb.ly/pH6An) turned to face front, Sebastian Webster's [Kinross Space Mining Neural Link Enhancer](https://skfb.ly/6SONW) goggles) and `masks/` (Matthew Hart's [Cyberpunk Stylized Mask](https://skfb.ly/oswvJ)); the three with straps given them as a part of their own and a look option, Strap, Off at first (`fit_model.ts --strap-behind`, `--strap-above`, new); their pictures taken in the viewer, which applies look options. The bug robot (`objects/robots/bugrobot-pixellabs-glb-3347.glb`) has no credit or picture, and at 46 MB is over the hub's 32 MB for a node's model.

Sketchfab's API (28 searches: pedestals, hologram projectors, podiums, showcases, showrooms; downloadable, CC BY or CC0): 538 found, **34 shortlisted** for the owner (sheet and list in `art-drafts/stages/`), all CC BY: single pedestals and projectors (Neon Showcase 1, Scifi Showcase Podium, Display Podium, a teleporter pad, hologram projectors, a holotable, 1k to 135k faces) and rooms (Virtual Studio, a neon showroom with hovering podiums; showroom and round galleries; Neo-Eden, a Mozilla Hubs gallery). Left out: a stage copying a game's (K/DA), a re-upload, a copy of another's concept, fan art. For a gallery shown in the world (H47, later): a stage under each model, or a room with several. Downloads need a Sketchfab account, so the owner fetches the ones picked.

### 3.1c Visors, VR headsets and headgear (searched 2026-12-17)

Sketchfab's API (30 searches: visors, VR headsets and goggles, AR and smart glasses, neural interfaces, cyberpunk masks; downloadable, CC BY or CC0): 487 found, **36 shortlisted** (sheet and list in `art-drafts/headgear/`), all CC BY, most under 10k faces: glowing smart glasses and visors, VR headsets and helmets, a neural link, glowing masks. Left out: brand products (DJI, Razer, Meta, Xreal, Naver, an Apple Vision Pro lookalike) and fan pieces (Cyberpunk 2077's Braindance headset, Cyclops' visor, Halo-based props). For worn items and jacking in (hub_development_plan.md, ideas). Downloads need a Sketchfab account, so the owner fetches the ones picked.

### 3.2 Figures and avatars

| Source | Licence | What | Status |
|---|---|---|---|
| KayKit Adventurers, Kenney Mini Characters | CC0 | The twelve offered figures | **in** |
| [Open Source Avatars](https://github.com/toxsam/open-source-avatars) (ToxSam's registry, 300+ VRM avatars) | Per collection (`projects.json`): 100Avatars and NeonGlitch86 listed CC0, others CC BY | VRM avatars; would need VRM read as glTF | **check**, with VRM support (H35) |
| [100Avatars](https://github.com/polygonalmind/100avatars) (Polygonal Mind) | Listed CC0 by the registry; check the repo's own licence | ~200 stylised avatars | **check** |
| [Mixamo](https://www.mixamo.com) | Adobe's: royalty-free in a project, no passing on the files | Characters and animations | **no**: no redistribution |
| **The search for themed people's looks** (2026-12-17, the owner's: cyberpunk, metaverse, Neuromancer; high quality; walking, running, sitting) | | Few free models are all four. Clips needn't come with a model: any VRM gets the hub's shared idle, walk, run and sit (Quaternius's CC0 Universal Animation Library, `looks/clips`), and a rigged humanoid can be made a VRM (`looks/tools/make_vrm.ts`). So the want is a good-looking rigged humanoid, CC0 or CC BY | |
| [Sketchfab](https://sketchfab.com): downloadable, rigged, CC BY or CC0 | Per model | The most themed humanoids. To check (pages unread: the site and its API gave 504s on 2026-12-17): [Cyberpunk man](https://sketchfab.com/3d-models/cyberpunk-man-da0af91a6f434e43bdb02f9f60e473c3) (puzanovanton2015, CC BY by search, low-poly, mechanical arm, Epic skeleton), [CyberPunk Character](https://sketchfab.com/3d-models/cyberpunk-character-bd161bb708a941f0b436c2e95eafc755) (AlekseiPresnaykov, CC BY), [Cyberpunk character](https://sketchfab.com/3d-models/cyberpunk-character-019f4b3fd3c74ed0bc6c8dbe9cd50d51) (4d_Bob, CC BY, posing rig only), [Cyber Guy v1](https://sketchfab.com/3d-models/cyber-guy-v1-9848c946680147b288ecc2e82615105d), [Sci-fi Character 02 male](https://sketchfab.com/3d-models/sci-fi-character-02-male-895cfdb6471f4b38bb66796426766044), [Robot No.1](https://sketchfab.com/3d-models/robot-no1-rigged-animated-9f8f0c6fc1ce4fc08e19ead884ee4b98) (CC BY, idle, walk, run, fly); NonCommercial, gallery only: Oscar Creativo's Character Cyberpunk, Zaeriel Haze's Cyberpunk Stylized Character | **Searched 2026-12-17** (the API: 18 theme searches, downloadable, rigged, CC BY or CC0): 350 found, none CC0 among the fitting ones; after leaving out fan art (FNAF, Sonic, Berserk, Metal Gear, Astro Boy, comics), re-uploads, copies of others' concepts, Ready Player Me avatars (Ready Player Me's own samples on Sketchfab are CC BY-NC-SA, the owner's reading, 2026-12-17: gallery only, as other NC models; people's own uploads made with it, though marked CC BY, are built from its parts, which an uploader can't license more widely than it does, so left out), creatures and props, **30 shortlisted** for the owner (sheet and list in `art-drafts/avatars/`). Most have one clip or none; the best for movement is [Neo Noir- Punk Vigilante](https://sketchfab.com/3d-models/neo-noir-punk-vigilante-e08b178ecddb4e47890142b10c90b3a5) (manoeldarochadeoliveira, 7k faces, 27 clips). **Fetched by the owner 2026-12-18 and prepared** (`fit_model.ts`, then the face bones' tracks left out of idle and jump, which had 98 and 71, over the hub's 64 a clip): idle, walk, run, jump and talk, pictures 1024 px, 5.8 MB, 99 bones (so no lighter copy for Low: the hub's copy folds to 74, over 64); on the owner's node in `glb_models/cyberpunk/` with its credit. It has no sit clips (a VRM made of it, `make_vrm.ts`, would take the shared ones, and its 41 shape keys could give faces). Also fetched 2026-12-18: [sci-fi_male_character](https://skfb.ly/6W6IC) (Ethanmr2, CC BY; the maker's source files, with normal and glow pictures, not Sketchfab's smaller copy): Unreal's mannequin skeleton, 32k triangles, ten clips of about 125 tracks (walks, sprints, crouches, a get-up; no idle) too many for the hub, so made a VRM taking the shared clips, its A-pose baked to a T-pose in Blender first (the arm bones turned level towards the next joint, then the pose applied as rest), 3.7 MB, 1.8 m. And [Hero_Unit001](https://skfb.ly/o6HMK) (Christian Rudorff, CC BY): a robot of 79 parts (79 draw calls), 34 bones, its own idle and walk kept (a shoot clip left out), pictures 4096 to 1024 px, 3.6 MB, 2 m; no run or sit (as a VRM it would take the shared ones). Both on the owner's node beside the Vigilante. **Remade the same day** once the hub took 256 tracks a clip and a VRM's own clips beside its shared ones (build_avatars.md, last section): the Vigilante and the Hero as VRMs keeping their own clips (the Vigilante's face tracks back) and taking the hub's sits (and the Hero its run), the Hero's arms raised to a T-pose by `looks/tools/pose_rest.ts`; options: the Vigilante's shades and bandana, the Hero's jets and shields. The plain .glb files on the node replaced by the .vrm. The owner liked only the Vigilante's own jump, so it keeps that alone and takes the hub's idle, walk, run and sits (2026-12-18). Also fetched 2026-12-18: [SCI-FI SuperSoldier - Game-ready [ANIMATED]](https://skfb.ly/oDNUy) (SihaGames, CC BY), made a VRM, then deleted the same day at the owner's word: its body is Mixamo's character "Ch44" (Mixamo's bone names and clip name; the uploader added the armour and cables), and Adobe's terms let Mixamo's characters be used within a project, not passed on as files, which a CC BY upload can't widen (as with Ready Player Me's parts, above). Models built on Mixamo's characters are passed over. Also 2026-12-18: [Astra Lumen II, a rigged companion android](https://skfb.ly/pHJu9) (XRProfXR, CC BY): one mesh of the maker's own on Reallusion's Character Creator skeleton (`CC_Base_*`, no finger bones), made a VRM at 1.7 m (was 3.3 m), its arms raised from an A-pose to a T-pose by `pose_rest.ts` (left in an A-pose, the hub lowering a VRM's arms from a T-pose put them inside the body), its one clip (`Idle02_F`, a 32-second idle) dropped (below), so all the hub's clips; 36.5k triangles, 1 part, its picture 2048 to 1024 px, 3.9 MB; on the owner's node. Its bones that move no mesh (the upper arms, forearms, thighs, face) have empty inverse bind matrices, so a rest pose can't be rebuilt from them. Its idle, `Idle02_F`, is a motion built into Reallusion's iClone and Character Creator, under Reallusion's Standard Content License: usable within a game or app, not passed on as a file (on Sketchfab, in an asset pack), so dropped (2026-12-18, the owner's word). Reallusion's stock motions, like Mixamo's, are passed over. Refused 2026-12-18: two of ART_LOLL's uploads marked CC BY, "Cyborg woman" (https://skfb.ly/oJH7V) and "Nemo - cyborg has a skeleton Blender." (https://skfb.ly/oJvVX), are characters taken from commercial games, by their files' own part and bone names (`wattson_*` from *Apex Legends*; a mesh named `Omen`, with hood, scar and cape bones, from *Valorant*), which an uploader can't license; not used, and ART_LOLL's uploads passed over. A download's node and bone names are read before it's prepared, for signs of a game's files. Also 2026-12-18: ["Robert", citizen of a future dystopia](https://skfb.ly/6WDyE) (Automatrio, CC BY; the maker's own, built in Blender on a Rigify rig): made a VRM at 1.8 m, its 703 bones cut to the 159 that move the mesh and stood in the T-pose it was bound in (it was saved posed, an arm raised) by `looks/tools/clean_rig.ts`, 55 humanoid bones with fingers; no clips of its own, so all the hub's; 27k triangles, 11 parts, pictures up to 4096 to 1024 px, 11 MB; on the owner's node. Its mouth stands open at rest (as made); it closes as the hub's clips play. An option: its beard on or off. Its jacket can't be an option: the body has no arms beneath it (the sleeves are the arms; the shirt is sleeveless over nothing). Also 2026-12-18: [Cyber Agent / Universal TYPE](https://skfb.ly/oGspS) (APO, CC BY): made in VRoid Studio (its `J_Bip_*` bones and `N00_000_00_*` materials), whose terms let a character made with it, preset parts too, be used and shared, commercially or not; the armour, tattoos, ears and decorations the maker's own. Already T-posed and bound as it stands, so only fitted (1.65 m, was 2) and made a VRM, its 12 hair chains given VRM springs with a head collider; options: its chest armour, and its shoulder armour (the plates with their knobs, two parts), each on or off over a finished bodysuit (its hand armour and a decoration part change too little to offer); no clips, so all the hub's; 46k triangles, 20 parts, 4.7 MB; its Low copy 10k triangles, 16 draw calls; on the owner's node. Also 2026-12-19: [Cyberpunk Assassin Girl Free Rigged](https://skfb.ly/oKvxE) (Ilya.Anchouz.Danilov, CC BY; the maker's own, a Rigify rig): its material made metal-roughness (it came specular-glossiness, which the hub refuses; `fit_model.ts` now does so for any); its 500 bones cut to the 88 that move the mesh, its fingers and thumbs partly on Rigify's finger controls (hung on the hands with `ORG-hand.L=DEF-hand.L`), stood in its bind pose (it was saved crouched, gun raised) and its arms raised to a T-pose; a VRM at 1.7 m; its one-second Blender clip (4 tracks) left out, so all the hub's clips; 18k triangles, 2 parts, 1.3 MB; an option: its gun (held in the right hand), on or off; on the owner's node. Also 2026-12-19: [Cyborg Oni/鬼械姫](https://skfb.ly/6WtA7) (Kai Xiang, CC BY; the maker's own, a Maya rig): its leg and back wings and boosters left out at the owner's word (`fit_model.ts --leave-out`), and the second sword stowed on them (`--leave-out-bone`); its two clips left out (a 7-second fly-in, landing, wing fold and sword draw, and a still pose: nothing the hub plays, nor a loop), so all the hub's; the sword it holds hung from the right wrist (it hung from the rig's root, reaching the hand only in its clip) and made an option, off by default; arms raised to a T-pose; four hair chains on VRM springs; a VRM at 1.8 m, 29k triangles, 8 parts, 8.3 MB; on the owner's node. Its clip could serve an emote (a one-off move on command), which the hub doesn't have. Also 2026-12-19: [zero cyber hunter](https://skfb.ly/6WMBN) (NORBERTO-3D, CC BY): checked first, its name suggesting a game's character, but it's the maker's own (a blue-haired woman in a bodysuit, the parts 3ds Max's default names), rigged with Mixamo's auto-rigger (which a maker may use on their own model); its one clip (`Take 001`, 3 seconds, likely a Mixamo motion) left out, so all the hub's; stood in its bind pose (saved aiming; its part scaled in centimetres unlike its skeleton, which `clean_rig.ts --bind-pose` now allows for) and its arms raised to a T-pose; its gun, which hung from no bone, hung from the right hand and made an option, off by default; a VRM at 1.7 m, 26k triangles, 11 parts, 4.7 MB; on the owner's node. Also 2026-12-19: [Dark Astronaut](https://skfb.ly/6QWKn) (Charles Cloutier, CC BY; the maker's own body and armour, `Corps` and `Armure`, on Mixamo's auto-rigger): no clips; fitted to 1.75 m (was 18), arms raised to a T-pose, a VRM; 64k triangles, 2 parts, 6.4 MB, its Low copy 9.5k triangles; on the owner's node. Passed over the same day: two Ready Player Me avatars ("Space Soldier Female", Jungle Jim, https://skfb.ly/oODIq; "sci fi soldier", LYNX4546, https://skfb.ly/ovWXO), their parts named `Wolf3D_*` (Ready Player Me's), whose parts an uploader can't put under CC BY. Also 2026-12-19: [Security Cyborg](https://skfb.ly/6G6wZ) (fletcherkinnear, CC BY; the maker's own, on Mixamo's auto-rigger): its one clip (`Take 001`, 3 seconds, likely a Mixamo motion) left out, so all the hub's; stood in its bind pose (saved holding its rifle) and arms raised to a T-pose; its rifle, already on the right hand, an option, off by default; a VRM at 1.88 m, 30k triangles, 12 parts, 10.8 MB; on the owner's node. Duane - Neon Demon (Dazariath, 2026-12-19; the hero of the maker's own game, so no rip): the glTF download's clip played as blades (its hips bound stretched), so the maker's FBX, which the owner fetched, went through Blender instead; his 40-second smoking clip turned out seated, so kept as his sit (the owner's wish was to keep it, and make it a keyed emote if it looked odd), the props hidden but while it plays; a smoking kit of the clip made a .vrma, the props to follow once things can be held; a VRM at 1.8 m, 3.3k triangles, 1.7 MB; on the owner's node. Cyberpunk: Break-dance Girl (CatBYTE Studio, 2026-12-19): a chibi figure on a Mixamo rig; her 58-second break-dance compilation left out as likely Mixamo's; the hub's moves tried first, as the owner asked, before copying the KayKit Knight's chibi clips, and they suit her (walk, run and sit looked right), so none copied; a VRM at 1.35 m, 7.1k triangles, 1.5 MB; on the owner's node. Stages (the owner's picks from art-drafts/stages/sketchfab-stages-20261217.md, 2026-12-19), in the node's new `stages` folder: Neon Showcase 1 (Rakshaan, R-LAB), its bottle and floor left out, a 2 m podium and its neon ring, 4k triangles, 2.1 MB. Scifi Showcase Podium (R-LAB): its pyramids and ground left out (17 MB as it came), the podium, ring gate and cables kept, 4 m tall, 73k triangles, 7.6 MB. Sci-fi Pedestal (J4747): a hovering disc with a glowing orb beneath, 3.45 m across and 0.6 m tall, nothing left out; no pictures, but 94k triangles (4.8 MB) of fine detail round its rim, which the hub had no tool to thin then (`fit_model.ts --thin`, 2026-12-20, now could). Display Podium (TheRealDigitalMaster): a stepped round podium, its top and a band glowing, 1.9 m across and 0.4 m tall, nothing left out, 8k triangles, 0.6 MB. Sci-Fi Platform / Teleporter Pad (DevPoly3D): an eight-sided pad with panels round its rim, 2.4 m across and 0.4 m tall, nothing left out, its 2048 px picture to 1024, 6k triangles, 0.9 MB. Stage pictures are taken from above, the preview turned down, so their tops show. LI Hover Platform 3D Object (Laticis): a round railed platform, 2.7 m across, its deck 0.8 m up over the lights beneath and its rail 1.1 m high, nothing left out; its six 8192 px pictures (280 MB) to 1024 px and JPEG (`fit_model.ts` now decodes so large a JPEG), 43k triangles, 4.4 MB. HoloProjector (xXGrowGuruXx): a round projector 2.1 m across, rings rising over it to 1.6 m; its four clips kept (rings spinning in a column, `idle`, the one the hub plays; then widening, hovering wide and folding back, `ComingHolo`, `ViewHolo`, `HoloEnd`, renamed `wake`, `awake` and `sleep` the same day, once things could wake as someone comes, build_looks_content.md §13); 4k triangles, 66 bones, 1.3 MB. Space Dome Showcase (dylanheyes): a small glass-walled dome room, 6.3 m across and 3.5 m tall, a raised floor 4 m across inside and a light in the ceiling, no doorway; its starry sky sphere left out; its faces turned inward (made to be seen from inside), so from outside its near walls vanished: drawn from both sides (`fit_model.ts --double-sided`, new), and its glass, exported as a cut-out with no alpha to cut, made see-through (`--see-through Glass=0.22`, new); 3.7k triangles, 1.8 MB. All eight stages done. Three more fetched 2026-12-20: Sci-Fi Pedestal (joe_carrot), a low round pedestal 2 m across, its 4096 px pictures to 1024 (5 MB for 1.1k triangles, all pictures); White round exhibition gallery (ChristyHsu), a plain white round hall made half its size (21.8 m across, walls 5 m), its white made light grey (`--colour`) as all of it washed out under the world's light, its ceiling one glowing panel, no doorway; VR Gallery round (baked) (Elin), 17 m across in metres as made, its light baked into its pictures, 12 frames of numbered stand-ins (for a gallery shown in the world to fill), its walls drawn from both sides, 8192 px pictures to 2048 (128 px a metre), 5 MB. Neither gallery has a doorway, as the dome hasn't. **Rooms** (the owner's, 2026-12-20), in the node's new `rooms/` folder by kind (`rooms/bedrooms/`): Neon Moon Bedroom (dylanheyes, CC BY), a cut-away bedroom (open on one side, a window wall), 2.9 million triangles as it came (its `.glb` and `.gltf` downloads alike, picture for picture: a Sketchfab `.glb` is the same as its folder packed in one file), 2.1 million of them its bed sheets: thinned by `fit_model.ts --thin MATERIAL=SHARE` (new, the simplifier the hub's lighter copies use, `cutdown.ts` `simplify`) to 294,000, the sheets to a tenth (at a twentieth their baked pictures showed dark specks, corners drawn onto the black between a picture's pieces), the carpet to a twentieth, the pillows to a fifth; made 0.45 of its size (5.4 by 4.6 m, ceiling 2.8 m); the picture plane outside its window left out (it reached below the floor, so the room would have stood 3.9 m up); its pictures held to 1536 px, as at 2048 they unpacked to 71 million pixels, over the hub's 64 million; 18 MB. Remade the same day for dark specks on the bed's thin sides: its baked pictures have pure-black gaps right against their pieces (no padding), which shrinking and the card's smaller copies bleed into the edges; `fit_model.ts --pad-pictures MATERIAL` (new) fills the gaps from the pieces' edges, 16 px out, before shrinking, on the sheets and pillows (16 MB). Tried first and not the cause: seams kept (`--thin-keep-seams`, new: LockBorder, no joining across seams) and a smaller error for the sheets (`--thin MATERIAL=SHARE:ERROR`, new); both kept as options. A few dark dotted lines remain: baked into the maker's own pictures. Also 2026-12-20, in `stages/` at first, moved the same day to `objects/displays/` at the owner's word (things to set out, not to stand a model on; HoloProjector stays a stage): Fred Drabble's [Hologram projector](https://skfb.ly/6SRY7) (a 0.8 m projector under a 1.6 m blue globe, 2.6 m in all; 2.6 MB); ap-school's "hologram_projector" (https://skfb.ly/pvYRO) is a copy of it (the same parts by name and Fred Drabble's own file id; its `.glb`'s details still name him as maker and his page as source; Sketchfab's 1024 px download of his, where his own has 4096 px), so passed over and its download deleted. AdityaDas5501's [Holographic Earth | Sci-Fi Grid Globe](https://skfb.ly/pPrJT) on its own (1 m) and in the projector in place of its globe (`hologram-projector-earth.glb`, the two glTF files merged at the JSON level by a scratch script: the Earth's scene under a holder placed and scaled to the old globe's centre and size, then the old globe left out with `--leave-out`), the beam's and the glass's glow made the Earth's green at their own brightness, the Earth tinted green (`--colour`: its picture is white and its green only a glow, which showed white under the world's light), and turning once every 30 s as its idle clip in both (`fit_model.ts --spin NODE=SECONDS`, new: a root of the scene wrapped in a node turning about the vertical round its middle). `fit_model.ts --px-per-metre` measured surfaces before scaling (so a model made smaller kept pictures too large; the bedroom's among them, held by its cap): fixed the same day. Downloads need a Sketchfab account, so the owner fetches the ones picked. Clips are renamed to the 3D view's (`idle`, `walk`, `run`, `sit`, `sit_down`, `stand_up`); Mixamo-rigged ones could take Mixamo's clips (Adobe's terms: in a character, not as files on their own) |
| [Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) | CC0 (its page, 2026-12-17) | 6 base bodies (male, female; three builds), 20 hairstyles, about 13k triangles, a humanoid rig made for its animation library | **check**: plain, not themed; a base to dress (save the page when downloading) |
| [Quaternius Cyberpunk Game Kit](https://quaternius.com/packs/cyberpunkgamekit.html) | CC0 (its page, 2026-12-17) | 71 low-poly models with an animated character, enemies and turrets; glTF | **check**: low-poly, a game kit's hero |
| [VRoid Hub](https://hub.vroid.com) | Each model's own conditions (avatar use, redistribution, changes, credit) | Many VRM avatars, cyberpunk among them, anime style | For a person's **own** look where its maker allows avatar use in other apps; **not** for the library unless redistribution is allowed |
| [Open Source Avatars](https://github.com/toxsam/open-source-avatars) collections, read 2026-12-17 | As above | 10 collections; none clearly cyberpunk (NeonGlitch86: pop-culture figures; VIPE Heroes: NFT heroes, one with a "Cyberpunk" face piece) | **no** for this theme |

### 3.3 Animation

| Source | Licence | Status |
|---|---|---|
| [KayKit Character Animations](https://kaylousberg.itch.io/kaykit-character-animations) | CC0 | **in** (merged into the KayKit figures) |
| [Quaternius Universal Animation Library](https://quaternius.com) | As Quaternius above | **check** |
| [CMU Graphics Lab Motion Capture](https://mocap.cs.cmu.edu) | Free; read its FAQ's own words before use (copies elsewhere carry other licences) | **check** |

### 3.4 Textures and skies

| Source | Licence | Status |
|---|---|---|
| [Poly Haven](https://polyhaven.com) (HDRI skies, textures) | CC0 | **next** (looks plan: skies) |
| [ambientCG](https://ambientcg.com) | CC0 | **next** (floors and walls) |
| [cgbookcase](https://www.cgbookcase.com) | CC0 | **next** |
| [ShareTextures](https://www.sharetextures.com) | Says CC0, its licence page "custom CC0 with restrictions" | **check** |
| [3dtextures.me](https://3dtextures.me) | Not confirmed | **check** |

### 3.5 Sound and music

| Source | Licence | Status |
|---|---|---|
| [Kenney's audio packs](https://kenney.nl/assets/category:Audio) | CC0 | **next** |
| [Freesound](https://freesound.org), [OpenGameArt](https://opengameart.org) | Per item: CC0 and CC BY fine; not NC | **next** / **credit**, per item |
| [Synthwave Music Pack](https://cristiano-leone-ost.itch.io/synthwave-music-pack) (Cristiano Leone) | Not stated on the page | **check** |
| [Sonniss GDC bundles](https://sonniss.com/gameaudiogdc) | Royalty-free in a project; the files not to be passed on alone, as reported | **no** for the library (fine inside a board's own game) |

## 4. When using one

1. Save the item's page address, author and licence as you download it.
2. Credit it where the result lives: in the SAUCE record of ANSI art (its
   author and group fields, and a comment), in an asset record's
   `credit` and `licence`, and in a list beside the files (as
   `test/fixtures/models/README.md` does for the test models).
3. Say what was changed ("converted to ANSI", "recoloured").
4. Keep logos out.
