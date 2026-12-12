# build_starter.py UNPACKED REPO: the hub's starter looks (build_looks_content.md
# step b) from the CC0 packs: hub/control/looks/library/ (files,
# library.json, licences) and hub/control/looks/figures/ (people's figures,
# figures.json). The KayKit figures are made first, with merge_anims.py
import json, os, shutil, subprocess, sys
here = os.path.dirname(__file__)
unpacked, repo = sys.argv[1:3]
lib = os.path.join(repo, 'hub', 'control', 'looks', 'library')
figs = os.path.join(repo, 'hub', 'control', 'looks', 'figures')
os.makedirs(lib, exist_ok=True); os.makedirs(figs, exist_ok=True)

PACKS = {
    'furniture': ('kenney_furniture-kit', 'Kenney, Furniture Kit', 'https://kenney.nl/assets/furniture-kit'),
    'nature': ('kenney_nature-kit', 'Kenney, Nature Kit', 'https://kenney.nl/assets/nature-kit'),
    'food': ('kenney_food-kit', 'Kenney, Food Kit', 'https://kenney.nl/assets/food-kit'),
    'pets': ('kenney_cube-pets_1.0', 'Kenney, Cube Pets', 'https://kenney.nl/assets/cube-pets'),
    'mini': ('kenney_mini-characters', 'Kenney, Mini Characters', 'https://kenney.nl/assets/mini-characters'),
}
CC0 = 'CC0-1.0'
CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/'

def find(pack, name):
    base = os.path.join(unpacked, PACKS[pack][0])
    for root, _, files in os.walk(base):
        if name + '.glb' in files and 'GLB' in root.upper() or (name + '.glb' in files and 'GLTF format' in root):
            return os.path.join(root, name + '.glb')
    raise SystemExit(f'{pack}: no {name}.glb')

