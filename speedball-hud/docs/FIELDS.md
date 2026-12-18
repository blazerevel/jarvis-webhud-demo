# The two fields (v0.6)

Both maps come from the lens UI export of 17 December 2026 (`layout_final.json`), built from photo models of each field.
**Neither field has been measured on site.** Every piece has its true size, rotation and height; both halves are exact
mirror images (each pair across the 50 averaged), everything sits on a 2.5 ft grid and no two pieces overlap.

| Field | Size (ft) | Pieces drawn | Accuracy against the photo models |
|---|---|---|---|
| Maui (Olowalu) | 112 x 176 | 54 | median 1.5 ft off, 4.5 ft at worst |
| Sunol | 120 x 190 | 55 | median 2 ft off, about 7 ft at worst |

How the export became `public/fields.js` (`coord/tools/convert_layout_final.py`):

- Coordinates: across (u) is x, x+ the dorito side; along (v) is y, y+ toward our base; 0, 0 is the middle of the 50.
- `fields.js` keeps our half and `field.js` mirrors it. Pieces on the 50 are `mid`. A piece with no twin is `solo`:
  at Sunol the snake's two end caps (ours at -37.5, 62.5 and theirs at -45, -67.9), both called SC.
- Snakes: each straight tube is one snake piece (length, thickness, direction). At Maui the dorito-side bar (two tubes
  on each half) is one straight BAR per half. The 50 snake is trimmed where the next snake piece starts.
- Shapes: doritos and cones are triangles, Maui's mayas and Sunol's temple towers are trapezoids, boxes and cakes are
  rectangles, cans are circles, Maui's snake knuckles are rounded rectangles. The lens draws doritos and trapezoids
  wide side down on both halves.
