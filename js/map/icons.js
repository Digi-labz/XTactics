// XTactics - marker artwork: ATAK-style tactical shapes + emoji icon catalog.
'use strict';

const SHAPES = ['pin', 'circle', 'square', 'star', 'triangle'];

// Icon catalog: category -> [ [emoji, search-words], ... ]
const ICON_CATALOG = {
  'Tactical': [
    ['🎯', 'target objective mark x'],
    ['⚔️', 'crossed swords fight battle'],
    ['🛡️', 'shield defend boundary'],
    ['💥', 'blast bang explosion'],
    ['☠️', 'skull dead danger'],
    ['⚠️', 'warning caution hazard'],
    ['❗', 'alert important exclaim'],
    ['❌', 'x mark no gone'],
    ['✅', 'check done yes clear'],
    ['⛔', 'no banned closed gate'],
    ['➕', 'plus add mark'],
    ['➖', 'minus less'],
    ['➡️', 'arrow direction east'],
    ['↩️', 'arrow return back'],
    ['🔀', 'crossroads split junction'],
    ['🔃', 'loop circle around'],
    ['📌', 'pin tack spot'],
    ['🔖', 'bookmark flag marker'],
    ['🚩', 'flag red marker'],
    ['♟️', 'chess position spot'],
    ['🧭', 'compass bearing nav'],
    ['⏱️', 'time clock watch'],
    ['👀', 'eyes watch scout'],
    ['👣', 'tracks sign trail']
  ],
  'Hunt & Farm': [
    ['🦌', 'deer buck whitetail antler'],
    ['🐗', 'pig feral hog boar wild'],
    ['🐖', 'pig domestic sow'],
    ['🐄', 'cattle cow dairy'],
    ['🐂', 'cattle bull ox steer'],
    ['🐃', 'cattle buffalo water'],
    ['🐔', 'chicken hen'],
    ['🐓', 'chicken rooster cock'],
    ['🐣', 'chick baby chicken'],
    ['🦃', 'turkey gobbler'],
    ['🐑', 'sheep lamb ewe'],
    ['🐐', 'goat'],
    ['🐴', 'horse'],
    ['🫏', 'donkey mule'],
    ['🐇', 'rabbit bunny cottontail'],
    ['🐕', 'dog hound'],
    ['🐈', 'cat'],
    ['🥚', 'egg'],
    ['🌽', 'corn feed'],
    ['🌾', 'wheat grain field'],
    ['🚜', 'tractor farm'],
    ['🏚️', 'barn old house']
  ],
  'Wild animals': [
    ['🦊', 'fox'],
    ['🐺', 'wolf coyote'],
    ['🐻', 'bear'],
    ['🦬', 'buffalo bison'],
    ['🦙', 'llama alpaca'],
    ['🦔', 'hedgehog'],
    ['🐿️', 'squirrel chipmunk'],
    ['🦫', 'beaver'],
    ['🦡', 'badger'],
    ['🫎', 'moose elk'],
    ['🦣', 'mammoth'],
    ['🦇', 'bat'],
    ['🫐', 'berries blueberry']
  ],
  'Birds & water': [
    ['🦆', 'duck mallard'],
    ['🪿', 'goose'],
    ['🦢', 'swan'],
    ['🦉', 'owl'],
    ['🦅', 'eagle hawk'],
    ['🪶', 'feather'],
    ['🐦', 'bird'],
    ['🦩', 'flamingo'],
    ['🐢', 'turtle snapper cooter'],
    ['🐊', 'gator alligator'],
    ['🐍', 'snake'],
    ['🦎', 'lizard'],
    ['🐸', 'frog bullfrog'],
    ['🐟', 'fish'],
    ['🦈', 'shark'],
    ['🦞', 'lobster crawfish'],
    ['🦀', 'crab'],
    ['🪱', 'worm bait'],
    ['💧', 'water drop spring'],
    ['🌊', 'wave river current']
  ],
  'Outdoors': [
    ['🌲', 'pine tree evergreen timber'],
    ['🌳', 'tree oak grove'],
    ['🌴', 'palm'],
    ['🌵', 'cactus'],
    ['🍁', 'leaf fall autumn'],
    ['🌻', 'sunflower plot'],
    ['⛰️', 'mountain hill ridge'],
    ['🏞️', 'landscape valley'],
    ['⛺', 'tent camp'],
    ['🏕️', 'camp camping base'],
    ['🔥', 'fire campfire'],
    ['🪵', 'wood logs'],
    ['🪨', 'rock boulder'],
    ['❄️', 'snow ice'],
    ['☀️', 'sun sunny'],
    ['🌧️', 'rain'],
    ['⚡', 'lightning storm'],
    ['🌫️', 'fog mist'],
    ['🌈', 'rainbow']
  ],
  'Places': [
    ['🏠', 'home house'],
    ['🏡', 'house yard'],
    ['⛪', 'church'],
    ['🏫', 'school'],
    ['🏥', 'hospital'],
    ['🏪', 'store shop'],
    ['⛽', 'gas fuel'],
    ['🏭', 'factory plant'],
    ['🌉', 'bridge'],
    ['🛣️', 'highway road'],
    ['🚧', 'construction roadwork closed'],
    ['⚓', 'anchor dock'],
    ['🏁', 'finish start gate'],
    ['🪧', 'sign'],
    ['🚻', 'restroom'],
    ['🅿️', 'parking'],
    ['🗑️', 'trash dump']
  ],
  'Vehicles & gear': [
    ['🚗', 'car'],
    ['🚙', 'suv 4x4'],
    ['🚚', 'truck semi'],
    ['🛻', 'pickup'],
    ['🏍️', 'motorcycle'],
    ['🚲', 'bike bicycle'],
    ['🛴', 'scooter'],
    ['✈️', 'plane'],
    ['🚁', 'helicopter'],
    ['🚤', 'boat speedboat'],
    ['🛶', 'canoe kayak'],
    ['⛵', 'sailboat'],
    ['🎣', 'fishing rod'],
    ['🏹', 'bow archery'],
    ['🪝', 'hook'],
    ['🥾', 'boots hike'],
    ['🎒', 'pack backpack'],
    ['🔦', 'flashlight light'],
    ['🪤', 'trap cage'],
    ['🪣', 'bucket'],
    ['⛏️', 'pick mine'],
    ['🪓', 'axe'],
    ['🔧', 'wrench fix'],
    ['🔑', 'key gate'],
    ['📦', 'box package'],
    ['📷', 'camera photo trail'],
    ['💣', 'bomb dropped'],
    ['🩸', 'blood'],
    ['🦴', 'bone'],
    ['🥩', 'meat venison'],
    ['💰', 'money cash'],
    ['🏆', 'trophy win'],
    ['📞', 'phone call']
  ]
};

