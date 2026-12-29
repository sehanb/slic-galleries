import { useEffect, useState } from 'react';
import '../../../css/employee-guide.css';
import { usePageTransition } from '../components/Loading.jsx';

/* Employee Photograph Submission Guide (public, no sign-in, no employee data) — generic, not tied to any one activity.
   /employee-guide  ·  anchors #step-1 … #step-13, #manage-a … #manage-f, #faq
   Screenshots: captures of the Employee Uploads portal from scratch training data (frontend/public/guides/employee/*.webp),
   each with one highlighted control and a numbered callout. The PDF is exported from the training PowerPoint. */
const A = '/guides/employee/';
const PDF = A + 'SLIC_General_Employee_Photograph_Submission_Guide.pdf';
const PORTAL = '/employee';
const Pt = ({ children }) => <p className="eg-pt"><span>1</span>{children}</p>;

const STEPS = [
  { id: 'start', t: 'Getting started', d: ['dash-d', 'Employee dashboard on a computer'], m: ['dash-m', 'Employee dashboard on a phone'], access: true,
    body: <><p>Use the <b>Employee Uploads</b> portal to share photographs of company events and to enter internal competitions. There are two ways to open it — choose whichever is easier.</p>
      <p>You can use a computer or a mobile phone; the steps are the same.</p><Pt>The <b>How to upload photos</b> button on your dashboard opens this guide in a new tab at any time.</Pt></> },
  { id: 'signin', t: 'Sign in', d: ['login-d', 'Employee Uploads sign-in page'], m: ['login-m', 'Sign-in page on a phone'],
    body: <><dl className="eg-dl"><div><dt>EPF number</dt><dd>Your own employee EPF number.</dd></div><div><dt>Password</dt><dd>Your Active Directory password — the one you use to sign in to your office computer.</dd></div></dl>
      <p>Sign-in is the same whether you scanned a QR code or opened a link. No separate gallery password is needed.</p>
      <p className="eg-tip">Tick <b>Keep me signed in</b> only on your own device.</p><Pt>The sign-in form.</Pt></> },
  { id: 'activity', t: 'Choose an activity', d: ['uploads-d', 'Available uploads — events and competitions together'], m: ['uploads-m', 'Available uploads on a phone'], extra: [['picker-d', 'Choosing where photographs should go', 'd'], ['picker-m', 'Choosing a destination on a phone', 'm']],
    body: <><p><b>Available uploads</b> lists everything you can upload to. Each card has a tag:</p>
      <ul className="eg-tags"><li><em className="ev">Event</em> a company event — share photographs of the day.</li><li><em className="co">Competition</em> an internal competition — submit your entries, sometimes in categories.</li></ul>
      <p>Each card shows the closing date and how many photographs can still be uploaded. Choose <b>Upload Photos</b>. You can switch with <b>Change destination</b> at any time.</p><Pt>The activity tag.</Pt></> },
  { id: 'details', t: 'Check your details', d: ['org-d', 'Your branch shown on the dashboard'], m: ['org-m', 'Your branch on a phone'],
    body: <><p>Your name and your <b>branch</b> — or your <b>Head Office department</b> — are shown on the dashboard and above every upload.</p>
      <p>They come from the company’s employee records and decide which shared allowance your photographs count towards. They cannot be changed in the portal.</p>
      <p className="eg-tip">If your branch or department is wrong, contact your HR or ICT team before uploading.</p><Pt>Your branch or department.</Pt></> },
  { id: 'allowance', t: 'Understand your allowance', allow: true,
    body: <><p>Every activity has an upload allowance. The panel above the upload area shows three numbers:</p>
      <div className="eg-sum" aria-label="Total allowed minus already uploaded equals remaining"><span><b>Total</b>allowed</span><i>−</i><span><b>Already</b>uploaded</span><i>=</i><span className="r"><b>Remaining</b>to upload</span></div>
      <p>The allowance can belong to:</p>
      <ul><li><b>You</b> — an individual allowance just for you.</li><li><b>Your branch</b> — shared by all eligible employees in the branch.</li><li><b>Your department</b> — shared by all eligible employees in a Head Office department.</li></ul>
      <p className="eg-quote">Every photograph uploaded counts towards the allowance, even if it is not used later. On a shared allowance, coordinate with your colleagues.</p><Pt>The allowance panel.</Pt></> },
  { id: 'add', t: 'Add photographs', d: ['add-d', 'Upload area on a computer'], m: ['add-m', 'Upload area on a phone'],
    body: <><p><b>Computer:</b> click <b>Choose Photos</b>, or drag and drop photographs into the box. You can choose several at once.</p>
      <p><b>Phone:</b> tap <b>Choose Photos</b> to pick from your gallery, or <b>Take Photo</b> to use the camera.</p>
      <p className="eg-tip">JPG, PNG or WebP. Large photographs are optimised on your device before upload.</p><Pt>The upload area.</Pt></> },
  { id: 'review', t: 'Review your selection', d: ['review-d', 'Selected photographs'], m: ['review-m', 'Selected photographs on a phone'],
    body: <><ul><li>Add more with <b>Add Photos</b>, or remove one with <b>×</b>.</li><li>Add an optional <b>Caption</b> to each photograph.</li><li>The allowance panel shows how many will remain after this upload.</li></ul>
      <p>Nothing is sent until you choose <b>Submit</b>.</p><Pt>A selected photograph and its caption.</Pt></> },
  { id: 'enhance', t: 'Enhance photographs', d: ['enhance-d', 'Photo editor — Adjust'], m: ['enhance-m', 'Photo editor on a phone'], ba: true, extra: [['ba-d', 'Before / After comparison', 'd'], ['ba-m', 'Before / After on a phone', 'm']],
    body: <><p>Click or tap a photograph to open the editor. Where the activity allows editing:</p>
      <ul><li><b>Auto Enhance</b> improves brightness and colour; <b>Restore Original</b> undoes it.</li><li>Presets: <b>Original · Auto · Natural · Vibrant · Bright</b>.</li><li><b>Light</b> and <b>Colour</b> sliders for fine adjustments.</li><li><b>Before / After</b> to compare.</li><li><b>Sync to All Photos</b> applies the same look to every photograph.</li></ul>
      <p>Enhancing does not increase a photograph’s resolution.</p><Pt>Auto Enhance.</Pt></> },
  { id: 'crop', t: 'Crop photographs', d: ['crop-d', 'Crop controls'], m: ['crop-m', 'Crop controls on a phone'],
    body: <><p>Choose <b>Crop</b> in the editor:</p>
      <ul><li><b>Original</b>, <b>4:3</b> landscape or <b>3:4</b> portrait.</li><li><b>Auto Crop</b> suggests 4:3 for landscape and 3:4 for portrait photographs.</li><li><b>Drag</b> the photograph to position it, and use the <b>zoom</b> slider.</li><li>Rotate left or right if needed.</li><li>Choose <b>Apply Crop</b>, then <b>Save Changes</b> (on a phone: <b>Done</b>).</li></ul>
      <p><b>Reset Crop</b> starts again from the original.</p><Pt>The crop shape.</Pt></> },
  { id: 'submit', t: 'Submit', d: ['submit-d', 'Ready to submit'], m: ['submit-m', 'Submit on a phone'], extra: [['toast-d', 'Upload confirmation', 'd'], ['toast-m', 'Upload confirmation on a phone', 'm']],
    body: <><ol><li>Check your photographs and captions.</li><li>Tick the consent box, if one is shown.</li><li>Choose <b>Submit</b> — for example “Submit 2 Photos”.</li><li>A confirmation appears when the upload is complete, and the allowance updates.</li></ol>
      <p>Keep the page open until the confirmation appears.</p><Pt>The Submit button.</Pt></> },
  { id: 'view', t: 'View submitted photographs', d: ['submitted-d', 'Submitted photographs panel'], m: ['submitted-m', 'Submitted photographs on a phone'],
    body: <><p><b>Submitted photographs</b>, next to the upload area, shows what has already been uploaded for this activity. Choose a photograph to see it full size, or <b>View all</b> for the whole collection.</p>
      <ul><li>On a branch or department allowance you see the shared collection.</li><li>On an individual allowance and in competitions you see your own photographs.</li></ul><Pt>Submitted photographs.</Pt></> },
  { id: 'manage', t: 'Manage your submitted photographs', manage: true,
    body: <><p>Until the submission period closes you can <b>edit</b>, <b>replace</b> or <b>remove</b> the photographs <b>you</b> uploaded — even after the upload allowance has been used.</p>
      <p className="eg-tip">On a computer, point at a photograph (or move to it with the keyboard) to see the <b>Edit</b>, <b>Replace</b> and <b>Remove</b> buttons. On a phone, tap the <b>⋯</b> button on the photograph.</p></> },
  { id: 'done', t: 'Completed allowance', d: ['mfull-d', 'Upload allowance completed'], m: ['mfull-m', 'Allowance completed on a phone'],
    body: <><p>When the allowance is used, the activity shows <b>Upload allowance completed</b>. No new photographs can be added, but while the submission period is open you can still edit, replace or remove your own photographs — removing one frees a place for another upload.</p>
      <p>Trouble signing in or uploading? Please contact your HR or ICT team.</p><Pt>Upload allowance completed.</Pt></> },
];
const FAQ = [
  ['Which EPF and password should I use?', 'Your own EPF number and your Active Directory password — the one you use for your office computer. No separate gallery password is needed.'],
  ['How do I scan an event QR code?', 'Open your phone camera or a QR scanner app and point it at the QR code. Tap the link that appears, then sign in with your EPF number and password.'],
  ['Can I upload from a computer or mobile phone?', 'Yes, both. On a phone you can also take a photograph with the camera directly from the upload screen.'],
  ['What is the difference between an event and a competition?', 'An Event (teal tag) collects photographs of a company event. A Competition (purple tag) is an internal competition where you submit entries, sometimes in categories.'],
  ['Why is my upload allowance shared with my branch?', 'Some activities give one allowance to a whole branch or department so that every team is represented. Everyone eligible uploads into the same allowance until it is used.'],
  ['Can I improve photograph colours before uploading?', 'Yes, where the activity allows editing. Use Auto Enhance, a preset or the Light and Colour sliders, and compare with Before / After.'],
  ['How do I crop a photograph?', 'Open the photograph, choose Crop, pick Original, 4:3 or 3:4, drag and zoom to position it, then choose Apply Crop and Save Changes.'],
  ['Can I view photographs that I already uploaded?', 'Yes. The Submitted photographs panel on the upload screen shows the photographs already uploaded for that activity, also after the submission period has closed.'],
  ['Why can’t I upload more photographs?', 'The allowance may have been used, or the activity may be closed. Check the Remaining number on the activity card or upload screen.'],
  ['What happens when the upload allowance is completed?', 'The activity shows Upload allowance completed and no new photographs can be added. Until the deadline you can still edit, replace or remove your own photographs; removing one frees a place.'],
  ['Can I change a photograph after submitting it?', 'Yes, until the submission closing date and time. Choose Edit, Replace or Remove on your photograph in Submitted photographs. You can change only photographs you uploaded yourself.'],
  ['Does editing or replacing a photograph use more of my allowance?', 'No. Editing or replacing keeps the same place. Removing a photograph releases one place in your own, your branch’s or your department’s allowance.'],
];

