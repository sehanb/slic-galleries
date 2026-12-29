import { longDate, MONTHS, todayLK } from '../utils/format.js';

/* Published events as the Events page lists them (featured / active / past), and the event filter rules shared by the
   Events page and the mobile Search & Explore sheet. facets = GET /api/public/photos/facets; M = photo master data. */
const RECENT_DAYS = 45;

export function eventModel(events) {
  const today = todayLK();
  return events.filter(e => e.startDate && e.publishing.visibility === 'public').map(e => {
    const p = e.publishing, [year, month] = e.startDate.split('-');
    const uploadsOpen = !!(p.uploadOpen && p.uploadClose && today >= p.uploadOpen && today <= p.uploadClose);
    const recent = !!(p.publishedOn && p.publishedOn <= today && (Date.parse(today) - Date.parse(p.publishedOn)) / 864e5 <= RECENT_DAYS);
    const badges = [p.featured && ['Featured', 'feat'], uploadsOpen && [`Uploads open · Until ${longDate(p.uploadClose)}`, 'open'],
      recent && ['Recently published', 'recent'], !uploadsOpen && p.uploadClose && today > p.uploadClose && !recent && ['Uploads closed', 'closed']].filter(Boolean);
    const when = e.dateLabel || (e.endDate ? `${longDate(e.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} – ${longDate(e.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : e.date ? `${MONTHS[+month - 1]} ${year}` : longDate(e.startDate));
    return { e, key: e.key, title: p.title || e.name, desc: e.slogan || '', cover: e.cover, coverThumb: e.coverThumb, year, month, cat: e.category || '',
      photos: e.photoCount || 0, branches: p.branchCount, active: !!(p.featured || uploadsOpen || recent), featured: !!p.featured, priority: p.priority ?? 99, badges, when,
      monthLabel: `${MONTHS[+month - 1]} ${year}` };
  });
}


export function matchEvent(v, f, facets, M) {
  const qq = (f.q || '').trim().toLowerCase();
  const people = qq.length > 2 && facets && M && (
    (facets[v.key]?.branches || []).some(b => (M.branchById[b]?.branch_name || '').toLowerCase().includes(qq))
    || (facets[v.key]?.departments || []).some(d => (M.departments.find(x => x.id === String(d))?.name || '').toLowerCase().includes(qq)));
  return (!f.status || (f.status === 'active') === v.active) && (!f.year || v.year === f.year) && (!f.month || v.month === f.month) && (!f.cat || v.cat === f.cat)
    && (!qq || `${v.title} ${v.e.name} ${v.desc} ${v.cat} ${v.year}`.toLowerCase().includes(qq) || people)
    && (!f.branch || (facets?.[v.key]?.branches || []).includes(f.branch))
    && (!f.dept || (facets?.[v.key]?.departments || []).map(String).includes(f.dept));
}
