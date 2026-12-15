import type { InkMode, ProjectionMode, Vec3Tuple } from '../store/useTattooStore';

export interface SampleTattoo {
  id: string;
  name: string;
  shortName: string;
  svg: string;
  defaultScale: number;
  defaultPosition: Vec3Tuple;
  defaultNormal: Vec3Tuple;
  defaultProjection?: ProjectionMode;
  defaultInkMode?: InkMode;
}

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const ROSE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520" width="400" height="520">
  <rect width="400" height="520" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <!-- Rose head -->
    <path d="M200,148 C186,136 188,118 202,116 C216,115 222,130 214,142 C205,156 180,158 172,140 C164,120 180,96 206,96 C234,96 248,120 240,146 C230,174 188,184 162,166 C138,148 136,108 160,84 C186,58 232,62 256,88 C280,114 278,160 250,188 C222,216 170,218 140,190" stroke-width="5.5"/>
    <path d="M140,190 C114,164 114,118 136,88 C154,64 182,50 212,52" stroke-width="5"/>
    <path d="M258,92 C282,102 296,130 288,162 C280,194 252,216 218,224 C184,232 146,218 128,192" stroke-width="5.5"/>
    <path d="M132,140 C112,150 108,182 126,204 C144,226 178,236 208,230" stroke-width="4.5"/>
    <!-- Inner shading lines -->
    <path d="M178,108 L184,116 M224,106 L218,115 M246,136 L236,140 M154,146 L165,144 M200,196 L200,212 M168,186 L160,200 M234,186 L242,198" stroke-width="2.5"/>
    <!-- Calyx -->
    <path d="M180,228 L162,262 L192,246 L200,274 L210,246 L238,262 L220,228" stroke-width="4.5" fill="#111111"/>
    <!-- Stem & Thorns -->
    <path d="M200,250 C196,315 206,390 198,478" stroke-width="6"/>
    <path d="M198,300 L182,310 L198,318 Z" fill="#111111" stroke-width="3"/>
    <path d="M202,374 L218,384 L201,392 Z" fill="#111111" stroke-width="3"/>
    <path d="M199,432 L185,442 L198,448 Z" fill="#111111" stroke-width="3"/>
    <!-- Left Leaf -->
    <path d="M196,338 C148,332 108,304 94,274 C132,276 172,298 196,338 Z" stroke-width="5"/>
    <path d="M194,336 C160,318 130,300 104,280" stroke-width="3"/>
    <path d="M158,316 L146,298 M140,306 L128,290 M158,316 L138,322" stroke-width="2.5"/>
    <!-- Right Leaf -->
    <path d="M202,356 C252,348 294,316 308,284 C268,288 228,312 202,356 Z" stroke-width="5"/>
    <path d="M204,354 C240,334 270,314 298,292" stroke-width="3"/>
    <path d="M242,332 L254,314 M262,320 L274,304 M242,332 L264,336" stroke-width="2.5"/>
    <!-- Dotwork accents -->
    <circle cx="116" cy="234" r="3.5" fill="#111111"/>
    <circle cx="288" cy="222" r="3.5" fill="#111111"/>
    <circle cx="152" cy="402" r="3" fill="#111111"/>
    <circle cx="246" cy="414" r="3" fill="#111111"/>
  </g>