/* generic illustrations — not a real, scannable QR code */
const QrArt = () => <svg viewBox="0 0 120 150" className="eg-art" aria-hidden="true"><rect x="22" y="6" width="76" height="138" rx="14" fill="#0F3B49" /><rect x="27" y="16" width="66" height="116" rx="7" fill="#fff" />
  <g fill="none" stroke="#00A5B5" strokeWidth="3" strokeLinecap="round"><path d="M38 44v-10h10M82 44v-10h-10M38 92v10h10M82 92v10h-10" /></g>
  <g fill="#0F3B49"><rect x="46" y="48" width="12" height="12" rx="2" /><rect x="62" y="48" width="12" height="12" rx="2" /><rect x="46" y="70" width="12" height="12" rx="2" /><rect x="64" y="72" width="4" height="4" /><rect x="70" y="78" width="4" height="4" /><rect x="64" y="80" width="4" height="4" /></g>
  <line x1="36" y1="68" x2="84" y2="68" stroke="#EF4056" strokeWidth="2" /><rect x="40" y="112" width="40" height="8" rx="4" fill="#00A5B5" /></svg>;
const LinkArt = () => <svg viewBox="0 0 150 120" className="eg-art" aria-hidden="true"><rect x="6" y="14" width="138" height="92" rx="10" fill="#fff" stroke="#C9C3EE" strokeWidth="2" /><path d="M6 24a10 10 0 0 1 10-10h118a10 10 0 0 1 10 10v8H6z" fill="#E9E6FA" />
  <circle cx="16" cy="23" r="2.5" fill="#EF4056" /><circle cx="24" cy="23" r="2.5" fill="#F5B83D" /><circle cx="32" cy="23" r="2.5" fill="#2FBF71" /><rect x="42" y="19" width="92" height="9" rx="4.5" fill="#fff" />
  <g fill="none" stroke="#6C5DD3" strokeWidth="5" strokeLinecap="round"><path d="M66 72l-6 6a9 9 0 0 1-13-13l8-8a9 9 0 0 1 13 0" /><path d="M84 60l6-6a9 9 0 0 1 13 13l-8 8a9 9 0 0 1-13 0" /></g></svg>;
