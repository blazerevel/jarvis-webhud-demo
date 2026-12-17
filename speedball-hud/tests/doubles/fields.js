// TEST DOUBLE: a small stand-in for public/fields.js with the shapes of SPEC.md. Used only by the HUD checks.
/* Two made-up fields, so the checks do not depend on the real maps:
   maui  = the practice template's size and bunkers, measured (mapped:true)
   sunol = a smaller field with other bunkers, NOT measured (mapped:false, with a note for the lens) */
(function () {
  'use strict';
  var mauiLayout = { name: 'Maui (stand-in)', width: 120, length: 150, pieces: [
    { type: 'snake', x: -48, y: 25, rot: 90 }, { type: 'snake', x: -48, y: 15, rot: 90 }, { type: 'snake', x: -48, y: 5, rot: 90 },
    { type: 'gbrick', x: 0, y: 0, rot: 0, mid: true, label: 'CENTER' },
    { type: 'mdorito', x: 48, y: 0, rot: 0, mid: true },
    { type: 'dorito', x: 40, y: 50, rot: 0 }, { type: 'dorito', x: 46, y: 30, rot: 0 }, { type: 'dorito', x: 42, y: 14, rot: 0 },
    { type: 'can', x: 52, y: 62, label: 'DC' }, { type: 'can', x: 0, y: 58, label: 'HOME' },
    { type: 'temple', x: -36, y: 52, rot: 0, label: 'SC' }, { type: 'temple', x: 16, y: 40, rot: 0, label: 'MT' },
    { type: 'cake', x: -18, y: 34 }, { type: 'brick', x: -8, y: 18, rot: 0 }, { type: 'tree', x: 24, y: 9 },
    { type: 'maya', x: -28, y: 12, rot: 0 } ] };
  var sunolLayout = { name: 'Sunol (stand-in)', width: 100, length: 130, pieces: [
    { type: 'snake', x: -40, y: 22, rot: 90 }, { type: 'snake', x: -40, y: 6, rot: 90 },
    { type: 'gbrick', x: 0, y: 0, rot: 0, mid: true, label: 'CENTER' },
    { type: 'dorito', x: 36, y: 42, rot: 0 }, { type: 'dorito', x: 38, y: 20, rot: 0 }, { type: 'mdorito', x: 40, y: 0, rot: 0, mid: true },
    { type: 'can', x: 0, y: 50, label: 'HOME' }, { type: 'temple', x: -26, y: 44, rot: 0, label: 'SC' }, { type: 'cake', x: 14, y: 30 } ] };
  var FIELDS = {
    list: ['maui', 'sunol'],
    maui: { id: 'maui', name: 'MAUI', title: 'Maui Paintball · Olowalu', layout: mauiLayout, mapped: true, note: '' },
    sunol: { id: 'sunol', name: 'SUNOL', title: 'Sunol Paintball', layout: sunolLayout, mapped: false,
      note: 'Sizes and bunker positions are estimates. Fix them on site in the editor.', lensNote: 'MAP NOT MEASURED' }
  };
  if (typeof module === 'object' && module && module.exports) module.exports = FIELDS;
  if (typeof window !== 'undefined') window.FIELDS = FIELDS;
})();
