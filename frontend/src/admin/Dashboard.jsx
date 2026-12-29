import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { RecordCards, RecordTable } from './ListPage.jsx';
import { addDays, fmt, href, pendingOf, ready, TODAY, useRecords } from './store.js';
import { Empty, Head, Ic, Thumb, useUi } from './ui.jsx';
import { mayOpen } from './access.js';

/* AdminDashboard: operational statistics, "Needs attention" tasks (one per record, most urgent first), recent activity and
   the most recently updated events and competitions. */
export function tasksOf(list) {
  return list.map(r => {
    const c = r.counts, st = r.subStatus, comp = r.kind === 'competition', base = href(r), t = [];
    if (st === 'Open' && r.sub.close && r.sub.close.slice(0, 10) <= addDays(TODAY(), 14)) t.push([1, 'bad', `Submissions close ${fmt(r.sub.close)}`, `${base}?tab=details`]);
    if (c.Pending) t.push([2, 'warn', `${c.Pending} ${comp ? (c.Pending === 1 ? 'entry' : 'entries') : (c.Pending === 1 ? 'photograph' : 'photographs')} pending`, `/admin/approvals?status=Pending&rec=${r.kind}:${encodeURIComponent(r.id)}`]);
    if (comp && st === 'Closed' && !r.winners) t.push([3, 'info', 'Winners not selected', `${base}?tab=judging&stage=winners`]);
    if (ready(r)) t.push([4, 'ok', 'Ready to publish', `${base}?tab=overview`]);
    return t.length ? { r, p: Math.min(...t.map(x => x[0])), t: t.sort((a, b) => a[0] - b[0]) } : null;
  }).filter(Boolean).sort((a, b) => a.p - b.p);
}
const TaskRow = ({ r, t }) => <Link to={t[0][3]} className="a-att-row"><Thumb src={r.cover} /><span><b>{r.name}</b>
  <small>{t.map(([, tone, m], i) => <span key={i}>{i > 0 && ' · '}<i className={'a-t-' + tone}>{m}</i></span>)}</small></span><em><Ic n="back" s={16} /></em></Link>;

export default function Dashboard() {
  const { can } = useAuth();
  const { confirm } = useUi();
  const [list] = useRecords();
  const root = useRef(null);
  const all = list || [], ev = all.filter(r => r.kind === 'event'), cp = all.filter(r => r.kind === 'competition');
  const stats = [['Active events', ev.filter(r => r.subStatus === 'Open').length, 'events', '/admin/events?f=active'], ['Active competitions', cp.filter(r => r.subStatus === 'Open').length, 'competitions', '/admin/competitions?f=active'],
    ['Pending approvals', pendingOf(all), 'check', '/admin/approvals/events', 'warn'], ['Ready to publish', all.filter(ready).length, 'publish', '/admin/events?f=ready'], ['Published galleries', all.filter(r => r.pub === 'Published').length, 'eye', '/admin/events?f=published']];
  const tasks = tasksOf(all).map(x => ({ ...x, t: x.t.filter(k => mayOpen(k[3], can)) })).filter(x => x.t.length);   // only shortcuts this person may open
  // recent activity = the latest saved changes of each record (from its updated_at)
  const act = all.filter(r => r.updatedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const rows = innerHeight >= 1000 ? 6 : innerHeight >= 860 ? 4 : 3;
  const recent = all.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || '')).slice(0, rows);
  const actRow = r => <div key={r.kind + r.id}><span className="a-dot" /><p><span><b>{r.name}</b> updated · <Link to={href(r)}>{r.kind === 'event' ? 'event' : 'competition'}</Link></span>
    <small>{new Date(r.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></p></div>;

  // give the two panels the height left above the recent table (lists scroll inside; phones scroll naturally)
  useLayoutEffect(() => {
    const fit = () => { const c = root.current; if (!c) return; const L = c.querySelectorAll('.a-panel .a-scroll');
      if (innerWidth <= 760) { L.forEach(l => { l.style.maxHeight = ''; }); return; }
      const rec = c.querySelector('.a-recent'), top = L[0].getBoundingClientRect().top + scrollY, avail = innerHeight - top - rec.offsetHeight - 14 - 26;
      L.forEach(l => { l.style.maxHeight = Math.max(150, avail) + 'px'; }); };
    fit(); addEventListener('resize', fit, { passive: true }); return () => removeEventListener('resize', fit);
  }, [list]);

  return <div className="a-dash2" ref={root}>
    <Head title="Dashboard" icon="dashboard" actions={can('create') && <><Link className="a-btn ghost" to="/admin/create/competition"><Ic n="plus" s={16} />Create Competition</Link>
      <Link className="a-btn" to="/admin/create/event"><Ic n="plus" s={16} />Create Event</Link></>} />
    <div className="a-stats">{stats.filter(s => mayOpen(s[3], can)).map(([n, v, i, h, t]) => <Link key={n} className={'a-stat' + (t && v ? ' ' + t : '')} to={h}><span className="a-stat-ic"><Ic n={i} /></span><b>{v}</b><small>{n}</small></Link>)}</div>
    <div className="a-dash">
      <section className="a-card a-panel"><div className="a-cardhead"><h2>Needs attention <em className="a-count">{tasks.length}</em></h2>
        {tasks.length > 5 && <button className="a-link" onClick={() => confirm(`All tasks (${tasks.length})`, <div className="a-att a-modal-list">{tasks.map(x => <TaskRow key={x.r.kind + x.r.id} {...x} />)}</div>, 'Close')}>View all tasks</button>}</div>
        <div className="a-att a-scroll">{tasks.length ? tasks.slice(0, 5).map(x => <TaskRow key={x.r.kind + x.r.id} {...x} />) : <Empty>Nothing needs attention right now.</Empty>}</div></section>
      <section className="a-card a-panel"><div className="a-cardhead"><h2>Recent activity</h2>
        {act.length > 5 && <button className="a-link" onClick={() => confirm('All activity', <div className="a-att a-modal-list"><div className="a-act">{act.map(actRow)}</div></div>, 'Close')}>View all activity</button>}</div>
        <div className="a-act a-scroll">{act.length ? act.slice(0, 5).map(actRow) : <p className="a-note">Approvals, uploads, edits and publishing will be listed here.</p>}</div></section>
    </div>
    <section className="a-card a-recent"><div className="a-cardhead"><h2>Recent events &amp; competitions</h2><span className="a-actions"><Link className="a-link" to="/admin/events">All events</Link><Link className="a-link" to="/admin/competitions">All competitions</Link></span></div>
      {list && <><RecordTable list={recent} compact /><RecordCards list={recent} /></>}</section>
  </div>;
}