const Access = () => <div className="eg-acc">
  <div className="eg-acc-c qr"><QrArt /><div><h3>Scan a QR code</h3><ol><li>Open your phone camera or QR scanner.</li><li>Point it at the event QR code.</li><li>Tap the link that appears.</li><li>Sign in with your EPF number and password.</li></ol></div></div>
  <div className="eg-acc-c ln"><LinkArt /><div><h3>Open the upload link</h3><ol><li>Open the link shared by your organisation.</li><li>Use a computer or a mobile phone.</li><li>Sign in with your EPF number and password.</li><li>Choose the activity and upload.</li></ol></div></div></div>;
/* "Manage your submitted photographs" — sub-steps A–F (anchors #manage-a … #manage-f) */
const MANAGE = [
  ['A', 'View submitted photographs', ['Open the event or competition.', 'Go to <b>Submitted photographs</b>.', 'The blue note shows the submission closing date and time.'], ['mview', 'Submitted photographs with the submission period note']],
  ['B', 'Edit a submitted photograph', ['Choose <b>Edit</b> on your photograph.', 'Adjust colours, brightness or contrast, or <b>Crop</b> it.', 'Choose <b>Save Changes</b> (phone: <b>Done</b>).'], ['mact', 'Edit, Replace and Remove actions'], ['medit', 'Adjusting colours'], ['mcrop', 'Cropping']],
  ['C', 'Replace a photograph', ['Choose <b>Replace</b>.', 'Choose the new photograph.', 'Make any adjustments in the editor, then save.'], ['mrep', 'The Replace action'], ['mrepe', 'Saving the replacement']],
  ['D', 'Remove a photograph', ['Choose <b>Remove</b>.', 'Confirm with <b>Remove photograph</b>.', 'One place is released in your own, your branch’s or your department’s allowance.'], ['mrm', 'Removal confirmation']],
  ['E', 'Upload another photograph', ['The allowance panel updates straight away — <b>Remaining</b> goes up by one.', 'Add a replacement or an extra photograph in the upload area and <b>Submit</b> as usual.'], ['mallow', 'Updated remaining allowance']],
  ['F', 'Submission deadline', ['Photographs can be edited, replaced or removed only before the closing date and time.', 'After it, your photographs stay visible but cannot be changed.', 'You can change only photographs you uploaded yourself.'], ['mclosed', 'The submission period has ended']],
];
const ALLOW = [['allow-emp', 'Per employee', 'Individual allowance'], ['allow-branch', 'Branch', 'Branch-shared allowance'], ['allow-dept', 'Department', 'Department-shared allowance']];

