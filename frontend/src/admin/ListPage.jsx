import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { CTYPE, fmt, href, NOUN, ready, useRecords } from './store.js';
import { Chip, Dd, Empty, Head, Ic, Pill, Search, Thumb, useUi } from './ui.jsx';

/* ManagementList: status tabs + search / category / sort + table (desktop) or cards (phones).
   Competitions are split into Open and Internal (/admin/competitions?f=open | internal). */
const ctypeName = t => CTYPE[t] || t;

export function RecordTable({ list, compact }) {
  if (!list.length) return <Empty>Nothing matches these filters.</Empty>;
  const comp = list[0]?.kind === 'competition';
  return <div className="a-table-wrap"><table className={'a-table' + (compact ? ' compact' : '')}><thead><tr><th>Name</th>{compact && <th>Type</th>}<th>Submissions</th>
    <th className="n">{compact ? 'Items' : 'Total'}</th><th className="n">Pending</th>{!compact && comp && <th className="n">Winners</th>}<th>Public gallery</th>{!compact && <th>Updated</th>}<th /></tr></thead>
    <tbody>{list.map(r => { const c = r.counts; return <tr key={r.kind + r.id}>
      <td data-l="Name"><Link className="a-name" to={href(r)}><Thumb src={r.cover} /><span><b>{r.name}</b><small>{r.kind === 'competition' ? ctypeName(r.ctype) + ' · ' : ''}{fmt(r.date)}</small></span></Link></td>
      {compact && <td data-l="Type">{r.kind === 'event' ? 'Event' : ctypeName(r.ctype) + ' competition'}</td>}
      <td data-l="Submissions"><Pill s={r.subStatus} />{!compact && <small className="a-sub">{fmt(r.sub.open)} – {fmt(r.sub.close)}</small>}</td>
      <td data-l="Total" className="n">{c.total}</td>
      <td data-l="Pending" className="n">{c.Pending ? <Link className="a-pend" to={`/admin/approvals?status=Pending&rec=${r.kind}:${encodeURIComponent(r.id)}`}>{c.Pending}</Link> : <span className="a-zero">0</span>}</td>
      {!compact && r.kind === 'competition' && <td data-l="Winners" className="n">{r.winners}</td>}
      <td data-l="Public gallery"><Pill s={r.pub} /></td>{!compact && <td data-l="Updated">{fmt(r.updated)}</td>}
      <td className="a-row-act"><Link className="a-btn ghost sm" to={href(r)}>Manage</Link><RowMenu r={r} /></td></tr>; })}</tbody></table></div>;
}

export const RecordCards = ({ list }) => <div className="a-cards">{list.length ? list.map(r => <Link key={r.kind + r.id} className="a-rcard" to={href(r)}><Thumb src={r.cover} cls="a-thumb lg" />
  <span><b>{r.name}</b><small>{r.kind === 'event' ? 'Event' : ctypeName(r.ctype) + ' competition'} · {fmt(r.date)}</small>
    <span className="a-ws-pills"><Pill s={r.subStatus} /><Pill s={r.pub} />{r.counts.Pending ? <Pill s={r.counts.Pending + ' pending'} tone="warn" /> : null}</span></span><em>Manage</em></Link>)
  : <Empty>Nothing matches these filters.</Empty>}</div>;