- Names: S1, S2 ... up the snake from our base, S50 on the 50; D1, D2 ... up the dorito side, D50 nearest the 50.
  Labels: HOME (in front of the base), CENTER, SC (the snake's back end), D50 and BAR at Maui, CENTER S, CENTER D,
  50 CAN and KNUCKLE 1 to 4 at Sunol. Everything else by type, numbered from our base (CAN 1 is the can nearest it).
- Usual breakout bunkers (faint outlines at the start of a point, the most likely first):
  Maui S1, D1, D2, HOME, SC; Sunol S1, D1, D2, HOME, KNUCKLE 1. Change them in `fields.js`.

## Maui

| # | Callout | Spoken | Piece | x, y (ft) | Size (ft) | Height (ft) |
|---|---|---|---|---|---|---|
| 1 | HOME | home | Brick | 0, 77.5 | 6 x 3 | 2.8 |
| 2 | SC | snake corner | Maya | -37.5, 65 | 4.8 x 4.8 | 5.2 |
| 3 | CAN 1 | can one | Can | 25, 65 | r 1.7 | 5 |
| 4 | MAYA 1 | maya one | Maya | 0, 62.5 | 4.6 x 4.6 | 5 |
| 5 | D1 | dorito one | Small dorito | 40, 60 | 6 x 5.2 | 5 |
| 6 | MAYA 2 | maya two | Maya | -17.5, 57.5 | 4.6 x 4.6 | 5 |
| 7 | D2 | dorito two | Small dorito | 45, 47.5 | 6 x 5.2 | 5 |
| 8 | S1 | snake one | Snake beam | -40, 41.2 | 12.5 x 2.3 | 2.3 |
| 9 | MAYA 3 | maya three | Maya | -44.9, 35 | 3.8 x 3.4 | 2.8 |
| 10 | TEMPLE 1 | temple one | Temple | -7.5, 35 | 3.9 x 3.9 | 4.3 |
| 11 | CAN 2 | can two | Can | 12.5, 35 | r 1.85 | 4 |
| 12 | D3 | dorito three | Small dorito | 47.5, 32.5 | 6 x 5.2 | 5 |
| 13 | S2 | snake two | Snake beam | -40, 30 | 10 x 2.3 | 2.3 |
| 14 | MAYA 4 | maya four | Maya | 30, 27.5 | 4 x 4 | 5.9 |
| 15 | KNUCKLE 1 | knuckle one | Knuckle | -46.4, 25 | 7.5 x 4.5 | 3.4 |
| 16 | S3 | snake three | Snake beam | -40, 20 | 10 x 2.3 | 2.3 |
| 17 | D4 | dorito four | Small dorito | 47.5, 20 | 6 x 5.2 | 5 |
| 18 | BIG BRICK | big brick | Giant brick | 0, 17.5 | 8.5 x 5.4 | 3.4 |
| 19 | CAN 3 | can three | Can | -27.5, 15 | r 1.7 | 4.4 |
| 20 | KNUCKLE 2 | knuckle two | Knuckle | -45.8, 13.1 | 7 x 4.5 | 4.1 |
| 21 | S4 | snake four | Snake beam | -35, 10 | 14.1 x 2.3 | 2.3 |
| 22 | BAR | bar | Snake beam | 32.5, 10 | 20 x 2.1 | 2.1 |
| 23 | BRICK | brick | Brick | 36.7, 7.5 | 4 x 3.5 | 3.5 |
| 24 | TEMPLE 2 | temple two | Temple, on the 50 | -50.6, 0 | 7 x 6.5 | 4.9 |
| 25 | S50 | snake fifty | Snake beam, on the 50 | -30, 0 | 10 x 3.4 | 3.4 |
| 26 | CAN 4 | can four | Can, on the 50 | -20, 0 | r 1.7 | 4.5 |
| 27 | TEMPLE 3 | temple three | Temple, on the 50 | -7.5, 0 | 6.5 x 6 | 4.7 |
| 28 | CENTER | center | Temple, on the 50 | 2.5, 0 | 3.8 x 3.3 | 3.8 |
| 29 | CAN 5 | can five | Can, on the 50 | 15, 0 | r 1.7 | 4.5 |
| 30 | CAN 6 | can six | Can, on the 50 | 25, 0 | r 1.75 | 3.9 |
| 31 | D50 | dorito fifty | Temple, on the 50 | 47.5, 0 | 5.5 x 5.5 | 4.2 |

Plus `BASE` and `their BASE`, 3 ft inside each end line.

<!-- names:maui -->
```
HOME · SC · CAN 1 · MAYA 1 · D1 · MAYA 2 · D2 · S1 · MAYA 3 · TEMPLE 1 · CAN 2 · D3 · S2 · MAYA 4 · KNUCKLE 1 · S3
D4 · BIG BRICK · CAN 3 · KNUCKLE 2 · S4 · BAR · BRICK · TEMPLE 2 · S50 · CAN 4 · TEMPLE 3 · CENTER · CAN 5 · CAN 6 · D50 · BASE
```

## Sunol

| # | Callout | Spoken | Piece | x, y (ft) | Size (ft) | Height (ft) |
|---|---|---|---|---|---|---|
| 1 | HOME | home | Temple | 0, 82.5 | 3.8 x 6.5 | 4 |
| 2 | TEMPLE 1 | temple one | Temple | -22.5, 70 | 6.2 x 7.3 | 6.1 |
| 3 | TEMPLE 2 | temple two | Temple | 0, 70 | 3.3 x 5.7 | 5.8 |
| 4 | CAN 1 | can one | Can | 22.5, 70 | r 2.18 | 6.3 |
| 5 | D1 | dorito one | Medium dorito | 37.5, 65 | 7.8 x 7.8 | 9.6 |
| 6 | SC | snake corner | Temple, no twin | -37.5, 62.5 | 4 x 4 | 6 |
| 7 | S1 | snake one | Snake beam | -45, 55 | 15 x 2.3 | 2.3 |
| 8 | D2 | dorito two | Medium dorito | 50, 52.5 | 5.4 x 5.4 | 5.9 |
| 9 | KNUCKLE 1 | knuckle one | Cake | -49.5, 50 | 4.2 x 3 | 3.2 |
| 10 | TEMPLE 3 | temple three | Temple | -7.5, 50 | 3.3 x 4.2 | 6.1 |
| 11 | S2 | snake two | Snake beam | -45, 41.2 | 12.5 x 2.3 | 2.3 |
| 12 | TEMPLE 4 | temple four | Temple | -32.5, 37.5 | 2.3 x 5.2 | 5.9 |
| 13 | D3 | dorito three | Medium dorito | 35, 37.5 | 6.2 x 6.2 | 8.8 |
| 14 | KNUCKLE 2 | knuckle two | Temple | -50.4, 35 | 4.2 x 3 | 7.6 |
| 15 | CAN 2 | can two | Can | 22.5, 30 | r 2.28 | 6.5 |
| 16 | S3 | snake three | Snake beam | -45, 28.8 | 12.5 x 2.3 | 2.3 |
| 17 | TEMPLE 5 | temple five | Temple | 45, 27.5 | 3.9 x 6 | 7.5 |
| 18 | KNUCKLE 3 | knuckle three | Cake | -49.7, 22.5 | 4.2 x 3 | 7 |
| 19 | TEMPLE 6 | temple six | Temple | 0, 20 | 4.4 x 3.2 | 8.8 |
| 20 | S4 | snake four | Snake beam | -45, 15 | 15 x 2.3 | 2.3 |
| 21 | CAN 3 | can three | Can | 32.5, 10 | r 1.66 | 5.3 |
| 22 | KNUCKLE 4 | knuckle four | Cake | -49.7, 7.5 | 4.2 x 3 | 7 |
| 23 | BRICK 1 | brick one | Brick | -3.8, 7.5 | 10.3 x 2 | 2 |
| 24 | BRICK 2 | brick two | Brick | 3.8, 7.5 | 10.3 x 2 | 2 |
| 25 | D50 | dorito fifty | Medium dorito | 47.5, 7.5 | 5.4 x 5.4 | 8.8 |
| 26 | S50 | snake fifty | Snake beam, on the 50 | -45, 0 | 15 x 2.3 | 2.3 |
| 27 | 50 CAN | fifty can | Can, on the 50 | -32.5, 0 | r 1.75 | 5.1 |
| 28 | CENTER S | center snake | Temple, on the 50 | -15, 0 | 5.8 x 9.6 | 5.2 |
| 29 | CENTER | center | Can, on the 50 | 0, 0 | r 1.44 | 4.4 |
| 30 | CENTER D | center dorito | Temple, on the 50 | 15, 0 | 5.8 x 9.6 | 5.2 |
| 31 | their SC | their snake corner | Temple, no twin | -45, -67.9 | 4 x 4 | 6.3 |

Plus `BASE` and `their BASE`, 3 ft inside each end line.

<!-- names:sunol -->
```
HOME · TEMPLE 1 · TEMPLE 2 · CAN 1 · D1 · SC · S1 · D2 · KNUCKLE 1 · TEMPLE 3 · S2 · TEMPLE 4 · D3 · KNUCKLE 2 · CAN 2 · S3
TEMPLE 5 · KNUCKLE 3 · TEMPLE 6 · S4 · CAN 3 · KNUCKLE 4 · BRICK 1 · BRICK 2 · D50 · S50 · 50 CAN · CENTER S · CENTER · CENTER D · BASE
```

## Fix them on site

Walk each field before the first game (home page, Walk the field), then drag bunkers in the map editor. Until a field
has been checked on site the lens says MAP NOT MEASURED at the start of a point and Jarvis says "map says" before
advice that depends on the map.

## The two layouts as JSON (for the editor's Paste JSON button)

Maui:

<!-- layout:maui -->
```json
{"name":"Maui speedball · photo model, not measured","width":112,"length":176,"pieces":[{"type":"brick","x":0,"y":77.5,"rot":0,"shape":"rect","w":6,"h":3,"ht":2.8,"label":"HOME"},{"type":"maya","x":-37.5,"y":65,"rot":90,"shape":"trap","w":4.8,"d":4.8,"ht":5.2,"label":"SC"},{"type":"can","x":25,"y":65,"rot":0,"shape":"circle","r":1.7,"ht":5},{"type":"maya","x":0,"y":62.5,"rot":90,"shape":"trap","w":4.6,"d":4.6,"ht":5},{"type":"dorito","x":40,"y":60,"rot":0,"shape":"tri","w":6,"d":5.2,"ht":5},{"type":"maya","x":-17.5,"y":57.5,"rot":90,"shape":"trap","w":4.6,"d":4.6,"ht":5},{"type":"dorito","x":45,"y":47.5,"rot":0,"shape":"tri","w":6,"d":5.2,"ht":5},{"type":"snake","x":-40,"y":41.2,"rot":90,"shape":"rect","w":12.5,"h":2.3,"ht":2.3},{"type":"maya","x":-44.9,"y":35,"rot":90,"shape":"trap","w":3.8,"d":3.4,"ht":2.8},{"type":"temple","x":-7.5,"y":35,"rot":90,"shape":"rect","w":3.9,"h":3.9,"ht":4.3},{"type":"can","x":12.5,"y":35,"rot":0,"shape":"circle","r":1.85,"ht":4},{"type":"dorito","x":47.5,"y":32.5,"rot":0,"shape":"tri","w":6,"d":5.2,"ht":5},{"type":"snake","x":-40,"y":30,"rot":90,"shape":"rect","w":10,"h":2.3,"ht":2.3},{"type":"maya","x":30,"y":27.5,"rot":0,"shape":"trap","w":4,"d":4,"ht":5.9},{"type":"node","x":-46.4,"y":25,"rot":0,"shape":"round","w":7.5,"h":4.5,"ht":3.4},{"type":"snake","x":-40,"y":20,"rot":90,"shape":"rect","w":10,"h":2.3,"ht":2.3},{"type":"dorito","x":47.5,"y":20,"rot":0,"shape":"tri","w":6,"d":5.2,"ht":5},{"type":"gbrick","x":0,"y":17.5,"rot":0,"shape":"rect","w":8.5,"h":5.4,"ht":3.4},{"type":"can","x":-27.5,"y":15,"rot":0,"shape":"circle","r":1.7,"ht":4.4},{"type":"node","x":-45.8,"y":13.1,"rot":15,"shape":"round","w":7,"h":4.5,"ht":4.1},{"type":"snake","x":-35,"y":10,"rot":135,"shape":"rect","w":14.1,"h":2.3,"ht":2.3},{"type":"snake","x":32.5,"y":10,"rot":90,"shape":"rect","w":20,"h":2.1,"ht":2.1,"label":"BAR"},{"type":"brick","x":36.7,"y":7.5,"rot":0,"shape":"rect","w":4,"h":3.5,"ht":3.5},{"type":"temple","x":-50.6,"y":0,"rot":180,"shape":"rect","w":7,"h":6.5,"ht":4.9,"mid":true},{"type":"snake","x":-30,"y":0,"rot":90,"shape":"rect","w":10,"h":3.4,"ht":3.4,"mid":true},{"type":"can","x":-20,"y":0,"rot":0,"shape":"circle","r":1.7,"ht":4.5,"mid":true},{"type":"temple","x":-7.5,"y":0,"rot":180,"shape":"rect","w":6.5,"h":6,"ht":4.7,"mid":true},{"type":"temple","x":2.5,"y":0,"rot":180,"shape":"rect","w":3.8,"h":3.3,"ht":3.8,"mid":true,"label":"CENTER"},{"type":"can","x":15,"y":0,"rot":0,"shape":"circle","r":1.7,"ht":4.5,"mid":true},{"type":"can","x":25,"y":0,"rot":0,"shape":"circle","r":1.75,"ht":3.9,"mid":true},{"type":"temple","x":47.5,"y":0,"rot":90,"shape":"rect","w":5.5,"h":5.5,"ht":4.2,"mid":true,"label":"D50"}]}
```

Sunol:

<!-- layout:sunol -->
```json
{"name":"Sunol speedball · photo model, not measured","width":120,"length":190,"pieces":[{"type":"temple","x":0,"y":82.5,"rot":135,"shape":"trap","w":3.8,"d":6.5,"ht":4,"label":"HOME"},{"type":"temple","x":-22.5,"y":70,"rot":105,"shape":"trap","w":6.2,"d":7.3,"ht":6.1},{"type":"temple","x":0,"y":70,"rot":15,"shape":"trap","w":3.3,"d":5.7,"ht":5.8},{"type":"can","x":22.5,"y":70,"rot":0,"shape":"circle","r":2.18,"ht":6.3},{"type":"mdorito","x":37.5,"y":65,"rot":120,"shape":"tri","w":7.8,"d":7.8,"ht":9.6},{"type":"temple","x":-37.5,"y":62.5,"rot":90,"shape":"trap","w":4,"d":4,"ht":6,"solo":true,"label":"SC"},{"type":"snake","x":-45,"y":55,"rot":90,"shape":"rect","w":15,"h":2.3,"ht":2.3},{"type":"mdorito","x":50,"y":52.5,"rot":120,"shape":"tri","w":5.4,"d":5.4,"ht":5.9},{"type":"cake","x":-49.5,"y":50,"rot":90,"shape":"rect","w":4.2,"h":3,"ht":3.2,"label":"KNUCKLE 1"},{"type":"temple","x":-7.5,"y":50,"rot":120,"shape":"trap","w":3.3,"d":4.2,"ht":6.1},{"type":"snake","x":-45,"y":41.2,"rot":90,"shape":"rect","w":12.5,"h":2.3,"ht":2.3},{"type":"temple","x":-32.5,"y":37.5,"rot":30,"shape":"trap","w":2.3,"d":5.2,"ht":5.9},{"type":"mdorito","x":35,"y":37.5,"rot":120,"shape":"tri","w":6.2,"d":6.2,"ht":8.8},{"type":"temple","x":-50.4,"y":35,"rot":90,"shape":"trap","w":4.2,"d":3,"ht":7.6,"label":"KNUCKLE 2"},{"type":"can","x":22.5,"y":30,"rot":0,"shape":"circle","r":2.28,"ht":6.5},{"type":"snake","x":-45,"y":28.8,"rot":90,"shape":"rect","w":12.5,"h":2.3,"ht":2.3},{"type":"temple","x":45,"y":27.5,"rot":150,"shape":"rect","w":3.9,"h":6,"ht":7.5},{"type":"cake","x":-49.7,"y":22.5,"rot":90,"shape":"rect","w":4.2,"h":3,"ht":7,"label":"KNUCKLE 3"},{"type":"temple","x":0,"y":20,"rot":105,"shape":"trap","w":4.4,"d":3.2,"ht":8.8},{"type":"snake","x":-45,"y":15,"rot":90,"shape":"rect","w":15,"h":2.3,"ht":2.3},{"type":"can","x":32.5,"y":10,"rot":0,"shape":"circle","r":1.66,"ht":5.3},{"type":"cake","x":-49.7,"y":7.5,"rot":90,"shape":"rect","w":4.2,"h":3,"ht":7,"label":"KNUCKLE 4"},{"type":"brick","x":-3.8,"y":7.5,"rot":76,"shape":"rect","w":10.3,"h":2,"ht":2},{"type":"brick","x":3.8,"y":7.5,"rot":104,"shape":"rect","w":10.3,"h":2,"ht":2},{"type":"mdorito","x":47.5,"y":7.5,"rot":135,"shape":"tri","w":5.4,"d":5.4,"ht":8.8},{"type":"snake","x":-45,"y":0,"rot":90,"shape":"rect","w":15,"h":2.3,"ht":2.3,"mid":true},{"type":"can","x":-32.5,"y":0,"rot":0,"shape":"circle","r":1.75,"ht":5.1,"mid":true,"label":"50 CAN"},{"type":"temple","x":-15,"y":0,"rot":90,"shape":"rect","w":5.8,"h":9.6,"ht":5.2,"mid":true,"label":"CENTER S"},{"type":"can","x":0,"y":0,"rot":0,"shape":"circle","r":1.44,"ht":4.4,"mid":true,"label":"CENTER"},{"type":"temple","x":15,"y":0,"rot":90,"shape":"rect","w":5.8,"h":9.6,"ht":5.2,"mid":true,"label":"CENTER D"},{"type":"temple","x":-45,"y":-67.9,"rot":90,"shape":"trap","w":4,"d":4,"ht":6.3,"solo":true,"label":"SC"}]}
```
