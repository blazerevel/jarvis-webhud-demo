# The two fields: Maui and Sunol (v0.6)

The HUD offers exactly two fields, both in `public/fields.js`, as **true-size layouts** (`format: 'truesize'`):
every piece of both halves is listed with its real shape, size and turn, the way the approved lens map draws them
(Dec 17, `v4-true-size/export/layout_final.json` and `SPEC.md`).

| | MAUI | SUNOL |
|---|---|---|
| Venue | Maui Paintball, Olowalu: the speedball field | Sunol Paintball, Sunol CA: the turf speedball field |
| Size | 112 × 176 ft | 120 × 190 ft |
| Pieces | 56 (43 bunkers, the rest snake tubes) | 55 (42 bunkers, the rest snake tubes) |
| Made from | photo models of the field and video | your drone video |
| Measured on site? | **No** | **No** |
| `mapped` | `false` | `false` |

Checked against the photo models (Dec 17): Maui about 1.5 ft off at the median (4.5 ft at worst), Sunol about 2 ft
(7 ft at worst; one drone angle, halves made exact mirrors). Small bunkers are drawn a little bigger than they are. A
field that was re-set since the photos will differ. Because `mapped` is false, Jarvis says lanes and cover as
"Map says ...", exactly as in v0.5. The lens itself no longer shows `MAP NOT MEASURED` (the new design keeps the lens
clean); the start page still says `PHOTO MAP NOT MEASURED` under a field's button.

Two changes from `layout_final.json`, both on Sunol, so that the halves match and nothing overlaps:
- `snkCap9` (the snake-end bunker on our half) stood 9 ft from the mirror of its twin `snkCap0`: it is moved onto that
  mirror spot, (-45, 67.93), and the two heights (6.05 and 6.29 ft) are averaged to 6.17 ft.
- `snkTube4` (the snake across the 50) ran 2.5 ft into the tubes either side of it: it now runs from -7.5 to 7.5.

## Callout names

Worked out by `public/field.js` from the layout, the way players call:
- **Snake side** (x < -W/6): S1 nearest your base, S2, S3 ... up to the 50; **S50** the outermost piece on the 50.
- **Dorito side** (x > W/6): D1, D2 ... ; **D50**.
- **Middle**: **HOME** is the piece nearest your base; the rest go by shape, numbered from your base when a shape comes
  up more than once (MAYA 1, MAYA 2, TEMPLE 1 ...); a lone one is just its shape (CAN, TEMPLE, BIG BRICK). A dorito
  shape in the middle would be PYRAMID, so "dorito two" always means the dorito lane.
- **On the 50**: **CENTER** nearest the middle; others by shape (TEMPLE 50). When a shape comes up more than once there,
  the one clearly nearest the middle keeps "CAN 50" and the others take their side: CAN 50 S, CAN 50 D, TEMPLE 50 S.
- Snake tubes are cover for lines of sight, not spots.
- Theirs are the same names with "their": "their D2", "their MAYA 1".

How they are said: S2 "snake two", D50 "dorito fifty", MAYA 1 "maya one", CAN 50 D "can fifty dorito",
TEMPLE 50 S "temple fifty snake". Recognisers' spellings ("to", "won", "for", "d", "dee", "s") work as in v0.5.

### Maui (your half)