# name: (about, suits, [(pack, file, words)])
NAMES = {
    'chair': ('a chair', ['seat'], [('furniture', 'chair', 'a plain wooden chair'), ('furniture', 'chairCushion', 'a wooden chair with a cushion'), ('furniture', 'chairRounded', 'a rounded wooden chair'), ('furniture', 'chairModernCushion', 'a modern chair with a grey cushion'), ('furniture', 'chairDesk', 'an office chair on wheels')]),
    'armchair': ('an armchair', ['seat'], [('furniture', 'loungeChair', 'a soft armchair'), ('furniture', 'loungeChairRelax', 'a reclining armchair'), ('furniture', 'loungeDesignChair', 'a modern lounge chair')]),
    'sofa': ('a sofa', ['seat'], [('furniture', 'loungeSofa', 'a two-seat sofa'), ('furniture', 'loungeSofaLong', 'a long sofa'), ('furniture', 'loungeDesignSofa', 'a modern sofa')]),
    'bench': ('a bench', ['seat'], [('furniture', 'bench', 'a wooden bench'), ('furniture', 'benchCushion', 'a cushioned bench')]),
    'stool': ('a stool', ['seat'], [('furniture', 'stoolBar', 'a round bar stool'), ('furniture', 'stoolBarSquare', 'a square bar stool')]),
    'stump': ('a tree stump', ['seat', 'decoration'], [('nature', 'stump_round', 'a round tree stump'), ('nature', 'log', 'a fallen log')]),
    'floor lamp': ('a floor lamp', ['light'], [('furniture', 'lampRoundFloor', 'a round floor lamp'), ('furniture', 'lampSquareFloor', 'a square floor lamp')]),
    'table lamp': ('a table lamp', ['light'], [('furniture', 'lampRoundTable', 'a round table lamp'), ('furniture', 'lampSquareTable', 'a square table lamp')]),
    'campfire': ('a campfire', ['light', 'decoration'], [('nature', 'campfire_stones', 'a campfire in a ring of stones'), ('nature', 'campfire_logs', 'a campfire of crossed logs')]),
    'table': ('a table', ['decoration'], [('furniture', 'table', 'a wooden table'), ('furniture', 'tableRound', 'a round table'), ('furniture', 'tableCloth', 'a table with a cloth'), ('furniture', 'tableCross', 'a trestle table')]),
    'coffee table': ('a coffee table', ['decoration'], [('furniture', 'tableCoffee', 'a low wooden coffee table'), ('furniture', 'tableCoffeeGlass', 'a glass coffee table'), ('furniture', 'tableCoffeeSquare', 'a square coffee table')]),
    'desk': ('a desk', ['decoration'], [('furniture', 'desk', 'a wooden desk'), ('furniture', 'deskCorner', 'a corner desk')]),
    'side table': ('a side table', ['decoration'], [('furniture', 'sideTable', 'a small side table'), ('furniture', 'sideTableDrawers', 'a side table with drawers')]),
    'bookcase': ('a bookcase', ['decoration'], [('furniture', 'bookcaseOpen', 'an open bookcase'), ('furniture', 'bookcaseClosed', 'a bookcase with a back'), ('furniture', 'bookcaseClosedWide', 'a wide bookcase')]),
    'plant': ('a plant', ['decoration'], [('furniture', 'pottedPlant', 'a potted plant'), ('furniture', 'plantSmall1', 'a small plant in a pot'), ('furniture', 'plantSmall2', 'a small leafy plant'), ('furniture', 'plantSmall3', 'a small round plant')]),
    'rug': ('a rug', ['decoration'], [('furniture', 'rugRectangle', 'a rectangular rug'), ('furniture', 'rugRound', 'a round rug'), ('furniture', 'rugSquare', 'a square rug'), ('furniture', 'rugDoormat', 'a doormat')]),
    'box': ('a box', ['decoration'], [('furniture', 'cardboardBoxClosed', 'a closed cardboard box'), ('furniture', 'cardboardBoxOpen', 'an open cardboard box')]),
    'television': ('a television', ['decoration'], [('furniture', 'televisionVintage', 'an old television'), ('furniture', 'televisionModern', 'a flat television')]),
    'radio': ('a radio', ['decoration'], [('furniture', 'radio', 'an old radio')]),
    'teddy bear': ('a teddy bear', ['decoration'], [('furniture', 'bear', 'a brown teddy bear')]),
    'coat rack': ('a coat rack', ['decoration'], [('furniture', 'coatRackStanding', 'a standing coat rack')]),
    'bin': ('a bin', ['decoration'], [('furniture', 'trashcan', 'a metal bin')]),
    'tree': ('a tree', ['decoration'], [('nature', 'tree_oak', 'a leafy oak'), ('nature', 'tree_default', 'a round tree'), ('nature', 'tree_pineTallA', 'a tall pine'), ('nature', 'tree_palm', 'a palm tree'), ('nature', 'tree_oak_fall', 'an oak in autumn')]),
    'bush': ('a bush', ['decoration'], [('nature', 'plant_bush', 'a bush'), ('nature', 'plant_bushLarge', 'a large bush')]),
    'rock': ('a rock', ['decoration'], [('nature', 'rock_largeA', 'a large rock'), ('nature', 'rock_smallA', 'a small rock'), ('nature', 'stone_tallA', 'a standing stone')]),
    'flowers': ('flowers', ['decoration'], [('nature', 'flower_redA', 'red flowers'), ('nature', 'flower_yellowA', 'yellow flowers'), ('nature', 'flower_purpleA', 'purple flowers')]),
    'mushroom': ('a mushroom', ['decoration'], [('nature', 'mushroom_red', 'a red toadstool'), ('nature', 'mushroom_tanGroup', 'a cluster of mushrooms')]),
    'statue': ('a statue', ['decoration'], [('nature', 'statue_head', 'a great stone head'), ('nature', 'statue_column', 'a stone column'), ('nature', 'statue_obelisk', 'an obelisk')]),
    'tent': ('a tent', ['decoration'], [('nature', 'tent_smallOpen', 'a small open tent')]),
    'fence': ('a fence', ['decoration'], [('nature', 'fence_simple', 'a wooden fence')]),
    'apple': ('an apple', ['decoration'], [('food', 'apple', 'a red apple')]),
    'loaf': ('a loaf', ['decoration'], [('food', 'loaf', 'a loaf of bread'), ('food', 'loaf-baguette', 'a baguette')]),
    'cake': ('a cake', ['decoration'], [('food', 'cake-birthday', 'a birthday cake'), ('food', 'cupcake', 'a cupcake')]),
    'cup': ('a cup', ['decoration'], [('food', 'cup-coffee', 'a cup of coffee'), ('food', 'mug', 'a mug')]),
    'pizza': ('a pizza', ['decoration'], [('food', 'pizza', 'a pizza')]),
    'donut': ('a donut', ['decoration'], [('food', 'donut-sprinkles', 'a donut with sprinkles')]),
    'watermelon': ('a watermelon', ['decoration'], [('food', 'watermelon', 'a watermelon')]),
    'pet': ('a pet', ['decoration'], [('pets', 'animal-dog', 'a dog'), ('pets', 'animal-cat', 'a cat'), ('pets', 'animal-bunny', 'a rabbit'), ('pets', 'animal-fox', 'a fox'), ('pets', 'animal-penguin', 'a penguin'), ('pets', 'animal-panda', 'a panda'), ('pets', 'animal-pig', 'a pig'), ('pets', 'animal-cow', 'a cow'), ('pets', 'animal-chick', 'a chick'), ('pets', 'animal-parrot', 'a parrot')]),
}