const Shot = ({ n, alt, kind, onOpen, eager }) => <button type="button" className={'eg-shot ' + kind} onClick={() => onOpen({ src: A + n + '.webp', alt })} aria-label={'View full screen: ' + alt}>
  {kind === 'd' && <span className="eg-bar" aria-hidden="true"><i /><i /><i /></span>}<span className="eg-full" aria-hidden="true">⤢</span>
  <img src={A + n + '.webp'} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" /></button>;

function BeforeAfter() {
  const [v, setV] = useState(50);
  return <figure className="eg-ba"><div className="eg-ba-w" style={{ '--v': v + '%' }}>
    <img src={A + 'ba-enhanced.webp'} alt="The same photograph after Auto Enhance" loading="lazy" />
    <img className="o" src={A + 'ba-original.webp'} alt="Original photograph before enhancement" loading="lazy" />
    <span className="eg-ba-l">Original</span><span className="eg-ba-r">Auto Enhanced</span><i className="eg-ba-h" aria-hidden="true" /></div>
    <input type="range" min="0" max="100" value={v} onChange={e => setV(+e.target.value)} aria-label="Compare original and enhanced photograph" />
    <figcaption>Drag to compare — a real result from the portal’s Auto Enhance.</figcaption></figure>;
}

const Dev = ({ m }) => m ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></svg>
  : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>;
const narrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
function Section({ s, i, view, setView, onOpen, go }) {
  const k = view[s.id] || (narrow() ? 'm' : 'd'), [al, setAl] = useState(1);
  const main = s.manage ? null : s.allow ? [ALLOW[al][0] + '-' + k, ALLOW[al][2]] : k === 'd' ? s.d : s.m;
  return <section id={'step-' + (i + 1)} className="eg-sec" data-step={i}>
    <header><span className="eg-n">{i + 1}</span><div><small>Step {i + 1} of {STEPS.length}</small><h2>{s.t}</h2></div></header>
    {s.access && <Access />}
    <div className="eg-grid"><div className="eg-txt">{s.body}{s.ba && <BeforeAfter />}</div>
      <div className="eg-media"><div className="eg-seg" role="group" aria-label="Screenshot view">{[['d', 'Desktop'], ['m', 'Mobile']].map(([x, l]) => <button key={x} type="button" aria-pressed={k === x} className={k === x ? 'on' : ''} onClick={() => setView({ ...view, [s.id]: x })}><Dev m={x === 'm'} />{l}</button>)}</div>
        {s.allow && <div className="eg-seg eg-al" role="group" aria-label="Allowance type">{ALLOW.map((x, j) => <button key={x[0]} type="button" aria-pressed={al === j} className={al === j ? 'on' : ''} onClick={() => setAl(j)}>{x[1]}</button>)}</div>}
        {main && <Shot n={main[0]} alt={main[1]} kind={k} onOpen={onOpen} eager={i === 0} />}
        {(s.extra || []).filter(e => e[2] === k).map(e => <Shot key={e[0]} n={e[0]} alt={e[1]} kind={k} onOpen={onOpen} />)}</div></div>
    {s.manage && <ol className={'eg-subs ' + k}>{MANAGE.map(([L, t, steps, ...im]) => <li key={L} id={'manage-' + L.toLowerCase()} className="eg-sub">
      <h3><span>{L}</span>{t}</h3><ol>{steps.map(x => <li key={x} dangerouslySetInnerHTML={{ __html: x }} />)}</ol>
      <div className="eg-sub-im">{im.map(([n, alt]) => <Shot key={n} n={n + '-' + k} alt={alt} kind={k} onOpen={onOpen} />)}</div></li>)}</ol>}
    <nav className="eg-pn" aria-label="Step navigation">{i > 0 ? <button type="button" onClick={() => go(i - 1)}>‹ {STEPS[i - 1].t}</button> : <span />}
      {i < STEPS.length - 1 ? <button type="button" className="nx" onClick={() => go(i + 1)}>{STEPS[i + 1].t} ›</button> : <a className="nx" href="#faq">Questions &amp; answers ›</a>}</nav>
  </section>;
}

