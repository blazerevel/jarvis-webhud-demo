/* The two fields Blaze plays, as true-size layouts FIELD.load() accepts (see field.js, "true-size layouts").
   Units: feet. Origin: field center. x+ = dorito side, x- = snake side, y+ = toward OUR base.
   Every piece is listed where it stands, on both halves (true-size layouts are not mirrored by field.js).

   v0.6: these are the pieces of the approved lens map (Dec 17, v4-true-size/export/layout_final.json): each bunker its
   real shape, size and turn from the photo models, both halves exact mirror images, no two pieces overlapping.
   MAUI   112 x 176 ft, 56 pieces.
   SUNOL  120 x 190 ft, 55 pieces. One change from layout_final.json: snkCap9 (the snake-end bunker on OUR half) stood
          9 ft from the mirror of its twin snkCap0; it is moved onto that mirror spot, (-45, 67.93), so both halves match,
          and the two heights (6.05 and 6.29 ft) are averaged to 6.17. And snkTube4 (the snake across the 50) ran 2.5 ft
          into the tubes on either side of it; it now runs from -7.5 to 7.5, end to end with them.
   The comment after each bunker is its callout name (field.js works the names out; tests/test_fields.js checks these).
   They were traced from photos and video, not measured with a tape on site: a field that has been re-set since will
   differ, and the editor (layout.html) can still save a room's own map. tests/test_fields.js checks these layouts. */