</svg>
`;

const MOTH_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 380" width="480" height="380">
  <rect width="480" height="380" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <!-- Upper Wings -->
    <path d="M226,158 C184,96 106,58 44,74 C28,118 48,184 114,208 C154,222 196,214 224,196 Z" stroke-width="6"/>
    <path d="M254,158 C296,96 374,58 436,74 C452,118 432,184 366,208 C326,222 284,214 256,196 Z" stroke-width="6"/>
    <!-- Inner Upper Wing Patterns -->
    <path d="M214,166 C176,118 118,86 68,94 C60,126 78,170 128,188 C160,198 190,194 212,182" stroke-width="3.5"/>
    <path d="M266,166 C304,118 362,86 412,94 C420,126 402,170 352,188 C320,198 290,194 268,182" stroke-width="3.5"/>
    <circle cx="122" cy="136" r="24" stroke-width="4.5"/>
    <circle cx="122" cy="136" r="11" fill="#111111"/>
    <circle cx="358" cy="136" r="24" stroke-width="4.5"/>
    <circle cx="358" cy="136" r="11" fill="#111111"/>
    <path d="M84,112 L98,120 M76,138 L92,138 M88,162 L102,154" stroke-width="3"/>
    <path d="M396,112 L382,120 M404,138 L388,138 M392,162 L378,154" stroke-width="3"/>
    <!-- Lower Wings -->
    <path d="M224,200 C172,216 112,238 114,284 C116,320 158,330 192,306 C210,292 220,268 228,242 Z" stroke-width="5.5"/>
    <path d="M256,200 C308,216 368,238 366,284 C364,320 322,330 288,306 C270,292 260,268 252,242 Z" stroke-width="5.5"/>
    <path d="M214,218 C176,232 138,250 140,278 C142,298 166,304 186,288" stroke-width="3"/>
    <path d="M266,218 C304,232 342,250 340,278 C338,298 314,304 294,288" stroke-width="3"/>
    <circle cx="164" cy="274" r="9" fill="#111111"/>
    <circle cx="316" cy="274" r="9" fill="#111111"/>
    <!-- Body & Thorax -->
    <ellipse cx="240" cy="166" rx="18" ry="26" fill="#111111"/>
    <path d="M226,192 C222,232 228,278 240,308 C252,278 258,232 254,192 Z" stroke-width="5" fill="#111111"/>
    <!-- Skull / Crescent mark on thorax -->
    <circle cx="240" cy="162" r="8" fill="#ffffff" stroke="none"/>
    <circle cx="237" cy="161" r="2" fill="#111111" stroke="none"/>
    <circle cx="243" cy="161" r="2" fill="#111111" stroke="none"/>
    <!-- Body stripes -->
    <path d="M228,214 L252,214 M229,234 L251,234 M231,254 L249,254 M234,274 L246,274" stroke="#ffffff" stroke-width="2.5"/>
    <!-- Antennae & Star -->
    <path d="M232,140 C222,110 202,90 184,88" stroke-width="4"/>
    <path d="M248,140 C258,110 278,90 296,88" stroke-width="4"/>
    <path d="M240,36 L246,56 L266,62 L246,68 L240,88 L234,68 L214,62 L234,56 Z" fill="#111111"/>
    <circle cx="240" cy="336" r="5" fill="#111111"/>
  </g>
</svg>
`;

const SERPENT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 540" width="380" height="540">
  <rect width="380" height="540" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <!-- Crescent Moon behind -->
    <path d="M232,88 A116,116 0 1,0 232,300 A86,86 0 1,1 232,88 Z" stroke-width="5"/>
    <!-- Coiling Serpent Body -->
    <path d="M192,72 C258,96 274,158 210,202 C132,254 114,310 198,354 C264,388 262,442 194,478" stroke-width="34" stroke="#111111"/>
    <path d="M192,72 C258,96 274,158 210,202 C132,254 114,310 198,354 C264,388 262,442 194,478" stroke-width="22" stroke="#ffffff"/>
    <!-- Dorsal Pattern -->
    <path d="M192,72 C258,96 274,158 210,202 C132,254 114,310 198,354 C264,388 262,442 194,478" stroke-width="7" stroke="#111111" stroke-dasharray="10 14"/>
    <!-- Serpent Head -->
    <path d="M196,42 C214,48 220,66 206,82 C192,94 172,90 166,74 C162,58 176,42 196,42 Z" fill="#111111" stroke-width="4"/>
    <circle cx="182" cy="60" r="3" fill="#ffffff" stroke="none"/>
    <circle cx="198" cy="58" r="3" fill="#ffffff" stroke="none"/>
    <!-- Forked Tongue -->
    <path d="M180,44 L172,26 M172,26 L162,18 M172,26 L178,14" stroke-width="3"/>
    <!-- Tail Tip -->
    <path d="M196,478 C172,490 156,502 150,518" stroke-width="7"/>
    <!-- Celestial Stars -->
    <path d="M294,104 L299,118 L313,123 L299,128 L294,142 L289,128 L275,123 L289,118 Z" fill="#111111"/>
    <path d="M88,380 L92,392 L104,396 L92,400 L88,412 L84,400 L72,396 L84,392 Z" fill="#111111"/>
    <circle cx="298" cy="300" r="4.5" fill="#111111"/>
    <circle cx="96" cy="212" r="4.5" fill="#111111"/>
  </g>