// flatten: emoji -> search words, and ordered unique emoji list
const ICON_LIST = [];
const ICON_WORDS = {};
Object.keys(ICON_CATALOG).forEach(cat => {
  ICON_CATALOG[cat].forEach(([em, words]) => {
    if (!ICON_WORDS[em]) { ICON_LIST.push(em); ICON_WORDS[em] = cat + ' ' + words; }
  });
});
const ICON_CATS = Object.keys(ICON_CATALOG);

// Tactical marker bodies (ATAK-style: dark core, bright coloured frame, crosshair glyph).
// withGlyph=false when an emoji icon is overlaid on the dark core.
// 'event' is the diamond used for event pins (not offered in the style picker).
function shapeSvg(shape, color, withGlyph) {
  if (withGlyph === undefined) withGlyph = true;
  const edge = 'stroke="rgba(0,0,0,0.55)" stroke-width="1"';
  const core = '#0b1118';
  const ring = 'fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="0.75"';
  const cross = (cx, cy) => withGlyph
    ? '<g stroke="' + color + '" stroke-width="1.5" stroke-linecap="round" fill="none">' +
      '<path d="M' + cx + ' ' + (cy - 7) + 'v4M' + cx + ' ' + (cy + 3) + 'v4M' + (cx - 7) + ' ' + cy + 'h4M' + (cx + 3) + ' ' + cy + 'h4"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="1.1" fill="' + color + '" stroke="none"/></g>'
    : '';
  const dot = (cx, cy, r) => withGlyph ? '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + color + '"/>' : '';
  const svg = (vb, w, h, inner) => '<svg class="tk-svg" viewBox="' + vb + '" width="' + w + '" height="' + h + '">' + inner + '</svg>';
  switch (shape) {
    case 'pin':
      return svg('0 0 32 44', 32, 44,
        '<path d="M16 1C8 1 2 7.5 2 15.5 2 26 13 33.5 16 43 19 33.5 30 26 30 15.5 30 7.5 24 1 16 1Z" fill="' + color + '" ' + edge + '/>' +
        '<circle cx="16" cy="15" r="10" fill="' + core + '"/><circle cx="16" cy="15" r="10" ' + ring + '/>' + cross(16, 15));
    case 'circle':
      return svg('0 0 32 32', 32, 32,
        '<circle cx="16" cy="16" r="14" fill="' + color + '" ' + edge + '/>' +
        '<circle cx="16" cy="16" r="10" fill="' + core + '"/><circle cx="16" cy="16" r="10" ' + ring + '/>' + cross(16, 16));
    case 'square':
      return svg('0 0 32 32', 32, 32,
        '<rect x="2" y="2" width="28" height="28" rx="2.5" fill="' + color + '" ' + edge + '/>' +
        '<rect x="5.5" y="5.5" width="21" height="21" rx="1.5" fill="' + core + '"/>' +
        '<rect x="5.5" y="5.5" width="21" height="21" rx="1.5" ' + ring + '/>' + cross(16, 16));
    case 'star':
      return svg('0 0 32 32', 32, 32,
        '<path d="M16 2 L20.2 11.3 L30 12 L22.6 18.4 L25 28 L16 22.8 L7 28 L9.4 18.4 L2 12 L11.8 11.3 Z" fill="' + color + '" stroke="rgba(0,0,0,0.55)" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<circle cx="16" cy="16.5" r="5" fill="' + core + '"/>' + dot(16, 16.5, 1.5));
    case 'event':
      return svg('0 0 32 32', 32, 32,
        '<path d="M16 1.5 L30.5 16 L16 30.5 L1.5 16 Z" fill="' + color + '" stroke="rgba(0,0,0,0.6)" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<path d="M16 6.5 L25.5 16 L16 25.5 L6.5 16 Z" fill="' + core + '"/>' +
        (withGlyph ? '<path d="M16 11v6" stroke="' + color + '" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="20.5" r="1.3" fill="' + color + '"/>' : ''));
    default: // triangle
      return svg('0 0 32 32', 32, 32,
        '<path d="M16 2.5 L30.5 29 L1.5 29 Z" fill="' + color + '" stroke="rgba(0,0,0,0.55)" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<path d="M16 10 L24 24.5 L8 24.5 Z" fill="' + core + '"/>' + dot(16, 20, 1.6));
  }
}