(function () {
  'use strict';

  var MAUI = {
    format: 'truesize', name: 'Maui speedball · true-size lens map', width: 112, length: 176,
    pieces: [
      {id: 'tallPinkR', kind: 'box', app: 'brick', x: 0, y: 77.5, rot: 0, L: 6, W: 3, diam: 0, h: 2.8},   // HOME
      {id: 'edgeL_twin', kind: 'tower', app: 'maya', x: -37.5, y: 65, rot: 90, L: 4.8, W: 4.8, diam: 0, h: 5.2},   // S1
      {id: 'canFarR', kind: 'cyl', app: 'can', x: 25, y: 65, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 5},   // D1
      {id: 'lowBlockR', kind: 'tower', app: 'maya', x: 0, y: 62.5, rot: 90, L: 4.6, W: 4.6, diam: 0, h: 5},   // MAYA 1
      {id: 'doritoR4', kind: 'dorito', app: 'dorito', x: 40, y: 60, rot: 0, L: 6, W: 5.2, diam: 0, h: 5},   // D2
      {id: 'blockR2', kind: 'tower', app: 'maya', x: -17.5, y: 57.5, rot: 90, L: 4.6, W: 4.6, diam: 0, h: 5},   // MAYA 2
      {id: 'doritoR3', kind: 'dorito', app: 'dorito', x: 45, y: 47.5, rot: 0, L: 6, W: 5.2, diam: 0, h: 5},   // D3
      {id: 'snkR3', kind: 'tube', app: 'snake', x: -40, y: 41.25, rot: 0.1, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,47.5], p2: [-40,35]},
      {id: 'bagSnR', kind: 'tower', app: 'maya', x: -44.86, y: 35, rot: 90, L: 3.8, W: 3.4, diam: 0, h: 2.8},   // S2
      {id: 'pinkCubeR', kind: 'box', app: 'temple', x: -7.5, y: 35, rot: 90, L: 3.9, W: 3.9, diam: 0, h: 4.3},   // TEMPLE
      {id: 'canR', kind: 'cyl', app: 'can', x: 12.5, y: 35, rot: 0, L: 3.7, W: 3.7, diam: 3.7, h: 4},   // CAN
      {id: 'doritoR2', kind: 'dorito', app: 'dorito', x: 47.5, y: 32.5, rot: 0, L: 6, W: 5.2, diam: 0, h: 5},   // D4
      {id: 'snkR2', kind: 'tube', app: 'snake', x: -40, y: 30, rot: 1.1, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,35], p2: [-40,25]},
      {id: 'barTombR', kind: 'tower', app: 'maya', x: 30, y: 27.5, rot: 0, L: 4, W: 4, diam: 0, h: 5.9},   // D5
      {id: 'tombBackR', kind: 'node', app: 'temple', x: -46.44, y: 25, rot: 0, L: 7.5, W: 4.5, diam: 0, h: 3.4},   // S3
      {id: 'snkR1', kind: 'tube', app: 'snake', x: -40, y: 20, rot: -1.5, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,25], p2: [-40,15]},
      {id: 'doritoR1', kind: 'dorito', app: 'dorito', x: 47.5, y: 20, rot: 0, L: 6, W: 5.2, diam: 0, h: 5},   // D6
      {id: 'bigBlockR', kind: 'box', app: 'gbrick', x: 0, y: 17.5, rot: 0, L: 8.5, W: 5.4, diam: 0, h: 3.4},   // BIG BRICK
      {id: 'canSnR', kind: 'cyl', app: 'can', x: -27.5, y: 15, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 4.4},   // S4
      {id: 'barTube4', kind: 'tube', app: 'snake', x: 32.5, y: 15, rot: -0.5, L: 4, W: 4, diam: 2.1, h: 2.1, p1: [32.5,20], p2: [32.5,10]},
      {id: 'snkNodeR', kind: 'node', app: 'temple', x: -45.81, y: 13.06, rot: 15, L: 7, W: 4.5, diam: 0, h: 4.1},   // S5
      {id: 'snkArmR', kind: 'tube', app: 'snake', x: -35, y: 10, rot: 50.8, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,15], p2: [-30,5]},
      {id: 'barCubeR', kind: 'box', app: 'brick', x: 36.72, y: 7.5, rot: 0, L: 4, W: 3.5, diam: 0, h: 3.5},   // D7
      {id: 'barTube3', kind: 'tube', app: 'snake', x: 32.5, y: 5, rot: 1.6, L: 4, W: 4, diam: 2.1, h: 2.1, p1: [32.5,10], p2: [32.5,0]},
      {id: 'pinkBig50', kind: 'box', app: 'temple', x: -50.56, y: 0, rot: 180, L: 7, W: 6.5, diam: 0, h: 4.9},   // S50
      {id: 'snk50', kind: 'tube', app: 'snake', x: -30, y: 0, rot: -0.6, L: 4, W: 4, diam: 3.4, h: 3.4, p1: [-30,-5], p2: [-30,5]},
      {id: 'canSn50', kind: 'cyl', app: 'can', x: -20, y: 0, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 4.5},   // CAN 50 S
      {id: 'cubeMid50', kind: 'box', app: 'temple', x: -7.5, y: 0, rot: 180, L: 6.5, W: 6, diam: 0, h: 4.7},   // TEMPLE 50
      {id: 'smallCube50', kind: 'box', app: 'temple', x: 2.5, y: 0, rot: 180, L: 3.8, W: 3.3, diam: 0, h: 3.8},   // CENTER
      {id: 'cube50', kind: 'cyl', app: 'can', x: 15, y: 0, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 4.5},   // CAN 50
      {id: 'can50', kind: 'cyl', app: 'can', x: 25, y: 0, rot: 0, L: 3.5, W: 3.5, diam: 3.5, h: 3.9},   // CAN 50 D
      {id: 'top50', kind: 'box', app: 'temple', x: 47.5, y: 0, rot: 90, L: 5.5, W: 5.5, diam: 0, h: 4.2},   // D50
      {id: 'barTube2', kind: 'tube', app: 'snake', x: 32.5, y: -5, rot: -2.2, L: 4, W: 4, diam: 2.1, h: 2.1, p1: [32.5,-10], p2: [32.5,0]},
      {id: 'barCubeL', kind: 'box', app: 'brick', x: 36.72, y: -7.5, rot: 180, L: 4, W: 3.5, diam: 0, h: 3.5},   // their D7
      {id: 'snkArmL', kind: 'tube', app: 'snake', x: -35, y: -10, rot: -48, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,-15], p2: [-30,-5]},
      {id: 'snkNodeL', kind: 'node', app: 'temple', x: -45.81, y: -13.06, rot: 165, L: 7, W: 4.5, diam: 0, h: 4.1},   // their S5
      {id: 'canSnL', kind: 'cyl', app: 'can', x: -27.5, y: -15, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 4.4},   // their S4
      {id: 'barTube1', kind: 'tube', app: 'snake', x: 32.5, y: -15, rot: 3.7, L: 4, W: 4, diam: 2.1, h: 2.1, p1: [32.5,-20], p2: [32.5,-10]},
      {id: 'bigBlockL', kind: 'box', app: 'gbrick', x: 0, y: -17.5, rot: 180, L: 8.5, W: 5.4, diam: 0, h: 3.4},   // their BIG BRICK
      {id: 'snkL3', kind: 'tube', app: 'snake', x: -40, y: -20, rot: 0.5, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,-25], p2: [-40,-15]},
      {id: 'doritoL1', kind: 'dorito', app: 'dorito', x: 47.5, y: -20, rot: 180, L: 6, W: 5.2, diam: 0, h: 5},   // their D6
      {id: 'tombBackL', kind: 'node', app: 'temple', x: -46.44, y: -25, rot: 180, L: 7.5, W: 4.5, diam: 0, h: 3.4},   // their S3
      {id: 'barTombL', kind: 'tower', app: 'maya', x: 30, y: -27.5, rot: 180, L: 4, W: 4, diam: 0, h: 5.9},   // their D5
      {id: 'snkL2', kind: 'tube', app: 'snake', x: -40, y: -30, rot: 0.4, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,-35], p2: [-40,-25]},
      {id: 'doritoL2', kind: 'dorito', app: 'dorito', x: 47.5, y: -32.5, rot: 180, L: 6, W: 5.2, diam: 0, h: 5},   // their D4
      {id: 'bagSnL', kind: 'tower', app: 'maya', x: -44.86, y: -35, rot: 90, L: 3.8, W: 3.4, diam: 0, h: 2.8},   // their S2
      {id: 'pinkCubeL', kind: 'box', app: 'temple', x: -7.5, y: -35, rot: 90, L: 3.9, W: 3.9, diam: 0, h: 4.3},   // their TEMPLE
      {id: 'canL', kind: 'cyl', app: 'can', x: 12.5, y: -35, rot: 0, L: 3.7, W: 3.7, diam: 3.7, h: 4},   // their CAN
      {id: 'snkL1', kind: 'tube', app: 'snake', x: -40, y: -41.25, rot: 1, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-40,-47.5], p2: [-40,-35]},
      {id: 'doritoL3', kind: 'dorito', app: 'dorito', x: 45, y: -47.5, rot: 180, L: 6, W: 5.2, diam: 0, h: 5},   // their D3
      {id: 'blockL2', kind: 'tower', app: 'maya', x: -17.5, y: -57.5, rot: 90, L: 4.6, W: 4.6, diam: 0, h: 5},   // their MAYA 2
      {id: 'doritoL4', kind: 'dorito', app: 'dorito', x: 40, y: -60, rot: 180, L: 6, W: 5.2, diam: 0, h: 5},   // their D2
      {id: 'lowBlockL', kind: 'tower', app: 'maya', x: 0, y: -62.5, rot: 90, L: 4.6, W: 4.6, diam: 0, h: 5},   // their MAYA 1
      {id: 'edgeL', kind: 'tower', app: 'maya', x: -37.5, y: -65, rot: 90, L: 4.8, W: 4.8, diam: 0, h: 5.2},   // their S1
      {id: 'lyingCanL', kind: 'cyl', app: 'can', x: 25, y: -65, rot: 0, L: 3.4, W: 3.4, diam: 3.4, h: 5},   // their D1
      {id: 'tallPinkL', kind: 'box', app: 'brick', x: 0, y: -77.5, rot: 180, L: 6, W: 3, diam: 0, h: 2.8}   // their HOME
    ]
  };

  var SUNOL = {
    format: 'truesize', name: 'Sunol speedball · true-size lens map', width: 120, length: 190,
    pieces: [
      {id: 'towerR1', kind: 'tower', app: 'temple', x: 0, y: 82.5, rot: 135, L: 3.82, W: 6.48, diam: 0, h: 4.03},   // HOME
      {id: 'towerR4', kind: 'tower', app: 'temple', x: -22.5, y: 70, rot: 105, L: 6.23, W: 7.26, diam: 0, h: 6.11},   // S1
      {id: 'towerR2', kind: 'tower', app: 'temple', x: 0, y: 70, rot: 15, L: 3.3, W: 5.69, diam: 0, h: 5.81},   // TEMPLE 1
      {id: 'canR1', kind: 'cyl', app: 'can', x: 22.5, y: 70, rot: 0, L: 4, W: 4, diam: 4.36, h: 6.34},   // D1
      {id: 'snkCap9', kind: 'tower', app: 'temple', x: -45, y: 67.93, rot: 90, L: 4, W: 4, diam: 0, h: 6.17},   // S2
      {id: 'coneR4', kind: 'pyr', app: 'mdorito', x: 37.5, y: 65, rot: 120, L: 7.79, W: 7.79, diam: 0, h: 9.63},   // D2
      {id: 'snkTube8', kind: 'tube', app: 'snake', x: -45, y: 55, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,62.5], p2: [-45,47.5]},
      {id: 'coneR3', kind: 'pyr', app: 'mdorito', x: 50, y: 52.5, rot: 120, L: 5.4, W: 5.4, diam: 0, h: 5.94},   // D3
      {id: 'snkCap8', kind: 'tower', app: 'cake', x: -49.48, y: 50, rot: 90, L: 4.2, W: 3, diam: 0, h: 3.23},   // S3
      {id: 'towerR3', kind: 'tower', app: 'temple', x: -7.5, y: 50, rot: 120, L: 3.29, W: 4.24, diam: 0, h: 6.11},   // TEMPLE 2
      {id: 'snkTube7', kind: 'tube', app: 'snake', x: -45, y: 41.25, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,47.5], p2: [-45,35]},
      {id: 'towerR5', kind: 'tower', app: 'temple', x: -32.5, y: 37.5, rot: 30, L: 2.31, W: 5.15, diam: 0, h: 5.86},   // S4
      {id: 'coneR2', kind: 'pyr', app: 'mdorito', x: 35, y: 37.5, rot: 120, L: 6.23, W: 6.23, diam: 0, h: 8.8},   // D4
      {id: 'snkCap7', kind: 'tower', app: 'temple', x: -50.43, y: 35, rot: 90, L: 4.2, W: 3, diam: 0, h: 7.6},   // S5
      {id: 'canR2', kind: 'cyl', app: 'can', x: 22.5, y: 30, rot: 0, L: 4, W: 4, diam: 4.57, h: 6.49},   // D5
      {id: 'snkTube6', kind: 'tube', app: 'snake', x: -45, y: 28.75, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,35], p2: [-45,22.5]},
      {id: 'blockTopR', kind: 'box', app: 'temple', x: 45, y: 27.5, rot: 150, L: 3.87, W: 6, diam: 0, h: 7.52},   // D6
      {id: 'snkCap6', kind: 'tower', app: 'cake', x: -49.67, y: 22.5, rot: 90, L: 4.2, W: 3, diam: 0, h: 7.02},   // S6
      {id: 'starR', kind: 'tower', app: 'temple', x: 0, y: 20, rot: 105, L: 4.43, W: 3.17, diam: 0, h: 8.82},   // TEMPLE 3
      {id: 'snkTube5', kind: 'tube', app: 'snake', x: -45, y: 15, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,22.5], p2: [-45,7.5]},
      {id: 'canTopR', kind: 'cyl', app: 'can', x: 32.5, y: 10, rot: 0, L: 4, W: 4, diam: 3.32, h: 5.29},   // D7
      {id: 'snkCap5', kind: 'tower', app: 'cake', x: -49.67, y: 7.5, rot: 90, L: 4.2, W: 3, diam: 0, h: 6.95},   // S7
      {id: 'armBR', kind: 'tube', app: 'brick', x: -3.75, y: 7.5, rot: 24, L: 4, W: 4, diam: 2, h: 2, p1: [-5,2.5], p2: [-2.5,12.5]},
      {id: 'armTR', kind: 'tube', app: 'brick', x: 3.75, y: 7.5, rot: -31.3, L: 4, W: 4, diam: 2, h: 2, p1: [5,2.5], p2: [2.5,12.5]},
      {id: 'coneR1', kind: 'pyr', app: 'mdorito', x: 47.5, y: 7.5, rot: 135, L: 5.45, W: 5.45, diam: 0, h: 8.84},   // D8
      {id: 'snkTube4', kind: 'tube', app: 'snake', x: -45, y: 0, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,-7.5], p2: [-45,7.5]},
      {id: 'can50', kind: 'cyl', app: 'can', x: -32.5, y: 0, rot: 0, L: 4, W: 4, diam: 3.5, h: 5.09},   // S50
      {id: 'starHub', kind: 'box', app: 'temple', x: -15, y: 0, rot: 90, L: 5.77, W: 9.6, diam: 0, h: 5.22},   // TEMPLE 50 S
      {id: 'starMid', kind: 'cyl', app: 'can', x: 0, y: 0, rot: 0, L: 4, W: 4, diam: 2.88, h: 4.42},   // CENTER
      {id: 'starTop', kind: 'box', app: 'temple', x: 15, y: 0, rot: 90, L: 5.77, W: 9.6, diam: 0, h: 5.22},   // TEMPLE 50 D
      {id: 'snkCap4', kind: 'tower', app: 'cake', x: -49.67, y: -7.5, rot: 90, L: 4.2, W: 3, diam: 0, h: 6.95},   // their S7
      {id: 'armBL', kind: 'tube', app: 'brick', x: -3.75, y: -7.5, rot: -30.7, L: 4, W: 4, diam: 2, h: 2, p1: [-5,-2.5], p2: [-2.5,-12.5]},
      {id: 'armTL', kind: 'tube', app: 'brick', x: 3.75, y: -7.5, rot: 19, L: 4, W: 4, diam: 2, h: 2, p1: [5,-2.5], p2: [2.5,-12.5]},
      {id: 'coneL1', kind: 'pyr', app: 'mdorito', x: 47.5, y: -7.5, rot: 45, L: 5.45, W: 5.45, diam: 0, h: 8.84},   // their D8
      {id: 'canTopL', kind: 'cyl', app: 'can', x: 32.5, y: -10, rot: 0, L: 4, W: 4, diam: 3.32, h: 5.29},   // their D7
      {id: 'snkTube3', kind: 'tube', app: 'snake', x: -45, y: -15, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,-22.5], p2: [-45,-7.5]},
      {id: 'starL', kind: 'tower', app: 'temple', x: 0, y: -20, rot: 75, L: 4.43, W: 3.17, diam: 0, h: 8.82},   // their TEMPLE 3
      {id: 'snkCap3', kind: 'tower', app: 'cake', x: -49.67, y: -22.5, rot: 90, L: 4.2, W: 3, diam: 0, h: 7.02},   // their S6
      {id: 'blockTopL', kind: 'box', app: 'temple', x: 45, y: -27.5, rot: 30, L: 3.87, W: 6, diam: 0, h: 7.52},   // their D6
      {id: 'snkTube2', kind: 'tube', app: 'snake', x: -45, y: -28.75, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,-35], p2: [-45,-22.5]},
      {id: 'canL2', kind: 'cyl', app: 'can', x: 22.5, y: -30, rot: 0, L: 4, W: 4, diam: 4.57, h: 6.49},   // their D5
      {id: 'snkCap2', kind: 'tower', app: 'temple', x: -50.43, y: -35, rot: 90, L: 4.2, W: 3, diam: 0, h: 7.6},   // their S5
      {id: 'towerL5', kind: 'tower', app: 'temple', x: -32.5, y: -37.5, rot: 150, L: 2.31, W: 5.15, diam: 0, h: 5.86},   // their S4
      {id: 'coneL2', kind: 'pyr', app: 'mdorito', x: 35, y: -37.5, rot: 60, L: 6.23, W: 6.23, diam: 0, h: 8.8},   // their D4
      {id: 'snkTube1', kind: 'tube', app: 'snake', x: -45, y: -41.25, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,-47.5], p2: [-45,-35]},
      {id: 'snkCap1', kind: 'tower', app: 'cake', x: -49.48, y: -50, rot: 90, L: 4.2, W: 3, diam: 0, h: 3.23},   // their S3
      {id: 'towerL3', kind: 'tower', app: 'temple', x: -7.5, y: -50, rot: 60, L: 3.29, W: 4.24, diam: 0, h: 6.11},   // their TEMPLE 2
      {id: 'coneL3', kind: 'pyr', app: 'mdorito', x: 50, y: -52.5, rot: 60, L: 5.4, W: 5.4, diam: 0, h: 5.94},   // their D3
      {id: 'snkTube0', kind: 'tube', app: 'snake', x: -45, y: -55, rot: 0, L: 4, W: 4, diam: 2.3, h: 2.3, p1: [-45,-62.5], p2: [-45,-47.5]},
      {id: 'coneL4', kind: 'pyr', app: 'mdorito', x: 37.5, y: -65, rot: 60, L: 7.79, W: 7.79, diam: 0, h: 9.63},   // their D2
      {id: 'snkCap0', kind: 'tower', app: 'temple', x: -45, y: -67.93, rot: 90, L: 4, W: 4, diam: 0, h: 6.17},   // their S2
      {id: 'towerL4', kind: 'tower', app: 'temple', x: -22.5, y: -70, rot: 75, L: 6.23, W: 7.26, diam: 0, h: 6.11},   // their S1
      {id: 'towerL2', kind: 'tower', app: 'temple', x: 0, y: -70, rot: 165, L: 3.3, W: 5.69, diam: 0, h: 5.81},   // their TEMPLE 1
      {id: 'canL1', kind: 'cyl', app: 'can', x: 22.5, y: -70, rot: 0, L: 4, W: 4, diam: 4.36, h: 6.34},   // their D1
      {id: 'towerL1', kind: 'tower', app: 'temple', x: 0, y: -82.5, rot: 45, L: 3.82, W: 6.48, diam: 0, h: 4.03}   // their HOME
    ]
  };

  var FIELDS = {
    list: ['maui', 'sunol'],
    maui: {
      id: 'maui', name: 'MAUI', title: 'Maui Paintball · Olowalu speedball field',
      layout: MAUI, mapped: false, lensNote: 'PHOTO MAP NOT MEASURED',
      note: 'Lens map traced from photos and video (Dec 17), not measured on site.'
    },
    sunol: {
      id: 'sunol', name: 'SUNOL', title: 'Sunol Paintball · turf speedball field',
      layout: SUNOL, mapped: false, lensNote: 'PHOTO MAP NOT MEASURED',
      note: 'Lens map traced from your drone video (Dec 17), not measured on site.'
    }
  };

  // Nothing may edit these in place: the editor and the HUD work on the copy FIELD.validate() / FIELD.load() returns.
  function freeze(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.keys(o).forEach(function (k) { freeze(o[k]); }); Object.freeze(o); }
    return o;
  }
  freeze(FIELDS);

  if (typeof module !== 'undefined' && module.exports) module.exports = FIELDS;
  if (typeof window !== 'undefined') window.FIELDS = FIELDS;
})();