/** Row overflow menu: preview / publish / unpublish — only what the role allows (the API checks again). */
function RowMenu({ r }) {
  const { can } = useAuth(); const { toast, confirm } = useUi(); const [, reload] = useRecords();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const out = () => setOpen(false); setTimeout(() => document.addEventListener('click', out)); return () => document.removeEventListener('click', out); }, [open]);
  const kind = r.kind === 'event' ? 'event' : r.ctype;
  const publish = async on => {
    if (!on && !await confirm('Unpublish?', `${r.name} and its photographs will no longer be visible on the public website.`, 'Unpublish', 'danger')) return;
    try { await api.post(`/api/records/${kind}/${encodeURIComponent(r.id)}/${on ? 'publish' : 'unpublish'}`); toast(on ? 'Published' : 'Unpublished'); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  const archive = async on => {
    if (on && !await confirm('Archive?', `${r.name} will be removed from the public website and stop accepting submissions. Its photographs, submissions and history are kept, and it can be restored.`, 'Archive', 'danger')) return;
    try { await api.post(`/api/records/${kind}/${encodeURIComponent(r.id)}/${on ? 'archive' : 'restore'}`); toast(on ? 'Archived' : 'Restored — publish it again when ready'); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  const pubHref = r.kind === 'event' ? '/event/' + encodeURIComponent(r.slug) : `/${r.ctype}-competition/${encodeURIComponent(r.slug)}`;
  return <span className="a-more"><button className="a-btn ghost sm icon" aria-label={`More actions for ${r.name}`} aria-haspopup="true" onClick={e => { e.stopPropagation(); setOpen(!open); }}>⋯</button>
    {open && <div className="a-menu" role="menu">
      <a role="menuitem" href={pubHref} target="_blank" rel="noopener">Preview</a>
      {can('publish') && !r.archived && r.pub !== 'Published' && <button role="menuitem" onClick={() => publish(true)}>Publish</button>}
      {can('publish') && r.pub === 'Published' && <button role="menuitem" onClick={() => publish(false)}>Unpublish</button>}
      {can('edit') && <button role="menuitem" onClick={() => archive(!r.archived)}>{r.archived ? 'Restore from archive' : 'Archive'}</button>}
    </div>}</span>;
}

const LST = {};
const TABS = comp => [['all', comp ? 'All' : 'All Events', comp ? 'grid' : 'events', 'all'], ['active', 'Active', 'clock', 'active'], ['published', 'Published', 'external', 'pub'], ['draft', 'Draft', 'edit', 'draft'], ['archived', 'Archived', 'archive', 'arch']];
const TEST = { archived: r => r.archived, all: () => true, active: r => r.subStatus === 'Open', published: r => r.pub === 'Published', draft: r => r.pub !== 'Published', pending: r => r.counts.Pending > 0, ready };
const SORT = { new: (a, b) => (b.date || '').localeCompare(a.date || ''), old: (a, b) => (a.date || '').localeCompare(b.date || ''), name: (a, b) => a.name.localeCompare(b.name), pending: (a, b) => b.counts.Pending - a.counts.Pending };

export default function ListPage({ kind }) {
  const { can } = useAuth();
  const [records] = useRecords();
  const [q] = useSearchParams();
  const [One, , many] = NOUN[kind], comp = kind === 'competition';
  const type = comp && ['open', 'internal'].includes(q.get('f')) ? q.get('f') : '';
  const key = kind + ':' + type;
  const [F, setF0] = useState(() => LST[key] || (LST[key] = { f: 'all', cat: '', sort: 'new', t: '' }));
  const [fopen, setFopen] = useState(false);
  const setF = o => setF0(f => (LST[key] = { ...f, ...o }));
  useEffect(() => { setF0(LST[key] || (LST[key] = { f: 'all', cat: '', sort: 'new', t: '' })); }, [key]);
  useEffect(() => { const f = q.get('f'); if (f && !['open', 'internal'].includes(f)) setF({ f }); }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { data: cats } = useCategories();
  const title = comp ? (type === 'open' ? 'Open Competitions' : type === 'internal' ? 'Internal Competitions' : 'Competitions') : 'Events';
  const pool = (records || []).filter(r => r.kind === kind && (!type || r.ctype === type));
  const catName = id => cats?.find(c => c.category_id === id)?.category_name || '';
  const usedCats = (cats || []).filter(c => pool.some(r => r.categoryId === c.category_id));
  const tabs = [...TABS(comp), ...(F.f === 'pending' ? [['pending', 'Pending review', 'clock', 'pend']] : []), ...(F.f === 'ready' ? [['ready', 'Ready to publish', 'publish', 'pub']] : [])];
  const inTab = (r, k) => (k === 'archived' ? r.archived : !r.archived) && (TEST[k] || TEST.all)(r);
  const pass = r => inTab(r, F.f) && (!F.cat || String(r.categoryId) === F.cat) && (!F.t || r.name.toLowerCase().includes(F.t.toLowerCase()));
  const L = pool.filter(pass).sort(SORT[F.sort] || SORT.new);
  const create = comp ? `/admin/create/${type || 'competition'}` : '/admin/create/event';
  const actN = F.cat ? 1 : 0;

  return <>
    <Head title={title} icon={comp ? (type === 'internal' ? 'user' : 'competitions') : 'events'} chip={<Chip>{pool.length} {pool.length === 1 ? One.toLowerCase() : many}</Chip>}
      actions={can('create') && <Link className="a-btn" to={create}><Ic n="plus" s={16} />Create {One}</Link>} />
    <div className="a-xbar"><div className="a-xbar-l a-stabs" role="tablist" aria-label="Status">{tabs.map(([k, n, i, tone]) =>
      <button key={k} role="tab" aria-selected={F.f === k} className={`a-stab s-${tone}${F.f === k ? ' on' : ''}`} onClick={() => setF({ f: k })}><Ic n={i} s={15} /><span>{n}</span><em>{pool.filter(r => inTab(r, k)).length}</em></button>)}</div>
      <div className={'a-tbar' + (fopen ? ' open' : '')}>
        <Search value={F.t} onChange={t => setF({ t })} placeholder={'Search ' + many} />
        <button className="a-btn ghost a-fbtn" onClick={() => setFopen(true)}><Ic n="filter" s={16} />Filters{actN ? <> <em className="a-badge">{actN}</em></> : null}</button>
        <div className="a-fsel"><div className="a-fsel-h"><b>Filters</b><button className="a-link" onClick={() => setFopen(false)}>Done</button></div>
          {usedCats.length > 0 && <Dd k="cat" icon="grid" allLabel="All categories" opts={usedCats.map(c => [String(c.category_id), c.category_name])} value={F.cat} onChange={v => setF({ cat: v })} sec="" />}
          <Dd k="sort" icon="down" allLabel="Sort" opts={[['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z'], ['pending', 'Most pending']]} value={F.sort} noAll onChange={v => setF({ sort: v })} sec="0" /></div>
      </div></div>
    <div className="a-tmeta"><span>{L.length} {L.length === 1 ? One.toLowerCase() : many}</span>
      {(F.cat || F.t) && <span className="a-chips2">{F.cat && <button className="a-chip2" aria-label={'Remove Category: ' + catName(+F.cat)} onClick={() => setF({ cat: '' })}>Category: {catName(+F.cat)}<Ic n="x" s={13} /></button>}
        <button className="a-link" onClick={() => setF({ cat: '', t: '' })}>Clear all</button></span>}</div>
    <div className="a-card flush">{records && <><RecordTable list={L} /><RecordCards list={L} /></>}</div>
  </>;
}

let catCache = null;
export function useCategories() {
  const [data, setData] = useState(null);
  useEffect(() => { (catCache ||= api.get('/api/categories')).then(setData, () => { catCache = null; }); }, []);
  return { data };
}