| Name | Shape | Piece at (x, y) ft | Said |
|---|---|---|---|
| HOME | brick | 0, 77.5 | `home` |
| S1 | maya | -37.5, 65 | `snake one` |
| D1 | can | 25, 65 | `dorito one` |
| MAYA 1 | maya | 0, 62.5 | `maya one` |
| D2 | dorito | 40, 60 | `dorito two` |
| MAYA 2 | maya | -17.5, 57.5 | `maya two` |
| D3 | dorito | 45, 47.5 | `dorito three` |
| S2 | maya | -44.86, 35 | `snake two` |
| TEMPLE | temple | -7.5, 35 | `temple` |
| CAN | can | 12.5, 35 | `can` |
| D4 | dorito | 47.5, 32.5 | `dorito four` |
| D5 | maya | 30, 27.5 | `dorito five` |
| S3 | temple | -46.44, 25 | `snake three` |
| D6 | dorito | 47.5, 20 | `dorito six` |
| BIG BRICK | gbrick | 0, 17.5 | `big brick` |
| S4 | can | -27.5, 15 | `snake four` |
| S5 | temple | -45.81, 13.06 | `snake five` |
| D7 | brick | 36.72, 7.5 | `dorito seven` |
| S50 | temple | -50.56, 0 | `snake fifty` |
| CAN 50 S | can | -20, 0 | `can fifty snake` |
| TEMPLE 50 | temple | -7.5, 0 | `temple fifty` |
| CENTER | temple | 2.5, 0 | `center` |
| CAN 50 | can | 15, 0 | `can fifty` |
| CAN 50 D | can | 25, 0 | `can fifty dorito` |
| D50 | temple | 47.5, 0 | `dorito fifty` |

<!-- names:maui -->
```
HOME · S1 · D1 · MAYA 1 · D2 · MAYA 2 · D3 · S2 · TEMPLE · CAN · D4 · D5 · S3 · D6 · BIG BRICK · S4 · S5 · D7 · S50 · CAN 50 S · TEMPLE 50 · CENTER · CAN 50 · CAN 50 D · D50 · BASE
```

### Sunol (your half)

| Name | Shape | Piece at (x, y) ft | Said |
|---|---|---|---|
| HOME | temple | 0, 82.5 | `home` |
| S1 | temple | -22.5, 70 | `snake one` |
| TEMPLE 1 | temple | 0, 70 | `temple one` |
| D1 | can | 22.5, 70 | `dorito one` |
| S2 | temple | -45, 67.93 | `snake two` |
| D2 | mdorito | 37.5, 65 | `dorito two` |
| D3 | mdorito | 50, 52.5 | `dorito three` |
| S3 | cake | -49.48, 50 | `snake three` |
| TEMPLE 2 | temple | -7.5, 50 | `temple two` |
| S4 | temple | -32.5, 37.5 | `snake four` |
| D4 | mdorito | 35, 37.5 | `dorito four` |
| S5 | temple | -50.43, 35 | `snake five` |
| D5 | can | 22.5, 30 | `dorito five` |
| D6 | temple | 45, 27.5 | `dorito six` |
| S6 | cake | -49.67, 22.5 | `snake six` |
| TEMPLE 3 | temple | 0, 20 | `temple three` |
| D7 | can | 32.5, 10 | `dorito seven` |
| S7 | cake | -49.67, 7.5 | `snake seven` |
| D8 | mdorito | 47.5, 7.5 | `dorito eight` |
| S50 | can | -32.5, 0 | `snake fifty` |
| TEMPLE 50 S | temple | -15, 0 | `temple fifty snake` |
| CENTER | can | 0, 0 | `center` |
| TEMPLE 50 D | temple | 15, 0 | `temple fifty dorito` |

<!-- names:sunol -->
```
HOME · S1 · TEMPLE 1 · D1 · S2 · D2 · D3 · S3 · TEMPLE 2 · S4 · D4 · S5 · D5 · D6 · S6 · TEMPLE 3 · D7 · S7 · D8 · S50 · TEMPLE 50 S · CENTER · TEMPLE 50 D · BASE
```

## Fixing a map on site

The field editor (`/editor?room=maui`, `public/layout.html` with `public/layoutedit.js`) opens and saves true-size
maps. It opens the room's saved map, or the field's own map when the room has none, and draws every piece at its real
size and turn (field.js footprints). Drag to move; turn by 15° or a quarter turn; add any true-size piece (dorito,
medium dorito, temple, tall temple, maya, brick, big brick, cake, can, tree, snake end, 10 ft snake tube); delete; name.
With **Mirror** on (the default) every edit is done to the twin on the other half too, and a piece dragged onto the 50
becomes one piece there. The callout names (the ones above) are shown under the bunkers and listed under the map.
Save checks the map with field.js `validateTS` first (at most 160 pieces, names of at most 12 capitals or digits, every
piece on the field) and refuses, in plain words, anything it would have to cut or move; the room keeps
`format: 'truesize'`, and the HUD uses a deliberately saved true-size edit over the field's own map.