</svg>
`;

const DAGGER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 540" width="360" height="540">
  <rect width="360" height="540" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <!-- Pommel & Handle -->
    <circle cx="180" cy="62" r="18" stroke-width="5.5" fill="#111111"/>
    <circle cx="180" cy="62" r="7" fill="#ffffff" stroke="none"/>
    <path d="M168,80 L192,80 L188,162 L172,162 Z" stroke-width="5" fill="#111111"/>
    <path d="M170,100 L190,112 M171,122 L189,134 M172,144 L188,154" stroke="#ffffff" stroke-width="3"/>
    <!-- Guard -->
    <path d="M108,164 C132,178 156,184 180,184 C204,184 228,178 252,164 C244,188 214,200 180,200 C146,200 116,188 108,164 Z" stroke-width="5.5" fill="#111111"/>
    <circle cx="106" cy="166" r="8" fill="#111111"/>
    <circle cx="254" cy="166" r="8" fill="#111111"/>
    <!-- Blade -->
    <polygon points="154,200 206,200 180,492" stroke-width="6" fill="#ffffff"/>
    <polygon points="180,200 206,200 180,492" fill="#111111" stroke="none"/>
    <line x1="180" y1="200" x2="180" y2="492" stroke="#111111" stroke-width="4"/>
    <!-- Floral Vine Wrapping Blade -->
    <path d="M148,258 C108,272 102,310 144,328 C186,346 236,344 246,378 C254,408 212,426 176,418" stroke-width="4.5"/>
    <path d="M126,274 C96,262 84,238 94,222 C114,232 128,252 126,274 Z" stroke-width="4" fill="#111111"/>
    <path d="M238,348 C268,334 282,310 272,294 C252,304 236,326 238,348 Z" stroke-width="4"/>
    <path d="M138,396 C108,402 90,388 88,370 C110,370 128,382 138,396 Z" stroke-width="4"/>
    <!-- Geometric Halo -->
    <circle cx="180" cy="296" r="82" stroke-width="2.5" stroke-dasharray="6 8"/>
    <circle cx="180" cy="512" r="5" fill="#111111"/>
  </g>
</svg>
`;

const COMPASS_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 420" width="420" height="420">
  <rect width="420" height="420" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="210" cy="210" r="154" stroke-width="5"/>
    <circle cx="210" cy="210" r="138" stroke-width="2" stroke-dasharray="6 8"/>
    <circle cx="210" cy="210" r="96" stroke-width="2.5"/>
    <circle cx="210" cy="210" r="34" stroke-width="3.5"/>
    <!-- Cardinal Star -->
    <polygon points="210,24 232,186 210,210 188,186" fill="#111111" stroke-width="3"/>
    <polygon points="210,396 232,234 210,210 188,234" fill="#ffffff" stroke-width="4.5"/>
    <polygon points="396,210 234,188 210,210 234,232" fill="#111111" stroke-width="3"/>
    <polygon points="24,210 186,188 210,210 186,232" fill="#ffffff" stroke-width="4.5"/>
    <!-- Intercardinal Points -->
    <polygon points="322,98 228,198 210,210 222,192" fill="#111111"/>
    <polygon points="98,322 192,222 210,210 198,228" fill="#111111"/>
    <polygon points="98,98 198,192 210,210 192,198" fill="#ffffff" stroke-width="3.5"/>
    <polygon points="322,322 222,228 210,210 228,222" fill="#ffffff" stroke-width="3.5"/>
    <circle cx="210" cy="210" r="11" fill="#111111"/>
    <circle cx="210" cy="210" r="4" fill="#ffffff" stroke="none"/>
  </g>
