/* The two fields Blaze plays, as layouts FIELD.load() accepts (see field.js for the format).
   Units: feet. Origin: field center. x+ = dorito side, x- = snake side, y+ = toward OUR base.
   Each layout holds OUR half (y >= 0); field.js mirrors it onto their half. `mid: true` = one piece on the 50.

   NEITHER FIELD HAS BEEN MEASURED ON SITE. `mapped: false` means: sizes and bunker positions are estimates,
   the HUD must say so (lensNote), and the map is to be fixed on site in the editor. docs/FIELDS.md has the
   sources, every guess, every difference from the source data, the bunker names and the on-site procedure.

   MAUI   the far half of the iPhone app's Maui v4 model (bunkers SEEN in an Oct 2026 video), copied onto
          both halves because this format can only mirror. The app's 180-degree copies are not used.
          Size 100 x 130 ft is read off the public satellite view (+-10 ft); the app drew it at a 120 x 150 demo scale.
   SUNOL  fitted in one frame of a drone video of the turf field that Blaze sent (about a year old), scaled from the
          football markings on the turf, each pair across the 50 averaged (they agree to 2.1 ft median, 3.5 ft at worst).
          120 x 151 ft. A public aerial photo shows a different layout, so this field gets re-set: check it on site.

   Both layouts come back unchanged from FIELD.validate(), so
     JSON.stringify(FIELD.validate(roomLayout)) === JSON.stringify(FIELDS.maui.layout)
   tells the HUD that a room is still on the untouched estimate. tests/test_fields.js checks all of this. */
