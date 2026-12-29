/* Brand colour themes, competition classifications and collage layouts (one place, as in the static site's common.js).
   A theme = { bg, eye, title, hiC, sub, btnBg, btnFg }; event and competition data may carry their own. */

const RED_HI = 'linear-gradient(135deg,#D92842,#EF4056)', BTN = 'linear-gradient(135deg,#087C9A,#00A5B5)';

export const THEMES = {
  base: { bg: 'linear-gradient(110deg,#D9F1FA 0%,#E8F6FC 45%,#F7FAFC 80%,#FFF0F2 100%)', eye: '#146C91', title: '#084C61', hiC: RED_HI, sub: '#52778B', btnBg: BTN, btnFg: '#FFFFFF' },
  open: { bg: 'linear-gradient(110deg,#D9EEFB 0%,#E7EBFA 48%,#F6F8FD 82%,#FFF0F2 100%)', eye: '#146C91', title: '#1F3A6B', hiC: RED_HI, sub: '#596A8A', btnBg: 'linear-gradient(135deg,#1F3A6B,#146C91)', btnFg: '#FFFFFF' },
  internal: { bg: 'linear-gradient(110deg,#D3ECF7 0%,#E6F4F9 55%,#F5FAFC 85%,#FFF0F2 100%)', eye: '#146C91', title: '#0A3550', hiC: RED_HI, sub: '#52778B', btnBg: 'linear-gradient(135deg,#0A3550,#146C91)', btnFg: '#FFFFFF' },
  navy: { bg: 'linear-gradient(180deg,#0F3A5C 0%,#0A2740 100%)', eye: '#8FDDEB', title: '#FFFFFF', hiC: 'linear-gradient(135deg,#A6EAF3,#5FCFE0)', sub: '#C5D6E3', btnBg: 'linear-gradient(135deg,#146C91,#00A5B5)', btnFg: '#FFFFFF' }
};

export const COMP_TYPES = {
  open: { label: 'Open Competitions', singular: 'Open Competition', hi: 'Open', desc: 'Celebrating creativity and talent across our community.', route: '/open-competitions', detail: '/open-competition/',
    icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/><path d="M12 20.5c-1.5 0-2-1-2-2s1-1.8 2.2-1.8h1.6a3.2 3.2 0 0 0 3.2-3.2"/>', theme: THEMES.open, interval: 7000 },
  internal: { label: 'Internal Competitions', singular: 'Internal Competition', hi: 'Internal', desc: 'Recognising creativity, excellence and achievements across our teams.', route: '/internal-competitions', detail: '/internal-competition/',
    icon: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>', theme: THEMES.internal, interval: 7000 }
};

/** Collage grid areas for 1–9 photographs. */
export const LAYOUTS = {
  1: ['1/1/3/13'], 2: ['1/1/3/8', '1/8/3/13'],
  3: ['1/1/3/5', '1/5/3/9', '1/9/3/13'], 4: ['1/1/3/5', '1/5/3/9', '1/9/2/13', '2/9/3/13'],
  5: ['1/1/3/7', '1/7/2/10', '1/10/2/13', '2/7/3/10', '2/10/3/13'], 6: ['1/1/2/6', '1/6/2/10', '1/10/2/13', '2/1/3/4', '2/4/3/8', '2/8/3/13'],
  7: ['1/1/3/6', '1/6/2/8', '1/8/2/10', '1/10/2/13', '2/6/3/9', '2/9/3/11', '2/11/3/13'],
  8: ['1/1/3/5', '1/5/2/7', '1/7/2/10', '1/10/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13'],
  9: ['1/1/3/5', '1/5/2/7', '1/7/2/9', '1/9/2/11', '1/11/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13']
};

export const compHref = c => c.appearance?.galleryUrl || (COMP_TYPES[c.type] || COMP_TYPES.open).detail + encodeURIComponent(c.slug);
export const eventHref = e => '/event/' + encodeURIComponent(e.slug || e.id || e.key);
