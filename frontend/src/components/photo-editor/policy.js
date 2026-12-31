/* The ONE image policy for every photograph uploaded from this application (employee / internal / open competition uploads,
   Admin Upload Media, replacing and editing submitted photographs, event and competition covers, website images).
   Every accepted photograph is re-encoded in the browser as a new JPEG — the original file is never uploaded — which also
   removes EXIF / GPS and any other embedded metadata. The API enforces the same limits independently (ImageStorage options:
   MaxUploadBytes, MaxImageSide, MaxImagePixels; JPEG only; metadata segments stripped). */
export const IMAGE = {
  maxEdge: 1600,              // longest side of an uploaded photograph (never upscaled)
  quality: 0.85,              // first JPEG quality tried
  minQuality: 0.75,           // lowest quality used before reducing dimensions instead
  qualityStep: 0.05,
  targetBytes: 300 * 1024,    // aim: 150–300 KB
  maxBytes: 500 * 1024,       // hard limit (the API refuses larger files)
  minEdge: 1200,              // dimensions are reduced at most down to this long edge to meet maxBytes
  edgeStep: 0.85,
  maxSourceBytes: 40e6,       // a selected file larger than this is refused before decoding
  maxSourcePixels: 80e6,      // e.g. 10000 × 8000 — larger images are refused (memory on phones)
  minSourceSide: 600,         // the short side of a usable photograph
  thumbEdge: 640, thumbQuality: 0.82,
  types: /^image\/(jpeg|png|webp)$/, accept: 'image/jpeg,image/png,image/webp', label: 'JPG, PNG or WebP',
};
export const kb = n => Math.round(n / 1024) + ' KB';

/* Image purposes: the SAME pipeline (one resize from the best source after editing, one adaptive JPEG encode, metadata removed)
   with purpose-specific limits. max: largest width / height (never upscaled, aspect ratio and crop kept); target: the size the
   quality steps aim for (artwork aims at the hard limit, so fine detail and text are not compressed away); min*: the smallest
   acceptable source; floor: the smallest long edge used when a file must shrink to fit maxBytes. The API checks the same
   limits (ImageStorage: photographs 1600 px, header banners 2000 px wide). */
const msg = (what, rule) => (w, h) => `This ${what} is ${w} × ${h} px. ${rule}`;
export const PURPOSE = {
  photo: { maxW: 1600, maxH: 1600, target: IMAGE.targetBytes, minSide: IMAGE.minSourceSide, floor: IMAGE.minEdge },
  artwork: { maxW: 1600, maxH: 1600, target: IMAGE.maxBytes, minSide: IMAGE.minSourceSide, floor: IMAGE.minEdge },
  // event / competition page header (about 2000 × 600)
  header: { maxW: 2000, maxH: 1000, target: IMAGE.targetBytes, minW: 1200, minH: 150, floor: 1200, header: true,
    err: msg('header image', 'Header images must be at least 1200 px wide and 150 px high (about 2000 × 600 px works best).') },
  // header shown on phones
  mobileHeader: { maxW: 1200, maxH: 1200, target: IMAGE.targetBytes, minW: 600, minH: 150, floor: 600, header: true,
    err: msg('mobile header image', 'Mobile header images must be at least 600 px wide and 150 px high.') },
  // custom homepage / competition slider header banner (2000 × 150, 13.3:1 recommended; 8:1 banners still accepted)
  sliderHeader: { maxW: 2000, maxH: 500, target: IMAGE.targetBytes, minW: 1200, minH: 150, floor: 1200, header: true,
    err: msg('header image', 'Header images must be at least 1200 px wide and 150 px high (2000 × 150 px, 13.3:1, recommended).') },
};
export const purposeOf = x => (typeof x === 'string' ? PURPOSE[x] : x) || PURPOSE.photo;