/** Small version of a shape for buttons (20px wide). */
function shapeSvgSmall(shape, color) {
  return shapeSvg(shape, color).replace(/width="32" height="(44|32)"/, (m, h) => 'width="20" height="' + (h === '44' ? 27 : 20) + '"');
}

/** Leaflet icon for a pin. Global pins get a globe badge, shared pins a small sender badge. */
function iconFor(pin) {
  const shape = pin.ev ? 'event' : (pin.shape || 'pin');
  const color = pin.ev ? '#f59e0b' : (pin.color || COLORS[0][1]);
  const isPin = shape === 'pin';
  const h = isPin ? 44 : 32;
  let html = '<span class="tk-pin' + (pin.ev ? ' xt-ev-pin' : '') + '" style="width:32px;height:' + h + 'px">' + shapeSvg(shape, color, !pin.icon);
  if (pin.icon) html += '<span class="tk-emoji-abs" style="top:7px;font-size:' + (isPin ? 13 : 15) + 'px">' + pin.icon + '</span>';
  if (pin.global) html += '<span class="xt-badge xt-badge-g" title="Global pin">G</span>';
  else if (pin.src) html += '<span class="xt-badge" title="Shared by ' + esc(pin.owner || '') + '">' + esc((pin.owner || '?').charAt(0).toUpperCase()) + '</span>';
  if (pinUnlocked(pin)) html += '<span class="xt-badge xt-badge-lock" title="Unlocked - drag to move">&#8596;</span>';
  html += '</span>';
  return L.divIcon({ html, className: 'tk-divicon', iconSize: [32, h], iconAnchor: [16, h - 1], popupAnchor: [0, -(h - 2)] });
}