An **old-format** (v0.5 template, walk or drone) map can no longer quietly replace a true-size one:
- the server refuses it (409) for a room whose map is true-size, and for a `maui` or `sunol` room that holds no
  deliberate replacement, unless the post says `replace: true`; it then marks the map `over: 'truesize'`;
- the editor and the walk page send `replace: true` only after a yes ("Replace the true-size map?");
- the HUD ignores an old-format map in the room or kept on the glasses unless it carries that mark, uses the field's
  true-size map and gives it to the room instead.

To change the built-in maps themselves, edit the piece in `public/fields.js` (or send the change to Claude) and run
`node tests/test_fields.js`; `node tests/test_editor_truesize.js` checks the editor.

## The two layouts as JSON

<!-- layout:maui -->
```json
{"format":"truesize","name":"Maui speedball · true-size lens map","width":112,"length":176,"pieces":[{"id":"tallPinkR","kind":"box","app":"brick","x":0,"y":77.5,"rot":0,"L":6,"W":3,"diam":0,"h":2.8},{"id":"edgeL_twin","kind":"tower","app":"maya","x":-37.5,"y":65,"rot":90,"L":4.8,"W":4.8,"diam":0,"h":5.2},{"id":"canFarR","kind":"cyl","app":"can","x":25,"y":65,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":5},{"id":"lowBlockR","kind":"tower","app":"maya","x":0,"y":62.5,"rot":90,"L":4.6,"W":4.6,"diam":0,"h":5},{"id":"doritoR4","kind":"dorito","app":"dorito","x":40,"y":60,"rot":0,"L":6,"W":5.2,"diam":0,"h":5},{"id":"blockR2","kind":"tower","app":"maya","x":-17.5,"y":57.5,"rot":90,"L":4.6,"W":4.6,"diam":0,"h":5},{"id":"doritoR3","kind":"dorito","app":"dorito","x":45,"y":47.5,"rot":0,"L":6,"W":5.2,"diam":0,"h":5},{"id":"snkR3","kind":"tube","app":"snake","x":-40,"y":41.25,"rot":0.1,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,47.5],"p2":[-40,35]},{"id":"bagSnR","kind":"tower","app":"maya","x":-44.86,"y":35,"rot":90,"L":3.8,"W":3.4,"diam":0,"h":2.8},{"id":"pinkCubeR","kind":"box","app":"temple","x":-7.5,"y":35,"rot":90,"L":3.9,"W":3.9,"diam":0,"h":4.3},{"id":"canR","kind":"cyl","app":"can","x":12.5,"y":35,"rot":0,"L":3.7,"W":3.7,"diam":3.7,"h":4},{"id":"doritoR2","kind":"dorito","app":"dorito","x":47.5,"y":32.5,"rot":0,"L":6,"W":5.2,"diam":0,"h":5},{"id":"snkR2","kind":"tube","app":"snake","x":-40,"y":30,"rot":1.1,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,35],"p2":[-40,25]},{"id":"barTombR","kind":"tower","app":"maya","x":30,"y":27.5,"rot":0,"L":4,"W":4,"diam":0,"h":5.9},{"id":"tombBackR","kind":"node","app":"temple","x":-46.44,"y":25,"rot":0,"L":7.5,"W":4.5,"diam":0,"h":3.4},{"id":"snkR1","kind":"tube","app":"snake","x":-40,"y":20,"rot":-1.5,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,25],"p2":[-40,15]},{"id":"doritoR1","kind":"dorito","app":"dorito","x":47.5,"y":20,"rot":0,"L":6,"W":5.2,"diam":0,"h":5},{"id":"bigBlockR","kind":"box","app":"gbrick","x":0,"y":17.5,"rot":0,"L":8.5,"W":5.4,"diam":0,"h":3.4},{"id":"canSnR","kind":"cyl","app":"can","x":-27.5,"y":15,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":4.4},{"id":"barTube4","kind":"tube","app":"snake","x":32.5,"y":15,"rot":-0.5,"L":4,"W":4,"diam":2.1,"h":2.1,"p1":[32.5,20],"p2":[32.5,10]},{"id":"snkNodeR","kind":"node","app":"temple","x":-45.81,"y":13.06,"rot":15,"L":7,"W":4.5,"diam":0,"h":4.1},{"id":"snkArmR","kind":"tube","app":"snake","x":-35,"y":10,"rot":50.8,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,15],"p2":[-30,5]},{"id":"barCubeR","kind":"box","app":"brick","x":36.72,"y":7.5,"rot":0,"L":4,"W":3.5,"diam":0,"h":3.5},{"id":"barTube3","kind":"tube","app":"snake","x":32.5,"y":5,"rot":1.6,"L":4,"W":4,"diam":2.1,"h":2.1,"p1":[32.5,10],"p2":[32.5,0]},{"id":"pinkBig50","kind":"box","app":"temple","x":-50.56,"y":0,"rot":180,"L":7,"W":6.5,"diam":0,"h":4.9},{"id":"snk50","kind":"tube","app":"snake","x":-30,"y":0,"rot":-0.6,"L":4,"W":4,"diam":3.4,"h":3.4,"p1":[-30,-5],"p2":[-30,5]},{"id":"canSn50","kind":"cyl","app":"can","x":-20,"y":0,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":4.5},{"id":"cubeMid50","kind":"box","app":"temple","x":-7.5,"y":0,"rot":180,"L":6.5,"W":6,"diam":0,"h":4.7},{"id":"smallCube50","kind":"box","app":"temple","x":2.5,"y":0,"rot":180,"L":3.8,"W":3.3,"diam":0,"h":3.8},{"id":"cube50","kind":"cyl","app":"can","x":15,"y":0,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":4.5},{"id":"can50","kind":"cyl","app":"can","x":25,"y":0,"rot":0,"L":3.5,"W":3.5,"diam":3.5,"h":3.9},{"id":"top50","kind":"box","app":"temple","x":47.5,"y":0,"rot":90,"L":5.5,"W":5.5,"diam":0,"h":4.2},{"id":"barTube2","kind":"tube","app":"snake","x":32.5,"y":-5,"rot":-2.2,"L":4,"W":4,"diam":2.1,"h":2.1,"p1":[32.5,-10],"p2":[32.5,0]},{"id":"barCubeL","kind":"box","app":"brick","x":36.72,"y":-7.5,"rot":180,"L":4,"W":3.5,"diam":0,"h":3.5},{"id":"snkArmL","kind":"tube","app":"snake","x":-35,"y":-10,"rot":-48,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,-15],"p2":[-30,-5]},{"id":"snkNodeL","kind":"node","app":"temple","x":-45.81,"y":-13.06,"rot":165,"L":7,"W":4.5,"diam":0,"h":4.1},{"id":"canSnL","kind":"cyl","app":"can","x":-27.5,"y":-15,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":4.4},{"id":"barTube1","kind":"tube","app":"snake","x":32.5,"y":-15,"rot":3.7,"L":4,"W":4,"diam":2.1,"h":2.1,"p1":[32.5,-20],"p2":[32.5,-10]},{"id":"bigBlockL","kind":"box","app":"gbrick","x":0,"y":-17.5,"rot":180,"L":8.5,"W":5.4,"diam":0,"h":3.4},{"id":"snkL3","kind":"tube","app":"snake","x":-40,"y":-20,"rot":0.5,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,-25],"p2":[-40,-15]},{"id":"doritoL1","kind":"dorito","app":"dorito","x":47.5,"y":-20,"rot":180,"L":6,"W":5.2,"diam":0,"h":5},{"id":"tombBackL","kind":"node","app":"temple","x":-46.44,"y":-25,"rot":180,"L":7.5,"W":4.5,"diam":0,"h":3.4},{"id":"barTombL","kind":"tower","app":"maya","x":30,"y":-27.5,"rot":180,"L":4,"W":4,"diam":0,"h":5.9},{"id":"snkL2","kind":"tube","app":"snake","x":-40,"y":-30,"rot":0.4,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,-35],"p2":[-40,-25]},{"id":"doritoL2","kind":"dorito","app":"dorito","x":47.5,"y":-32.5,"rot":180,"L":6,"W":5.2,"diam":0,"h":5},{"id":"bagSnL","kind":"tower","app":"maya","x":-44.86,"y":-35,"rot":90,"L":3.8,"W":3.4,"diam":0,"h":2.8},{"id":"pinkCubeL","kind":"box","app":"temple","x":-7.5,"y":-35,"rot":90,"L":3.9,"W":3.9,"diam":0,"h":4.3},{"id":"canL","kind":"cyl","app":"can","x":12.5,"y":-35,"rot":0,"L":3.7,"W":3.7,"diam":3.7,"h":4},{"id":"snkL1","kind":"tube","app":"snake","x":-40,"y":-41.25,"rot":1,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-40,-47.5],"p2":[-40,-35]},{"id":"doritoL3","kind":"dorito","app":"dorito","x":45,"y":-47.5,"rot":180,"L":6,"W":5.2,"diam":0,"h":5},{"id":"blockL2","kind":"tower","app":"maya","x":-17.5,"y":-57.5,"rot":90,"L":4.6,"W":4.6,"diam":0,"h":5},{"id":"doritoL4","kind":"dorito","app":"dorito","x":40,"y":-60,"rot":180,"L":6,"W":5.2,"diam":0,"h":5},{"id":"lowBlockL","kind":"tower","app":"maya","x":0,"y":-62.5,"rot":90,"L":4.6,"W":4.6,"diam":0,"h":5},{"id":"edgeL","kind":"tower","app":"maya","x":-37.5,"y":-65,"rot":90,"L":4.8,"W":4.8,"diam":0,"h":5.2},{"id":"lyingCanL","kind":"cyl","app":"can","x":25,"y":-65,"rot":0,"L":3.4,"W":3.4,"diam":3.4,"h":5},{"id":"tallPinkL","kind":"box","app":"brick","x":0,"y":-77.5,"rot":180,"L":6,"W":3,"diam":0,"h":2.8}]}
```