def srgb(c):
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055

def colour(path):
    sys.path.insert(0, here)
    from merge_anims import read
    j, _ = read(path)
    for m in j.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        if 'baseColorTexture' in pbr:
            continue
        f = pbr.get('baseColorFactor')
        if f:
            return '#' + ''.join(f'{round(srgb(x) * 255):02x}' for x in f[:3])
    return None

def place(pack, name, out):
    src = find(pack, name)
    subprocess.run([sys.executable, os.path.join(here, 'embed.py'), src, out], check=True)

names = []
for key, (about, suits, variants) in NAMES.items():
    entry = {'name': key, 'about': about, 'suits': suits, 'variants': []}
    for i, (pack, file, words) in enumerate(variants, 1):
        fn = f"{key.replace(' ', '-')}-{i}.glb"
        place(pack, file, os.path.join(lib, fn))
        v = {'file': fn, 'words': words, 'credit': {'text': PACKS[pack][1], 'url': PACKS[pack][2], 'licence': CC0, 'licenceUrl': CC0_URL}}
        c = colour(os.path.join(lib, fn))
        if c: v['colour'] = c
        # its picture for the 2D map, where render_icons.py has made it
        if os.path.exists(os.path.join(lib, 'icons', fn[:-4] + '.png')): v['icon'] = 'icons/' + fn[:-4] + '.png'
        entry['variants'].append(v)
    names.append(entry)
json.dump({'about': 'The hub\'s starter library (build_looks_content.md step b): made by build_starter.py from CC0 packs by Kenney; import with hubctl library import.', 'names': names}, open(os.path.join(lib, 'library.json'), 'w', encoding='utf-8'), indent=2)
for pack in ('furniture', 'nature', 'food', 'pets'):
    shutil.copy(os.path.join(unpacked, PACKS[pack][0], 'License.txt'), os.path.join(lib, f'LICENSE-{PACKS[pack][0]}.txt'))

# people's figures: KayKit's (made by merge_anims.py, already in figures/) and Kenney's mini characters
K = 'idle=idle,walk=walk,sprint=run,jump=jump,sit=sit,pick-up=pickup,interact-right=interact,emote-yes=yes,emote-no=no,holding-right=holding,holding-right-shoot=use,wheelchair-sit=wheelchair-sit,wheelchair-move-forward=wheelchair-forward,wheelchair-move-back=wheelchair-back,wheelchair-look-left=wheelchair-left,wheelchair-look-right=wheelchair-right'
MINI = [('character-female-a', 'Ada'), ('character-female-b', 'Bea'), ('character-female-c', 'Cleo'), ('character-male-a', 'Abe'), ('character-male-b', 'Ben'), ('character-male-c', 'Cal')]
figures = [{'file': f'{n}.glb', 'title': t, 'credit': {'text': 'Kay Lousberg, KayKit Adventurers and Character Animations', 'url': 'https://kaylousberg.itch.io/kaykit-adventurers', 'licence': CC0, 'licenceUrl': CC0_URL}}
           for n, t in [('knight', 'Knight'), ('mage', 'Mage'), ('ranger', 'Ranger'), ('rogue', 'Rogue'), ('barbarian', 'Barbarian'), ('rogue-hooded', 'Hooded rogue')]]
for name, title in MINI:
    tmp = os.path.join(figs, name + '.tmp.glb')
    place('mini', name, tmp)
    subprocess.run([sys.executable, os.path.join(here, 'keep_anims.py'), tmp, os.path.join(figs, name.replace('character-', '') + '.glb'), K], check=True)
    os.remove(tmp)
    figures.append({'file': name.replace('character-', '') + '.glb', 'title': title, 'credit': {'text': 'Kenney, Mini Characters', 'url': PACKS['mini'][2], 'licence': CC0, 'licenceUrl': CC0_URL}})
for fig in figures:
    if os.path.exists(os.path.join(figs, 'icons', fig['file'][:-4] + '.png')): fig['icon'] = 'icons/' + fig['file'][:-4] + '.png'
json.dump({'about': 'People\'s figures, offered with hubctl look offer: KayKit\'s with animations merged in by merge_anims.py, Kenney\'s trimmed to 16 by keep_anims.py.', 'figures': figures}, open(os.path.join(figs, 'figures.json'), 'w', encoding='utf-8'), indent=2)
shutil.copy(os.path.join(unpacked, PACKS['mini'][0], 'License.txt'), os.path.join(figs, 'LICENSE-kenney_mini-characters.txt'))
print(f"{sum(len(n['variants']) for n in names)} variants in {len(names)} names; {len(figures)} figures")
