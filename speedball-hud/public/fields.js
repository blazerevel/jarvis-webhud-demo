/* The two fields Blaze plays, as layouts FIELD.load() accepts (see field.js for the format).
   Units: feet. Origin: field center. x+ = dorito side, x- = snake side, y+ = toward OUR base.
   Each layout holds OUR half (y >= 0); field.js mirrors it onto their half. `mid: true` = one piece on the 50,
   `solo: true` = a piece with no twin on the other half (its y says which half).

   NEITHER FIELD HAS BEEN MEASURED ON SITE. `mapped: false` means: sizes and bunker positions are estimates,
   the HUD must say so (lensNote), and the map is to be fixed on site in the editor.

   v0.6 (17 Dec 2026): both layouts come from the lens UI export (layout_final.json), built from photo models:
   true size, rotation and height for every piece, both halves exact mirrors, everything on a 2.5 ft grid, no overlaps.
   Accuracy against the photo models: Maui median 1.5 ft off (4.5 at worst), Sunol median 2 ft (about 7 at worst).
   MAUI   112 x 176 ft, 54 pieces drawn (the export's dorito-side bar, four tubes, is one straight BAR per half).
   SUNOL  120 x 190 ft, 55 pieces drawn; the snake's two end caps have no twins (solo, both named SC).
   Converted by coord/tools/convert_layout_final.py; names: S1.. up the snake, D1.. up the dorito side, labels for
   HOME, CENTER, SC, D50, BAR and the Sunol knuckles, the rest by type, numbered from our base.
   `breakout`: the usual breakout bunkers (most likely first): faint outlines there at the start of a point.

   Both layouts come back unchanged from FIELD.validate(), so
     JSON.stringify(FIELD.validate(roomLayout)) === JSON.stringify(FIELDS.maui.layout)
   tells the HUD that a room is still on the untouched estimate. tests/test_fields.js checks all of this. */