</svg>
`;

const MANDALA_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 420" width="420" height="420">
  <rect width="420" height="420" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(210,210)">
    <circle r="158" stroke-width="3" stroke-dasharray="4 8"/>
    <circle r="142" stroke-width="4.5"/>
    <circle r="92" stroke-width="3.5"/>
    <circle r="44" stroke-width="4"/>
    <circle r="16" fill="#111111"/>
    <!-- 8 Outer Petals -->
    <g stroke-width="4.5">
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(45)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(90)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(135)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(180)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(225)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(270)"/>
      <path d="M0,-44 C26,-78 26,-116 0,-142 C-26,-116 -26,-78 0,-44 Z" transform="rotate(315)"/>
    </g>
    <!-- 8 Inner Filled Petals -->
    <g fill="#111111" stroke="none">
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(22.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(67.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(112.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(157.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(202.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(247.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(292.5)"/>
      <path d="M0,-22 C11,-46 11,-68 0,-84 C-11,-68 -11,-46 0,-22 Z" transform="rotate(337.5)"/>
    </g>
    <!-- Outer Ornamental Dots -->
    <g fill="#111111" stroke="none">
      <circle cy="-174" r="6"/>
      <circle cy="-174" r="6" transform="rotate(45)"/>
      <circle cy="-174" r="6" transform="rotate(90)"/>
      <circle cy="-174" r="6" transform="rotate(135)"/>
      <circle cy="-174" r="6" transform="rotate(180)"/>
      <circle cy="-174" r="6" transform="rotate(225)"/>
      <circle cy="-174" r="6" transform="rotate(270)"/>
      <circle cy="-174" r="6" transform="rotate(315)"/>
    </g>
  </g>
</svg>
`;

const BAND_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 200" width="640" height="200">
  <rect width="640" height="200" fill="#ffffff"/>
  <g stroke="#111111" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <line x1="12" y1="36" x2="628" y2="36" stroke-width="6"/>
    <line x1="12" y1="50" x2="628" y2="50" stroke-width="2.5"/>
    <line x1="12" y1="150" x2="628" y2="150" stroke-width="2.5"/>
    <line x1="12" y1="164" x2="628" y2="164" stroke-width="6"/>
    <path d="M20,100 L60,64 L100,100 L60,136 Z M100,100 L140,64 L180,100 L140,136 Z M180,100 L220,64 L260,100 L220,136 Z M260,100 L300,64 L340,100 L300,136 Z M340,100 L380,64 L420,100 L380,136 Z M420,100 L460,64 L500,100 L460,136 Z M500,100 L540,64 L580,100 L540,136 Z M580,100 L620,64" stroke-width="5"/>
    <g fill="#111111" stroke="none">
      <polygon points="60,84 76,100 60,116 44,100"/>
      <polygon points="140,84 156,100 140,116 124,100"/>
      <polygon points="220,84 236,100 220,116 204,100"/>
      <polygon points="300,84 316,100 300,116 284,100"/>
      <polygon points="380,84 396,100 380,116 364,100"/>
      <polygon points="460,84 476,100 460,116 444,100"/>
      <polygon points="540,84 556,100 540,116 524,100"/>
      <circle cx="100" cy="68" r="4.5"/><circle cx="180" cy="68" r="4.5"/><circle cx="260" cy="68" r="4.5"/><circle cx="340" cy="68" r="4.5"/><circle cx="420" cy="68" r="4.5"/><circle cx="500" cy="68" r="4.5"/>
      <circle cx="100" cy="132" r="4.5"/><circle cx="180" cy="132" r="4.5"/><circle cx="260" cy="132" r="4.5"/><circle cx="340" cy="132" r="4.5"/><circle cx="420" cy="132" r="4.5"/><circle cx="500" cy="132" r="4.5"/>
    </g>
  </g>