export default function GuideApp() {
  usePageTransition();
  const [cur, setCur] = useState(0), [view, setView] = useState({}), [box, setBox] = useState(null);
  useEffect(() => { document.title = 'Employee Photograph Submission Guide — SLIC General'; document.body.classList.add('eg-body'); return () => document.body.classList.remove('eg-body'); }, []);
  useEffect(() => { const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && setCur(+e.target.dataset.step)), { rootMargin: '-35% 0px -60% 0px' });
    document.querySelectorAll('.eg-sec').forEach(x => io.observe(x)); return () => io.disconnect(); }, []);
  // direct links (#step-n): jump, then re-align once screenshots above have loaded and shifted the layout
  useEffect(() => { if (!location.hash) return; const j = () => document.querySelector(location.hash)?.scrollIntoView(), t = [50, 700, 1600].map(ms => setTimeout(j, ms));
    addEventListener('load', j, { once: true }); return () => { t.forEach(clearTimeout); removeEventListener('load', j); }; }, []);
  useEffect(() => { if (!box) return; const k = e => e.key === 'Escape' && setBox(null); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [box]);
  const go = i => { const n = Math.max(0, Math.min(STEPS.length - 1, i)); document.getElementById('step-' + (n + 1))?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); history.replaceState(null, '', '#step-' + (n + 1)); };
  return <div className="eg">
    <header className="eg-hero"><div className="eg-hero-in">
      <div className="eg-brand"><a href="/"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></a><span>Employee Uploads</span></div>
      <h1>Employee Photograph Submission Guide</h1>
      <p>How to sign in, choose an activity, and upload, enhance, crop and submit your photographs.</p>
      <div className="eg-cta"><a className="eg-btn" href={PORTAL}>Open Employee Portal</a><a className="eg-btn ghost" href={PDF} download>Download PDF Guide</a></div></div>
    </header>
    <div className="eg-body-w">
      <nav className="eg-nav" aria-label="Guide chapters"><ol>{STEPS.map((s, i) => <li key={s.id}><a href={'#step-' + (i + 1)} className={cur === i ? 'on' : ''} aria-current={cur === i ? 'step' : undefined}><span>{i + 1}</span>{s.t}</a></li>)}</ol><a className="eg-faqlink" href="#faq">Questions &amp; answers</a></nav>
      <main className="eg-main">
        <div className="eg-mbar"><label><span className="eg-vh">Chapter</span><select value={cur} onChange={e => go(+e.target.value)}>{STEPS.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.t}</option>)}</select></label>
          <div className="eg-prog" aria-hidden="true"><i style={{ width: ((cur + 1) / STEPS.length * 100) + '%' }} /></div>
          <p aria-live="polite">Step {cur + 1} of {STEPS.length} — {STEPS[cur].t}</p>
          <div><button type="button" disabled={cur === 0} onClick={() => go(cur - 1)}>‹ Previous</button><button type="button" disabled={cur === STEPS.length - 1} onClick={() => go(cur + 1)}>Next ›</button></div></div>
        {STEPS.map((s, i) => <Section key={s.id} s={s} i={i} view={view} setView={setView} onOpen={setBox} go={go} />)}
        <section className="eg-done"><h2>You’re ready!</h2><p>Share your moments with the SLIC General family.</p><a className="eg-btn" href={PORTAL}>Open Employee Portal</a></section>
        <section id="faq" className="eg-faq"><h2>Questions &amp; answers</h2>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
        <p className="eg-foot"><a href="#top" onClick={e => { e.preventDefault(); scrollTo({ top: 0 }); }}>Back to top ↑</a><a href={PDF} download>Download the PDF guide</a></p>
      </main></div>
    {box && <div className="eg-box" role="dialog" aria-modal="true" aria-label={box.alt} onClick={() => setBox(null)}><img src={box.src} alt={box.alt} /><button type="button" aria-label="Close" onClick={() => setBox(null)}>×</button></div>}
  </div>;
}