(function () {
  'use strict';

  // Maui Paintball, Olowalu: speedball field (photo model, Dec 2026). Comment = callout name.
  var MAUI = {
    name: 'Maui speedball · photo model, not measured', width: 112, length: 176,
    pieces: [
      { type: 'brick', x: 0, y: 77.5, rot: 0, shape: 'rect', w: 6, h: 3, ht: 2.8, label: 'HOME' },   // HOME
      { type: 'maya', x: -37.5, y: 65, rot: 90, shape: 'trap', w: 4.8, d: 4.8, ht: 5.2, label: 'SC' },   // SC
      { type: 'can', x: 25, y: 65, rot: 0, shape: 'circle', r: 1.7, ht: 5 },   // CAN 1
      { type: 'maya', x: 0, y: 62.5, rot: 90, shape: 'trap', w: 4.6, d: 4.6, ht: 5 },   // MAYA 1
      { type: 'dorito', x: 40, y: 60, rot: 0, shape: 'tri', w: 6, d: 5.2, ht: 5 },   // D1
      { type: 'maya', x: -17.5, y: 57.5, rot: 90, shape: 'trap', w: 4.6, d: 4.6, ht: 5 },   // MAYA 2
      { type: 'dorito', x: 45, y: 47.5, rot: 0, shape: 'tri', w: 6, d: 5.2, ht: 5 },   // D2
      { type: 'snake', x: -40, y: 41.2, rot: 90, shape: 'rect', w: 12.5, h: 2.3, ht: 2.3 },   // S1
      { type: 'maya', x: -44.9, y: 35, rot: 90, shape: 'trap', w: 3.8, d: 3.4, ht: 2.8 },   // MAYA 3
      { type: 'temple', x: -7.5, y: 35, rot: 90, shape: 'rect', w: 3.9, h: 3.9, ht: 4.3 },   // TEMPLE 1
      { type: 'can', x: 12.5, y: 35, rot: 0, shape: 'circle', r: 1.85, ht: 4 },   // CAN 2
      { type: 'dorito', x: 47.5, y: 32.5, rot: 0, shape: 'tri', w: 6, d: 5.2, ht: 5 },   // D3
      { type: 'snake', x: -40, y: 30, rot: 90, shape: 'rect', w: 10, h: 2.3, ht: 2.3 },   // S2
      { type: 'maya', x: 30, y: 27.5, rot: 0, shape: 'trap', w: 4, d: 4, ht: 5.9 },   // MAYA 4
      { type: 'node', x: -46.4, y: 25, rot: 0, shape: 'round', w: 7.5, h: 4.5, ht: 3.4 },   // KNUCKLE 1
      { type: 'snake', x: -40, y: 20, rot: 90, shape: 'rect', w: 10, h: 2.3, ht: 2.3 },   // S3
      { type: 'dorito', x: 47.5, y: 20, rot: 0, shape: 'tri', w: 6, d: 5.2, ht: 5 },   // D4
      { type: 'gbrick', x: 0, y: 17.5, rot: 0, shape: 'rect', w: 8.5, h: 5.4, ht: 3.4 },   // BIG BRICK
      { type: 'can', x: -27.5, y: 15, rot: 0, shape: 'circle', r: 1.7, ht: 4.4 },   // CAN 3
      { type: 'node', x: -45.8, y: 13.1, rot: 15, shape: 'round', w: 7, h: 4.5, ht: 4.1 },   // KNUCKLE 2
      { type: 'snake', x: -35, y: 10, rot: 135, shape: 'rect', w: 14.1, h: 2.3, ht: 2.3 },   // S4
      { type: 'snake', x: 32.5, y: 10, rot: 90, shape: 'rect', w: 20, h: 2.1, ht: 2.1, label: 'BAR' },   // BAR
      { type: 'brick', x: 36.7, y: 7.5, rot: 0, shape: 'rect', w: 4, h: 3.5, ht: 3.5 },   // BRICK
      { type: 'temple', x: -50.6, y: 0, rot: 180, shape: 'rect', w: 7, h: 6.5, ht: 4.9, mid: true },   // TEMPLE 2 · on the 50
      { type: 'snake', x: -30, y: 0, rot: 90, shape: 'rect', w: 10, h: 3.4, ht: 3.4, mid: true },   // S50 · on the 50
      { type: 'can', x: -20, y: 0, rot: 0, shape: 'circle', r: 1.7, ht: 4.5, mid: true },   // CAN 4 · on the 50
      { type: 'temple', x: -7.5, y: 0, rot: 180, shape: 'rect', w: 6.5, h: 6, ht: 4.7, mid: true },   // TEMPLE 3 · on the 50
      { type: 'temple', x: 2.5, y: 0, rot: 180, shape: 'rect', w: 3.8, h: 3.3, ht: 3.8, mid: true, label: 'CENTER' },   // CENTER · on the 50
      { type: 'can', x: 15, y: 0, rot: 0, shape: 'circle', r: 1.7, ht: 4.5, mid: true },   // CAN 5 · on the 50
      { type: 'can', x: 25, y: 0, rot: 0, shape: 'circle', r: 1.75, ht: 3.9, mid: true },   // CAN 6 · on the 50
      { type: 'temple', x: 47.5, y: 0, rot: 90, shape: 'rect', w: 5.5, h: 5.5, ht: 4.2, mid: true, label: 'D50' }    // D50 · on the 50
    ]
  };

  // Sunol Paintball: turf speedball field (photo model, Dec 2026). Comment = callout name.
  var SUNOL = {
    name: 'Sunol speedball · photo model, not measured', width: 120, length: 190,
    pieces: [
      { type: 'temple', x: 0, y: 82.5, rot: 135, shape: 'trap', w: 3.8, d: 6.5, ht: 4, label: 'HOME' },   // HOME
      { type: 'temple', x: -22.5, y: 70, rot: 105, shape: 'trap', w: 6.2, d: 7.3, ht: 6.1 },   // TEMPLE 1
      { type: 'temple', x: 0, y: 70, rot: 15, shape: 'trap', w: 3.3, d: 5.7, ht: 5.8 },   // TEMPLE 2
      { type: 'can', x: 22.5, y: 70, rot: 0, shape: 'circle', r: 2.18, ht: 6.3 },   // CAN 1
      { type: 'mdorito', x: 37.5, y: 65, rot: 120, shape: 'tri', w: 7.8, d: 7.8, ht: 9.6 },   // D1
      { type: 'temple', x: -37.5, y: 62.5, rot: 90, shape: 'trap', w: 4, d: 4, ht: 6, solo: true, label: 'SC' },   // SC · our half only
      { type: 'snake', x: -45, y: 55, rot: 90, shape: 'rect', w: 15, h: 2.3, ht: 2.3 },   // S1
      { type: 'mdorito', x: 50, y: 52.5, rot: 120, shape: 'tri', w: 5.4, d: 5.4, ht: 5.9 },   // D2
      { type: 'cake', x: -49.5, y: 50, rot: 90, shape: 'rect', w: 4.2, h: 3, ht: 3.2, label: 'KNUCKLE 1' },   // KNUCKLE 1
      { type: 'temple', x: -7.5, y: 50, rot: 120, shape: 'trap', w: 3.3, d: 4.2, ht: 6.1 },   // TEMPLE 3
      { type: 'snake', x: -45, y: 41.2, rot: 90, shape: 'rect', w: 12.5, h: 2.3, ht: 2.3 },   // S2
      { type: 'temple', x: -32.5, y: 37.5, rot: 30, shape: 'trap', w: 2.3, d: 5.2, ht: 5.9 },   // TEMPLE 4
      { type: 'mdorito', x: 35, y: 37.5, rot: 120, shape: 'tri', w: 6.2, d: 6.2, ht: 8.8 },   // D3
      { type: 'temple', x: -50.4, y: 35, rot: 90, shape: 'trap', w: 4.2, d: 3, ht: 7.6, label: 'KNUCKLE 2' },   // KNUCKLE 2
      { type: 'can', x: 22.5, y: 30, rot: 0, shape: 'circle', r: 2.28, ht: 6.5 },   // CAN 2
      { type: 'snake', x: -45, y: 28.8, rot: 90, shape: 'rect', w: 12.5, h: 2.3, ht: 2.3 },   // S3
      { type: 'temple', x: 45, y: 27.5, rot: 150, shape: 'rect', w: 3.9, h: 6, ht: 7.5 },   // TEMPLE 5
      { type: 'cake', x: -49.7, y: 22.5, rot: 90, shape: 'rect', w: 4.2, h: 3, ht: 7, label: 'KNUCKLE 3' },   // KNUCKLE 3
      { type: 'temple', x: 0, y: 20, rot: 105, shape: 'trap', w: 4.4, d: 3.2, ht: 8.8 },   // TEMPLE 6
      { type: 'snake', x: -45, y: 15, rot: 90, shape: 'rect', w: 15, h: 2.3, ht: 2.3 },   // S4
      { type: 'can', x: 32.5, y: 10, rot: 0, shape: 'circle', r: 1.66, ht: 5.3 },   // CAN 3
      { type: 'cake', x: -49.7, y: 7.5, rot: 90, shape: 'rect', w: 4.2, h: 3, ht: 7, label: 'KNUCKLE 4' },   // KNUCKLE 4
      { type: 'brick', x: -3.8, y: 7.5, rot: 76, shape: 'rect', w: 10.3, h: 2, ht: 2 },   // BRICK 1
      { type: 'brick', x: 3.8, y: 7.5, rot: 104, shape: 'rect', w: 10.3, h: 2, ht: 2 },   // BRICK 2
      { type: 'mdorito', x: 47.5, y: 7.5, rot: 135, shape: 'tri', w: 5.4, d: 5.4, ht: 8.8 },   // D50
      { type: 'snake', x: -45, y: 0, rot: 90, shape: 'rect', w: 15, h: 2.3, ht: 2.3, mid: true },   // S50 · on the 50
      { type: 'can', x: -32.5, y: 0, rot: 0, shape: 'circle', r: 1.75, ht: 5.1, mid: true, label: '50 CAN' },   // 50 CAN · on the 50
      { type: 'temple', x: -15, y: 0, rot: 90, shape: 'rect', w: 5.8, h: 9.6, ht: 5.2, mid: true, label: 'CENTER S' },   // CENTER S · on the 50
      { type: 'can', x: 0, y: 0, rot: 0, shape: 'circle', r: 1.44, ht: 4.4, mid: true, label: 'CENTER' },   // CENTER · on the 50
      { type: 'temple', x: 15, y: 0, rot: 90, shape: 'rect', w: 5.8, h: 9.6, ht: 5.2, mid: true, label: 'CENTER D' },   // CENTER D · on the 50
      { type: 'temple', x: -45, y: -67.9, rot: 90, shape: 'trap', w: 4, d: 4, ht: 6.3, solo: true, label: 'SC' }    // SC · their half only
    ]
  };

  var FIELDS = {
    list: ['maui', 'sunol'],
    maui: {
      id: 'maui', name: 'MAUI', title: 'Maui Paintball · Olowalu speedball field',
      layout: MAUI, mapped: false,
      note: 'From photo models (about 1.5 ft off), never measured: check the bunkers on site.',
      lensNote: 'MAP NOT MEASURED',
      breakout: ['S1', 'D1', 'D2', 'HOME', 'SC']
    },
    sunol: {
      id: 'sunol', name: 'SUNOL', title: 'Sunol Paintball · turf speedball field',
      layout: SUNOL, mapped: false,
      note: 'From photo models (about 2 ft off), never measured: check the bunkers on site.',
      lensNote: 'MAP NOT MEASURED',
      breakout: ['S1', 'D1', 'D2', 'HOME', 'KNUCKLE 1']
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
