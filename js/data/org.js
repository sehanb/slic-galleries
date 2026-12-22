/* SLIC General organisation: the one access point for regions and branches.
   Source: data/GALLERY_REGION_BRANCH.json (read once through DB, cached here). Regions are derived from the branch rows —
   there is no separate regions table. Only active rows with a region are official branches; inactive legacy rows
   (e.g. Head Office, names awaiting reconciliation) still resolve by id for historical records but are never listed. */
(function () {
  let C;
  const load = () => {
    if (C) return C;
    const rows = DB.table('region_branch'), byId = {}, byCode = {}, regions = new Map();
    rows.forEach(b => { byId[b.branch_id] = b; if (b.branch_code != null) byCode[String(b.branch_code)] = b; });
    const active = rows.filter(b => b.is_active !== false && b.region_id != null).sort((a, b) => a.branch_name.localeCompare(b.branch_name));
    const common = rows.filter(b => b.is_active !== false && b.region_id == null);   // Head Office: selectable, outside the regions and the official count
    active.forEach(b => { if (!regions.has(b.region_id)) regions.set(b.region_id, { region_id: b.region_id, region_name: b.region_name }); });
    return (C = { rows, byId, byCode, active, common, regions: [...regions.values()].sort((a, b) => a.region_id - b.region_id) });
  };
  const ORG = {
    regions: () => load().regions,                                                     // [{ region_id, region_name }] in region_id order
    branches: () => load().active,                                                     // official branches, A–Z
    common: () => load().common,                                                       // common branches (Head Office)
    selectable: () => load().common.concat(load().active),                             // everything a person can pick
    branchesOf: rid => rid == null || rid === '' ? load().active : load().active.filter(b => String(b.region_id) === String(rid)),
    branch: id => load().byId[id] || null,                                             // any row, legacy included (historical records)
    byCode: code => load().byCode[String(code)] || null,
    region: rid => load().regions.find(r => String(r.region_id) === String(rid)) || null,
    regionOf: id => { const b = load().byId[id]; return b && b.region_id != null ? { region_id: b.region_id, region_name: b.region_name } : null; },
    isOfficial: id => { const b = load().byId[id]; return !!(b && b.is_active !== false && b.region_id != null); },
    byName: name => load().common.concat(load().active).find(b => b.branch_name === name) || null,          // only for older stored values that kept a name
    search: q => { q = String(q || '').trim().toLowerCase(); const L = ORG.selectable(); return !q ? L : L.filter(b => b.branch_name.toLowerCase().includes(q) || String(b.branch_code).includes(q)); },
    totalBranches: () => load().active.length,
    totalRegions: () => load().regions.length,
    countsByRegion: () => Object.fromEntries(load().regions.map(r => [r.region_id, load().active.filter(b => b.region_id === r.region_id).length])),
    /* a stored branch reference (id, or an older name) → branch_id; '' when it cannot be resolved */
    idOf: v => !v ? '' : load().byId[v] ? v : ((ORG.byName(v) || {}).branch_id || ''),
    reset: () => { C = null; }
  };
  window.ORG = ORG;
})();