(function () {
  'use strict';

  // Maui Paintball, Olowalu: speedball field. Comment = callout name · id in the app's model (· what was moved).
  var MAUI = {
    name: 'Maui speedball · video estimate, not measured', width: 100, length: 130,
    pieces: [
      { type: 'can',     x: 19.2,  y: 60.5, rot: 0 },                               // CAN 1 · E401 · 1 ft toward the 50
      { type: 'brick',   x: -0.4,  y: 56.6, rot: 0, label: 'HOME' },                // HOME · E406
      { type: 'temple',  x: -1.1,  y: 48.5, rot: 0 },                               // TEMPLE 1 · E407
      { type: 'dorito',  x: 33,    y: 47.7, rot: 0 },                               // D1 · E402
      { type: 'dorito',  x: 38.1,  y: 41.5, rot: 0 },                               // D2 · E403
      { type: 'can',     x: -13.9, y: 41.2, rot: 0 },                               // CAN 2 · E408
      { type: 'can',     x: -30.4, y: 39.5, rot: 0 },                               // CAN 3 · E431
      { type: 'can',     x: 6.7,   y: 36.8, rot: 0 },                               // CAN 4 · E409
      { type: 'dorito',  x: 41,    y: 34.3, rot: 0 },                               // D3 · E404
      { type: 'cake',    x: -4.5,  y: 33.8, rot: 0 },                               // CAKE 1 · E410
      { type: 'temple',  x: 28.5,  y: 28.6, rot: 0 },                               // TEMPLE 2 · E412 (far end of beam SB1)
      { type: 'cake',    x: 37.7,  y: 24.1, rot: 0 },                               // CAKE 2 · E414
      { type: 'can',     x: -16.1, y: 23.3, rot: 0 },                               // CAN 5 · E426
      { type: 'snake',   x: 27.9,  y: 20.7, rot: 86, label: 'BEAM 1' },             // BEAM 1 · E4B1 (SB1), 10 ft of it
      { type: 'cake',    x: 42.5,  y: 20.2, rot: 0 },                               // CAKE 3 · E405
      { type: 'snake',   x: -41.7, y: 20,   rot: 90 },                              // S1 · E4B2 (ZB-A)
      { type: 'cake',    x: 10.4,  y: 19.9, rot: 0 },                               // CAKE 4 · E417
      { type: 'cake',    x: -2.2,  y: 18.2, rot: 0 },                               // CAKE 5 · E418 · 2.5 ft toward the snake side
      { type: 'brick',   x: 3.4,   y: 17.2, rot: 0 },                               // BRICK 1 · E411
      { type: 'can',     x: -12.9, y: 17,   rot: 0 },                               // CAN 6 · E427
      { type: 'can',     x: 30.8,  y: 16.6, rot: 0 },                               // CAN 7 · E416
      { type: 'cake',    x: 39.1,  y: 16.5, rot: 0 },                               // CAKE 6 · E415
      { type: 'brick',   x: -5.5,  y: 10.9, rot: 0 },                               // BRICK 2 · E419
      { type: 'snake',   x: 27.1,  y: 10.7, rot: 86, label: 'BEAM 2' },             // BEAM 2 · E4B1 (SB1), 10 ft of it
      { type: 'snake',   x: -41.7, y: 10,   rot: 90 },                              // S2 · E4B2 (ZB-A)
      { type: 'brick',   x: -46.5, y: 8.3,  rot: 90, label: 'WING' },               // WING · E438 + E439 · 1.5 ft outward
      { type: 'dorito',  x: 40.8,  y: 3.8,  rot: 0 },                               // D4 · E422
      { type: 'temple',  x: -47.4, y: 0,    rot: 0, mid: true, label: 'CUBE' },     // CUBE · E437 · onto the 50, 1 ft outward
      { type: 'snake',   x: -41.3, y: 0,    rot: 90, mid: true },                   // S50 · E4B3 (ZB-B)
      { type: 'brick',   x: -38.6, y: 0,    rot: 90, mid: true, label: 'WING 50' }, // WING 50 · E440 · onto the 50, 0.8 ft inward
      { type: 'can',     x: -14,   y: 0,    rot: 0, mid: true },                    // CAN 8 · E436 · onto the 50
      { type: 'cake',    x: 2.7,   y: 0,    rot: 0, mid: true, label: 'CENTER' },   // CENTER · E428 · onto the 50
      { type: 'temple',  x: 26.3,  y: 0,    rot: 0, mid: true }                     // TEMPLE 3 · E413 · onto the 50 (near end of SB1)
    ]
  };

  // Sunol Paintball: turf speedball field, from the drone frame Blaze sent. Comment = callout name · what it is in the frame.
  var SUNOL = {
    name: 'Sunol speedball · drone photo, not measured', width: 120, length: 151,
    pieces: [
      { type: 'brick',   x: -37.5, y: 57.7, rot: 8, label: 'SC' },                   // SC · brick across the end of the snake · moved 0.2 ft toward our base
      { type: 'snake',   x: -39.5, y: 51,   rot: 90 },                               // S1 · snake beam 1
      { type: 'dorito',  x: -44,   y: 43.9, rot: -17, label: 'KNUCKLE 1' },          // KNUCKLE 1 · low three-sided block on the outside of the snake · moved 2 ft outward and 0.6 ft toward the 50
      { type: 'snake',   x: -39.5, y: 39,   rot: 90 },                               // S2 · snake beam 2
      { type: 'brick',   x: -42.5, y: 32,   rot: 3, label: 'KNUCKLE 2' },            // KNUCKLE 2 · brick across the snake, sticking out toward the net
      { type: 'snake',   x: -39.5, y: 25.5, rot: 90 },                               // S3 · snake beam 3
      { type: 'tree',    x: -42.5, y: 20.5, rot: 0, label: 'KNUCKLE 3' },            // KNUCKLE 3 · tall box about 3.7 ft square on the outside of the snake (catalog has no small box: the 3.3 ft round Tree is the nearest size)
      { type: 'snake',   x: -39.5, y: 15.5, rot: 90 },                               // S4 · snake beam 4
      { type: 'tree',    x: -42.5, y: 7,    rot: 0, label: 'KNUCKLE 4' },            // KNUCKLE 4 · tall box about 3.7 ft square on the outside of the snake, the last cover before the 50
      { type: 'snake',   x: -39.5, y: 5,    rot: 90 },                               // S50 · snake beam 5, ends on the 50
      { type: 'temple',  x: -20.5, y: 63,   rot: 0, label: 'TOWER' },                // TOWER · tall temple (about 7.5 ft high)
      { type: 'temple',  x: 0,     y: 63.5, rot: 0, label: 'HOME' },                 // HOME · temple 12 ft in front of the start brick
      { type: 'can',     x: 20,    y: 64,   rot: 0, label: 'BACK CAN' },             // BACK CAN · can
      { type: 'brick',   x: -7,    y: 46,   rot: -1 },                               // BRICK · two-tone brick, long side across the field
      { type: 'temple',  x: -28,   y: 34.5, rot: 0, label: 'TEMPLE' },               // TEMPLE · temple
      { type: 'can',     x: 21,    y: 26.5, rot: 0 },                                // CAN · auto name CAN
      { type: 'mdorito', x: 35.5,  y: 60,   rot: -43 },                              // D1 · medium dorito
      { type: 'dorito',  x: 45.5,  y: 46.5, rot: 35 },                               // D2 · small dorito
      { type: 'mdorito', x: 34,    y: 34,   rot: 55 },                               // D3 · medium dorito
      { type: 'temple',  x: 42,    y: 25,   rot: 0, label: 'BOX' },                  // BOX · upright box about 5 x 3 ft and 6.5 ft tall
      { type: 'mdorito', x: 44.5,  y: 6.5,  rot: 43 },                               // D4 · medium dorito next to the 50
      { type: 'gbrick',  x: 10.4,  y: 0,    rot: 0, mid: true, label: 'CENTER D' },  // CENTER D · big brick on the 50, dorito side of the centre · moved 0.4 ft outward
      { type: 'gbrick',  x: -11.8, y: 0,    rot: 0, mid: true, label: 'CENTER S' },  // CENTER S · big brick on the 50, snake side of the centre · moved 0.3 ft outward
      { type: 'temple',  x: 0,     y: 13.9, rot: 0, label: 'CENTER' },               // CENTER · temple at the point of the centre diamond that faces each base · moved 0.4 ft toward our base
      { type: 'snake',   x: 3.5,   y: 6.5,  rot: -58, label: 'BEAM D' },             // BEAM D · beam of the centre diamond, dorito side
      { type: 'snake',   x: -4,    y: 6,    rot: 54, label: 'BEAM S' },              // BEAM S · beam of the centre diamond, snake side
      { type: 'tree',    x: 0.5,   y: 0,    rot: 0, mid: true, label: 'MID CAN' },   // MID CAN · small can in the middle of the diamond
      { type: 'tree',    x: -29,   y: 0,    rot: 0, mid: true, label: '50 CAN' },    // 50 CAN · small can on the 50, 10 ft inside the snake
      { type: 'tree',    x: 30,    y: 9.5,  rot: 0, label: 'MINI CAN' }              // MINI CAN · small can by the dorito-side 50; ours stands 14 ft from the 50, theirs 5 ft
    ]
  };

  var FIELDS = {
    list: ['maui', 'sunol'],
    maui: {
      id: 'maui', name: 'MAUI', title: 'Maui Paintball · Olowalu speedball field',
      layout: MAUI, mapped: false,
      note: 'Rough map from an Oct 2026 video, never measured: check every bunker on site.',
      lensNote: 'MAP NOT MEASURED'
    },
    sunol: {
      id: 'sunol', name: 'SUNOL', title: 'Sunol Paintball · turf speedball field',
      layout: SUNOL, mapped: false,
      note: 'Traced from your drone video frame, never measured: check the bunkers on site.',
      lensNote: 'MAP NOT MEASURED'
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
