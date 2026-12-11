/* SLIC General — employee portal */
(function () {
  const { ph, esc, src } = SLIC;
  const app = document.getElementById('app');
  const S = { consent: false, sent: false, cat: 1, hTab: 'All', files: [] };
  const ST = { Draft: 's-draft', 'Pending Approval': 's-pending', 'Changes Requested': 's-changes', Approved: 's-approved', Rejected: 's-rejected', Published: 's-published' };
  const ROWS = SLIC.DATA.submissions.map(r => [r.title, r.source, r.type, r.date, r.count, r.status, r.photo, r.action, r.note]);
  const pill = s => `<span class="pill ${ST[s]}">${s}</span>`;
  const NAV = [['Dashboard', 'dashboard'], ['Upload Photographs', 'upload'], ['Competition Entry', 'entry'], ['My Submissions', 'history']];

  function shell(active, body) {
    app.innerHTML = `<header class="site-header"><a class="brand" href="index.html"><img class="logo" src="images/slic-logo.png" alt="SLIC General"><span class="sep"></span><span style="font:600 20px var(--serif);color:var(--navy);white-space:nowrap">Employee <em style="color:#C08E1E">Uploads</em></span></a>
      <nav class="nav">${NAV.map(([n, r]) => `<a href="#/${r}" class="${r === active ? 'on' : ''}">${n}</a>`).join('')}</nav>
      <div class="user" style="flex:none"><span style="display:flex;flex-direction:column;align-items:flex-end;gap:3px"><b style="font-size:14px">Dilini Perera</b><small style="color:var(--muted)">Kandy Branch</small></span><span class="avatar" style="background:var(--sky);color:var(--teal)">DP</span></div>
      <button class="burger" aria-label="Menu" onclick="document.querySelector('.mobile-nav').classList.toggle('open')"><span></span><span></span><span></span></button></header>
      <nav class="mobile-nav">${NAV.map(([n, r]) => `<a href="#/${r}" class="${r === active ? 'on' : ''}">${n}</a>`).join('')}</nav>
      <main style="background:var(--bg);min-height:calc(100vh - var(--header-h))"><div class="wrap" style="padding-top:32px;padding-bottom:48px">${body}</div></main>`;
  }
  const crumb = (t, h) => `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:24px"><span style="font-size:13px;color:var(--muted)">Dashboard / ${t}</span><h1 style="font-size:clamp(28px,3vw,36px)">${h}</h1></div>`;

  function dashboard() {
    const open = [['EVENT', '65th Anniversary & New Year 2027', 'Closes in 23 days · 31 Jan', '#B8861E', 20, '6 of 30 photos used', 'an-cake1', 'Upload', 'upload'], ['EVENT', 'Christmas Celebrations 2026', 'Closes in 4 days · 12 Dec', '#A23B2E', 0, '0 of 20 photos used', 'xm-team', 'Upload', 'upload'], ['COMPETITION', 'Anniversary Poster Competition', 'Closes 15 Jan', '#B8861E', 50, '1 draft entry', 'an-lamp', 'Continue entry', 'entry']];
    shell('dashboard', `<div class="card" style="display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap;padding:32px 36px;background:linear-gradient(100deg,#DDF3FA,#EEF8FA 55%,#F6EAC9);border:0">
      <div style="display:flex;flex-direction:column;gap:10px"><span class="eyebrow" style="justify-content:flex-start">Kandy Branch · Marketing liaison</span><h1 style="font-size:clamp(28px,3vw,40px)">Good morning, <em style="color:#C08E1E">Dilini</em></h1><span style="color:var(--slate)">2 events and 1 competition are open for your photographs.</span></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="#/upload">Upload Photographs</a><a class="btn ghost" href="#/entry">Submit Competition Entry</a></div></div>
      <div class="cols" style="margin-top:28px"><div style="display:flex;flex-direction:column;gap:16px"><h2 style="font-size:26px">Open for your submissions</h2>
      ${open.map(([k, n, d, dc, p, u, img, cta, r]) => `<div class="card" style="display:grid;grid-template-columns:minmax(120px,200px) minmax(0,1fr) auto;gap:20px;align-items:center;padding:14px;box-shadow:none">${ph(img, { style: 'height:124px;border-radius:12px' })}<div style="display:flex;flex-direction:column;gap:8px"><small style="font-weight:700;letter-spacing:.16em;color:var(--muted)">${k}</small><b style="font:600 21px/1.2 var(--serif)">${n}</b><span style="font-size:13.5px;font-weight:500;color:${dc}">${d}</span><div style="display:flex;align-items:center;gap:10px"><div class="bar" style="width:160px"><i style="width:${p}%"></i></div><small style="color:var(--slate)">${u}</small></div></div><a class="btn sm" href="#/${r}" style="background:var(--mint);color:var(--deep-teal)">${cta} →</a></div>`).join('')}</div>
      <div style="display:flex;flex-direction:column;gap:16px"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2 style="font-size:26px">My submissions</h2><a href="#/history" style="font-weight:600">View all</a></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${[['Pending approval', 12, '#8A5A00'], ['Changes requested', 3, '#9A4A0A'], ['Approved', 22, '#006775'], ['Published', 48, '#08465B']].map(([n, v, c]) => `<div class="kpi"><b style="color:${c}">${v}</b><span>${n}</span></div>`).join('')}</div>
      <div class="panel" style="background:#FFF8EE;border-color:#F3DDB8;display:flex;flex-direction:column;gap:10px">${pill('Changes Requested')}<b>Family Day 2026 · 3 photos</b><span style="color:#5E4A26;line-height:1.5;font-size:14px">“Two photos are blurred — could you upload the originals from your camera?” — Reviewer, HR</span><a class="btn sm navy" href="#/history" style="align-self:flex-start">Make corrections</a></div></div></div>`);
  }

  function upload() {
    shell('upload', crumb('Upload', 'Upload photographs') + `<div class="cols"><div class="panel" style="display:flex;flex-direction:column;gap:18px;padding:26px">
      <div class="form-grid"><label class="field">Event<select><option>65th Anniversary &amp; New Year 2027</option><option>Christmas Celebrations 2026</option></select></label><label class="field">Branch / department<select><option>Kandy Branch</option><option>Head Office · Marketing</option></select></label><label class="field">Activity (optional)<input placeholder="e.g. Lamp lighting"></label></div>
      <label class="dropzone" id="dz"><span style="width:44px;height:44px;border-radius:50%;background:var(--sky);color:var(--teal);font-size:26px;display:grid;place-items:center">+</span><b>Drag photographs here, or <span style="color:var(--teal)">browse</span></b><small style="color:var(--muted)">JPG, PNG or HEIC · up to 20 MB each · 24 remaining · on mobile you can use the camera</small><input type="file" id="file" accept="image/*" capture="environment" multiple hidden></label>
      <div style="display:flex;justify-content:space-between;align-items:baseline"><b id="selCount"></b><small style="color:var(--muted)">Captions are optional</small></div><div class="upload-grid" id="ups"></div></div>
      <div style="display:flex;flex-direction:column;gap:16px"><div class="panel"><h3>Submission guidelines</h3>${['Landscape or portrait, at least 2000 px on the long side.', 'No customer documents, screens or personal details in frame.', 'Up to 30 photographs per branch for this event.', 'Original files only — no filters or collages.'].map(g => `<p style="display:flex;gap:10px;margin:0 0 10px;font-size:13.5px;color:var(--slate);line-height:1.45"><span style="width:6px;height:6px;flex:none;margin-top:7px;background:var(--gold);transform:rotate(45deg)"></span>${g}</p>`).join('')}</div>
      <div class="panel" style="display:flex;flex-direction:column;gap:14px"><h3 style="margin:0">Publication consent</h3><label class="check"><input type="checkbox" id="consent" ${S.consent ? 'checked' : ''}>Everyone pictured has agreed to publication on the SLIC General gallery.</label><button class="btn" id="submit"></button><small style="text-align:center;color:var(--muted)">Approved photographs are published separately by the gallery team.</small></div></div></div>`);
    if (!S.files.length) S.files = [['an-lamp', 'Branch manager lights the lamp', 100], ['an-team', 'Kandy team, front office', 100], ['an-cake1', '', 100], ['an-award', '', 72], ['an-winners', '', 35], ['an-cake3', '', 8]].map(([p, c, pr]) => ({ p, c, pr }));
    const draw = () => {
      document.getElementById('selCount').textContent = S.files.length + ' photographs selected';
      document.getElementById('ups').innerHTML = S.files.map((f, i) => `<div class="up"><div style="position:relative">${f.url ? `<div class="ph" style="height:140px;border-radius:9px"><img src="${f.url}" alt=""></div>` : ph(f.p, { thumb: true, style: 'height:140px;border-radius:9px' })}<button data-rm="${i}" aria-label="Remove" style="position:absolute;right:8px;top:8px;width:24px;height:24px;border-radius:50%;border:0;background:rgba(8,40,52,.8);color:#fff">×</button></div><div class="bar"><i style="width:${f.pr}%"></i></div><input data-cap="${i}" value="${esc(f.c)}" placeholder="Add a caption…" style="height:36px;border-radius:9px;border:0;background:#F4F8F9;padding:0 10px;font:400 13px var(--sans);color:var(--navy)"></div>`).join('');
      document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.files.splice(+b.dataset.rm, 1); draw(); });
      document.querySelectorAll('[data-cap]').forEach(b => b.oninput = () => S.files[+b.dataset.cap].c = b.value);
      const s = document.getElementById('submit'); s.textContent = S.sent ? 'Sent for approval ✓' : `Submit ${S.files.length} for approval`; s.style.background = S.sent ? 'var(--navy)' : S.consent ? 'var(--teal)' : '#A9C7CD'; s.disabled = !S.consent;
    };
    const add = list => { [...list].forEach(f => S.files.push({ url: URL.createObjectURL(f), c: '', pr: 0 })); draw(); tick(); };
    const tick = () => { const t = setInterval(() => { let busy = false; S.files.forEach(f => { if (f.pr < 100) { f.pr = Math.min(100, f.pr + 12); busy = true; } }); document.querySelectorAll('.up .bar i').forEach((b, i) => S.files[i] && (b.style.width = S.files[i].pr + '%')); if (!busy) clearInterval(t); }, 300); };
    const dz = document.getElementById('dz');
    document.getElementById('file').onchange = e => add(e.target.files);
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('drag'); }; dz.ondragleave = () => dz.classList.remove('drag');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('drag'); add(e.dataTransfer.files); };
    document.getElementById('consent').onchange = e => { S.consent = e.target.checked; S.sent = false; draw(); };
    document.getElementById('submit').onclick = () => { if (S.consent) { S.sent = true; draw(); } };
    draw(); tick();
  }

  function entry() {
    const fam = S.cat === 1;
    const fields = fam ? [['Participant name', 'Sahan Perera'], ['Age category', '9–12 years'], ['Entry title', 'Sixty-Five Lamps'], ['Branch / department', 'Kandy Branch']] : [['Participant name', 'Dilini Perera'], ['Category', 'Open — employees'], ['Entry title', 'Sixty-Five Lamps'], ['Branch / department', 'Kandy Branch']];
    const perms = fam ? ['I am the parent / guardian and consent to this entry being published.', 'Only first name, initial and age may be shown publicly.'] : ['I consent to this entry being published on the SLIC General gallery.', 'This is my original work.'];
    shell('entry', crumb('Competition entry', 'Submit a competition entry') + `<div class="cols"><div class="panel" style="display:flex;flex-direction:column;gap:20px;padding:28px">
      <label class="field">Competition<select><optgroup label="Open Competitions"><option>Anniversary Poster Competition · closes 15 Jan</option></optgroup><optgroup label="Internal Competitions"><option>Employee Innovation Challenge · closes 15 Feb</option></optgroup></select></label>
      <div class="field">Who is entering?<div style="display:flex;gap:8px;flex-wrap:wrap">${['Employee', 'Family member (under 16)'].map((n, i) => `<button class="opt ${i === S.cat ? 'on' : ''}" data-c="${i}" style="flex:1;align-items:center;text-transform:none;letter-spacing:0"><b>${n}</b></button>`).join('')}</div></div>
      <div class="form-grid">${fields.map(([k, v]) => `<label class="field">${k}<input value="${v}"></label>`).join('')}</div>
      <div style="display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;align-items:center" class="dropzone">${ph('an-lamp', { style: 'height:190px;width:150px;border-radius:6px' })}<div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start;text-align:left"><b>poster-final.png</b><small style="color:var(--muted)">4.2 MB · 2480 × 3508 · portrait</small><label style="font-weight:600;color:var(--teal);cursor:pointer">Replace file<input type="file" hidden></label></div></div>
      <label class="field">Short description (optional)<textarea>Sixty-five lamps for sixty-five years — one for every year we have protected Sri Lankan families.</textarea></label>
      <div class="panel" style="background:var(--bg);border:0;display:flex;flex-direction:column;gap:10px">${perms.map(p => `<label class="check"><input type="checkbox" checked>${p}</label>`).join('')}</div>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap"><button class="btn ghost">Save draft</button><button class="btn">Submit entry</button></div></div>
      <div style="display:flex;flex-direction:column;gap:12px;align-self:start;position:sticky;top:calc(var(--header-h) + 20px)"><span class="lbl">PREVIEW · HOW IT MAY APPEAR IF PUBLISHED</span><div class="panel" style="background:linear-gradient(135deg,#FBF6EA,#fff);border-color:#EADBB5;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center"><div class="frame" style="width:230px;aspect-ratio:1/1.414">${ph('an-lamp')}</div><span style="font:italic 500 22px var(--serif)">“Sixty-Five Lamps”</span><span style="color:var(--slate);font-size:13.5px">${fam ? 'Sahan P. · Age 10 · Kandy Branch' : 'Dilini Perera · Kandy Branch'}</span></div><small style="color:var(--muted);line-height:1.5">Only fields approved for publication appear publicly. Contact details and judging notes are never shown.</small></div></div>`);
    document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { S.cat = +b.dataset.c; entry(); });
  }

  function history() {
    const tabs = ['All', 'Draft', 'Pending Approval', 'Changes Requested', 'Approved', 'Published', 'Rejected'];
    const rows = ROWS.filter(r => S.hTab === 'All' || r[5] === S.hTab);
    shell('history', crumb('My submissions', 'Submission history') + `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px">${tabs.map(t => `<button class="chip ${t === S.hTab ? 'on' : ''}" data-t="${t}" style="height:38px">${t}</button>`).join('')}</div>
      <div class="table-wrap"><table class="table"><thead><tr><th></th><th>Submission</th><th>Type</th><th>Submitted</th><th>Items</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td style="width:80px">${ph(r[6], { thumb: true, style: 'width:64px;height:48px;border-radius:8px' })}</td><td><b>${r[0]}</b><br><small style="color:var(--muted)">${r[1]}</small>${r[8] ? `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:${r[5] === 'Rejected' ? '#FBF0EE' : '#FFF8EE'};font-size:13px;line-height:1.5">${r[8]}</div>` : ''}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td>${pill(r[5])}</td><td style="text-align:right;white-space:nowrap"><a href="#">${r[7]}</a></td></tr>`).join('')}</tbody></table></div>`);
    document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.hTab = b.dataset.t; history(); });
  }

  const R = { dashboard, upload, entry, history };
  const route = () => { (R[location.hash.replace('#/', '')] || dashboard)(); window.scrollTo(0, 0); };
  window.addEventListener('hashchange', route); route();
})();