</svg>
`;

const OLDSCHOOL_ROSE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 420" width="400" height="420">
  <rect width="400" height="420" fill="#ffffff"/>
  <g stroke="#141414" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
    <!-- Leaves -->
    <path d="M160,260 C98,274 58,244 48,200 C92,190 138,212 160,260 Z" fill="#1e7a48"/>
    <path d="M240,260 C302,274 342,244 352,200 C308,190 262,212 240,260 Z" fill="#1e7a48"/>
    <path d="M200,295 C234,344 228,378 200,398 C172,378 166,344 200,295 Z" fill="#1e7a48"/>
    <!-- Outer Petals -->
    <path d="M200,56 C258,56 304,96 306,154 C308,214 264,268 200,276 C136,268 92,214 94,154 C96,96 142,56 200,56 Z" fill="#c81e2b"/>
    <path d="M126,120 C148,88 180,82 200,98 C220,82 252,88 274,120 C288,158 272,208 232,226 C206,238 194,238 168,226 C128,208 112,158 126,120 Z" fill="#e12d39"/>
    <!-- Inner Spiral Petals -->
    <path d="M156,144 C172,116 228,116 244,144 C254,174 232,206 200,208 C168,206 146,174 156,144 Z" fill="#a61420"/>
    <path d="M180,152 C192,136 218,142 220,162 C222,180 198,192 184,180 C172,170 174,158 180,152 Z" fill="#f59e0b"/>
    <!-- White Traditional Highlights -->
    <path d="M126,162 C132,188 152,206 174,214" stroke="#ffffff" stroke-width="5" fill="none"/>
    <path d="M266,130 C274,150 272,174 256,196" stroke="#ffffff" stroke-width="5" fill="none"/>
    <!-- Banner Ribbon -->
    <path d="M84,306 L316,306 L298,334 L316,362 L84,362 L102,334 Z" fill="#f8d477"/>
    <path d="M124,334 L276,334" stroke="#141414" stroke-width="4"/>
  </g>
</svg>
`;

export const SAMPLE_TATTOOS: SampleTattoo[] = [
  {
    id: 'moth',
    name: 'Mariposa Ornamental',
    shortName: 'Mariposa',
    svg: svgToDataUrl(MOTH_SVG),
    defaultScale: 0.24,
    defaultPosition: [0, 0.39, 0.1076],
    defaultNormal: [0.0254, -0.0924, 0.9954],
  },
  {
    id: 'rose',
    name: 'Rosa Fine Line',
    shortName: 'Rosa',
    svg: svgToDataUrl(ROSE_SVG),
    defaultScale: 0.19,
    defaultPosition: [0.32, 0.08, 0.035],
    defaultNormal: [0.0739, 0.0956, 0.9927],
  },
  {
    id: 'oldschool',
    name: 'Rosa Old School',
    shortName: 'Old School',
    svg: svgToDataUrl(OLDSCHOOL_ROSE_SVG),
    defaultScale: 0.18,
    defaultPosition: [0.22, 0.36, 0.045],
    defaultNormal: [0.35, 0.05, 0.935],
    defaultInkMode: 'color',
  },
  {
    id: 'band',
    name: 'Bracelete 360°',
    shortName: 'Bracelete',
    svg: svgToDataUrl(BAND_SVG),
    defaultScale: 0.24,
    defaultPosition: [-0.31, 0.09, 0.032],
    defaultNormal: [-0.15, 0.05, 0.985],
    defaultProjection: 'cylindrical',
  },
  {
    id: 'serpent',
    name: 'Serpente & Lua',
    shortName: 'Serpente',
    svg: svgToDataUrl(SERPENT_SVG),
    defaultScale: 0.22,
    defaultPosition: [-0.25, 0.34, 0.0345],
    defaultNormal: [-0.2034, 0.0087, 0.979],
  },
  {
    id: 'dagger',
    name: 'Adaga & Flora',
    shortName: 'Adaga',
    svg: svgToDataUrl(DAGGER_SVG),
    defaultScale: 0.25,
    defaultPosition: [0.105, -0.2, 0.0701],
    defaultNormal: [0.0169, -0.0528, 0.9985],
  },
  {
    id: 'compass',
    name: 'Bússola Geométrica',
    shortName: 'Bússola',
    svg: svgToDataUrl(COMPASS_SVG),
    defaultScale: 0.23,
    defaultPosition: [0, 0.42, -0.1058],
    defaultNormal: [0.04, -0.0529, -0.9978],
  },
  {
    id: 'mandala',
    name: 'Mandala Solar',
    shortName: 'Mandala',
    svg: svgToDataUrl(MANDALA_SVG),
    defaultScale: 0.19,
    defaultPosition: [0.0995, 0.4687, 0.0935],
    defaultNormal: [0.3819, 0.5301, 0.7571],
  },
];