<!-- layout:sunol -->
```json
{"format":"truesize","name":"Sunol speedball · true-size lens map","width":120,"length":190,"pieces":[{"id":"towerR1","kind":"tower","app":"temple","x":0,"y":82.5,"rot":135,"L":3.82,"W":6.48,"diam":0,"h":4.03},{"id":"towerR4","kind":"tower","app":"temple","x":-22.5,"y":70,"rot":105,"L":6.23,"W":7.26,"diam":0,"h":6.11},{"id":"towerR2","kind":"tower","app":"temple","x":0,"y":70,"rot":15,"L":3.3,"W":5.69,"diam":0,"h":5.81},{"id":"canR1","kind":"cyl","app":"can","x":22.5,"y":70,"rot":0,"L":4,"W":4,"diam":4.36,"h":6.34},{"id":"snkCap9","kind":"tower","app":"temple","x":-45,"y":67.93,"rot":90,"L":4,"W":4,"diam":0,"h":6.17},{"id":"coneR4","kind":"pyr","app":"mdorito","x":37.5,"y":65,"rot":120,"L":7.79,"W":7.79,"diam":0,"h":9.63},{"id":"snkTube8","kind":"tube","app":"snake","x":-45,"y":55,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,62.5],"p2":[-45,47.5]},{"id":"coneR3","kind":"pyr","app":"mdorito","x":50,"y":52.5,"rot":120,"L":5.4,"W":5.4,"diam":0,"h":5.94},{"id":"snkCap8","kind":"tower","app":"cake","x":-49.48,"y":50,"rot":90,"L":4.2,"W":3,"diam":0,"h":3.23},{"id":"towerR3","kind":"tower","app":"temple","x":-7.5,"y":50,"rot":120,"L":3.29,"W":4.24,"diam":0,"h":6.11},{"id":"snkTube7","kind":"tube","app":"snake","x":-45,"y":41.25,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,47.5],"p2":[-45,35]},{"id":"towerR5","kind":"tower","app":"temple","x":-32.5,"y":37.5,"rot":30,"L":2.31,"W":5.15,"diam":0,"h":5.86},{"id":"coneR2","kind":"pyr","app":"mdorito","x":35,"y":37.5,"rot":120,"L":6.23,"W":6.23,"diam":0,"h":8.8},{"id":"snkCap7","kind":"tower","app":"temple","x":-50.43,"y":35,"rot":90,"L":4.2,"W":3,"diam":0,"h":7.6},{"id":"canR2","kind":"cyl","app":"can","x":22.5,"y":30,"rot":0,"L":4,"W":4,"diam":4.57,"h":6.49},{"id":"snkTube6","kind":"tube","app":"snake","x":-45,"y":28.75,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,35],"p2":[-45,22.5]},{"id":"blockTopR","kind":"box","app":"temple","x":45,"y":27.5,"rot":150,"L":3.87,"W":6,"diam":0,"h":7.52},{"id":"snkCap6","kind":"tower","app":"cake","x":-49.67,"y":22.5,"rot":90,"L":4.2,"W":3,"diam":0,"h":7.02},{"id":"starR","kind":"tower","app":"temple","x":0,"y":20,"rot":105,"L":4.43,"W":3.17,"diam":0,"h":8.82},{"id":"snkTube5","kind":"tube","app":"snake","x":-45,"y":15,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,22.5],"p2":[-45,7.5]},{"id":"canTopR","kind":"cyl","app":"can","x":32.5,"y":10,"rot":0,"L":4,"W":4,"diam":3.32,"h":5.29},{"id":"snkCap5","kind":"tower","app":"cake","x":-49.67,"y":7.5,"rot":90,"L":4.2,"W":3,"diam":0,"h":6.95},{"id":"armBR","kind":"tube","app":"brick","x":-3.75,"y":7.5,"rot":24,"L":4,"W":4,"diam":2,"h":2,"p1":[-5,2.5],"p2":[-2.5,12.5]},{"id":"armTR","kind":"tube","app":"brick","x":3.75,"y":7.5,"rot":-31.3,"L":4,"W":4,"diam":2,"h":2,"p1":[5,2.5],"p2":[2.5,12.5]},{"id":"coneR1","kind":"pyr","app":"mdorito","x":47.5,"y":7.5,"rot":135,"L":5.45,"W":5.45,"diam":0,"h":8.84},{"id":"snkTube4","kind":"tube","app":"snake","x":-45,"y":0,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,-7.5],"p2":[-45,7.5]},{"id":"can50","kind":"cyl","app":"can","x":-32.5,"y":0,"rot":0,"L":4,"W":4,"diam":3.5,"h":5.09},{"id":"starHub","kind":"box","app":"temple","x":-15,"y":0,"rot":90,"L":5.77,"W":9.6,"diam":0,"h":5.22},{"id":"starMid","kind":"cyl","app":"can","x":0,"y":0,"rot":0,"L":4,"W":4,"diam":2.88,"h":4.42},{"id":"starTop","kind":"box","app":"temple","x":15,"y":0,"rot":90,"L":5.77,"W":9.6,"diam":0,"h":5.22},{"id":"snkCap4","kind":"tower","app":"cake","x":-49.67,"y":-7.5,"rot":90,"L":4.2,"W":3,"diam":0,"h":6.95},{"id":"armBL","kind":"tube","app":"brick","x":-3.75,"y":-7.5,"rot":-30.7,"L":4,"W":4,"diam":2,"h":2,"p1":[-5,-2.5],"p2":[-2.5,-12.5]},{"id":"armTL","kind":"tube","app":"brick","x":3.75,"y":-7.5,"rot":19,"L":4,"W":4,"diam":2,"h":2,"p1":[5,-2.5],"p2":[2.5,-12.5]},{"id":"coneL1","kind":"pyr","app":"mdorito","x":47.5,"y":-7.5,"rot":45,"L":5.45,"W":5.45,"diam":0,"h":8.84},{"id":"canTopL","kind":"cyl","app":"can","x":32.5,"y":-10,"rot":0,"L":4,"W":4,"diam":3.32,"h":5.29},{"id":"snkTube3","kind":"tube","app":"snake","x":-45,"y":-15,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,-22.5],"p2":[-45,-7.5]},{"id":"starL","kind":"tower","app":"temple","x":0,"y":-20,"rot":75,"L":4.43,"W":3.17,"diam":0,"h":8.82},{"id":"snkCap3","kind":"tower","app":"cake","x":-49.67,"y":-22.5,"rot":90,"L":4.2,"W":3,"diam":0,"h":7.02},{"id":"blockTopL","kind":"box","app":"temple","x":45,"y":-27.5,"rot":30,"L":3.87,"W":6,"diam":0,"h":7.52},{"id":"snkTube2","kind":"tube","app":"snake","x":-45,"y":-28.75,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,-35],"p2":[-45,-22.5]},{"id":"canL2","kind":"cyl","app":"can","x":22.5,"y":-30,"rot":0,"L":4,"W":4,"diam":4.57,"h":6.49},{"id":"snkCap2","kind":"tower","app":"temple","x":-50.43,"y":-35,"rot":90,"L":4.2,"W":3,"diam":0,"h":7.6},{"id":"towerL5","kind":"tower","app":"temple","x":-32.5,"y":-37.5,"rot":150,"L":2.31,"W":5.15,"diam":0,"h":5.86},{"id":"coneL2","kind":"pyr","app":"mdorito","x":35,"y":-37.5,"rot":60,"L":6.23,"W":6.23,"diam":0,"h":8.8},{"id":"snkTube1","kind":"tube","app":"snake","x":-45,"y":-41.25,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,-47.5],"p2":[-45,-35]},{"id":"snkCap1","kind":"tower","app":"cake","x":-49.48,"y":-50,"rot":90,"L":4.2,"W":3,"diam":0,"h":3.23},{"id":"towerL3","kind":"tower","app":"temple","x":-7.5,"y":-50,"rot":60,"L":3.29,"W":4.24,"diam":0,"h":6.11},{"id":"coneL3","kind":"pyr","app":"mdorito","x":50,"y":-52.5,"rot":60,"L":5.4,"W":5.4,"diam":0,"h":5.94},{"id":"snkTube0","kind":"tube","app":"snake","x":-45,"y":-55,"rot":0,"L":4,"W":4,"diam":2.3,"h":2.3,"p1":[-45,-62.5],"p2":[-45,-47.5]},{"id":"coneL4","kind":"pyr","app":"mdorito","x":37.5,"y":-65,"rot":60,"L":7.79,"W":7.79,"diam":0,"h":9.63},{"id":"snkCap0","kind":"tower","app":"temple","x":-45,"y":-67.93,"rot":90,"L":4,"W":4,"diam":0,"h":6.17},{"id":"towerL4","kind":"tower","app":"temple","x":-22.5,"y":-70,"rot":75,"L":6.23,"W":7.26,"diam":0,"h":6.11},{"id":"towerL2","kind":"tower","app":"temple","x":0,"y":-70,"rot":165,"L":3.3,"W":5.69,"diam":0,"h":5.81},{"id":"canL1","kind":"cyl","app":"can","x":22.5,"y":-70,"rot":0,"L":4,"W":4,"diam":4.36,"h":6.34},{"id":"towerL1","kind":"tower","app":"temple","x":0,"y":-82.5,"rot":45,"L":3.82,"W":6.48,"diam":0,"h":4.03}]}
```

The v0.5 version of this page (the older estimate maps) is `docs/FIELDS-v0.5.md`.
