import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api.js';

/* Admin data from the .NET API (no browser-stored business data).
   Record summaries (lists, dashboard) come from GET /api/records; a record's full row and its photographs are loaded when
   its workspace opens. The summary uses the same field names the admin screens always used (ADM records):
   { kind, ctype, id, name, slug, cover, date, category, desc, sub: { open, close }, pub, updated, counts, winners }. */

const PUB = { PUBLISHED: 'Published', UNPUBLISHED: 'Unpublished', ARCHIVED: 'Archived' };
export const summary = s => ({
  kind: s.kind === 'event' ? 'event' : 'competition', ctype: s.type || null, id: s.id, name: s.name, slug: s.slug, cover: s.cover, date: s.start_date || '',
  categoryId: s.category_id, desc: s.description || '', sub: { open: s.submission_start_at?.slice(0, 16) || '', close: s.submission_end_at?.slice(0, 16) || '' },
  subStatus: s.submission_status, pub: PUB[s.publish_status] || 'Draft', updated: (s.updated_at || '').slice(0, 10), updatedAt: s.updated_at,
  counts: { total: s.pending + s.approved + s.rejected, Pending: s.pending, Approved: s.approved, Rejected: s.rejected, published: s.published_photos },
  winners: s.winners, publishedAt: s.published_at, archived: s.publish_status === 'ARCHIVED'
});

let cache = null;
const listeners = new Set();
export const reloadRecords = () => { cache = api.get('/api/records').then(list => list.map(summary)); listeners.forEach(f => f()); return cache; };
export const loadRecords = () => cache || reloadRecords();

/** [records, reload] — every event and competition (summaries). */
export function useRecords() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true; const pull = () => loadRecords().then(l => live && setList(l), () => live && setList([]));
    listeners.add(pull); pull();
    return () => { live = false; listeners.delete(pull); };
  }, []);
  return [list, useCallback(() => reloadRecords(), [])];
}

export const fmt = d => { if (!d) return '—'; const [y, m, dd] = d.slice(0, 10).split('-'); return `${+dd} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${y}`; };
// local calendar date (toISOString would shift it to UTC — a day early in Sri Lanka, UTC+5:30)
export const addDays = (d, n) => { const x = new Date(d.slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
/** local date-time "YYYY-MM-DDTHH:mm" (the stored submission times are Sri Lanka local time, without an offset) */
export const nowLocal = (ms = 0) => new Date(Date.now() + ms + 330 * 60000).toISOString().slice(0, 16);   // Sri Lanka time (UTC+5:30), as RecordRules compares
export const TODAY = () => nowLocal().slice(0, 10);
export const href = r => `/admin/${r.kind === 'event' ? 'events' : 'competitions'}/${encodeURIComponent(r.id)}`;
export const pubLabel = r => r.pub;
export const ready = r => r.pub !== 'Published' && r.counts.published === 0 && r.counts.Approved > 0;
export const pendingOf = (list, kind) => (list || []).filter(r => !r.archived && (!kind || r.kind === kind)).reduce((n, r) => n + r.counts.Pending, 0);
export const NOUN = { event: ['Event', 'Events', 'events'], competition: ['Competition', 'Competitions', 'competitions'] };
export const CTYPE = { open: 'Open', internal: 'Internal' };
