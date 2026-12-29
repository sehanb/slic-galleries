/* SLIC General Galleries — the one place that names the data files (and the future Oracle tables).
   Every business table is GALLERY_<NAME>: data/GALLERY_<NAME>.json today, table GALLERY_<NAME> in Oracle later.
   Code refers to tables by their short logical name ('events', 'event_submissions' …); this file maps it to the file.
   Used by tools/validate.mjs (the .NET API has its own mapping: backend/SLIC.Galleries.Api/Data/Json/JsonTables.cs).
   The development-only sign-in file (data/GALLERY_AUTH_DEV.json) is not a table and is named only in js/auth/auth.js. */
(function (root) {
  const DATA_FILES = {
    ADMIN_AUDIT: 'GALLERY_ADMIN_AUDIT.json',
    ADMIN_USERS: 'GALLERY_ADMIN_USERS.json',
    CATEGORIES: 'GALLERY_CATEGORIES.json',
    COMPETITIONS: 'GALLERY_COMPETITIONS.json',
    DEPARTMENTS: 'GALLERY_DEPARTMENTS.json',
    EMPLOYEES: 'GALLERY_EMPLOYEES.json',
    EVENTS: 'GALLERY_EVENTS.json',
    EVENT_SUBMISSIONS: 'GALLERY_EVENT_SUBMISSIONS.json',
    INTERNAL_SUBMISSIONS: 'GALLERY_INTERNAL_SUBMISSIONS.json',
    OPEN_SUBMISSIONS: 'GALLERY_OPEN_SUBMISSIONS.json',
    REGION_BRANCH: 'GALLERY_REGION_BRANCH.json',
    REVIEW_HISTORY: 'GALLERY_REVIEW_HISTORY.json',
    SETTINGS: 'GALLERY_SETTINGS.json',
    WEBSITE_CONTENT: 'GALLERY_WEBSITE_CONTENT.json'
  };
  const TABLES = Object.keys(DATA_FILES).map(k => k.toLowerCase());          // logical names used in code: 'events', 'review_history' …
  const fileOf = name => { const f = DATA_FILES[String(name).toUpperCase()]; if (!f) throw new Error('Unknown table ' + name); return f; };
  const tableOf = name => fileOf(name).replace(/\.json$/, '');               // GALLERY_EVENTS — the Oracle table name
  const api = { DATA_FILES, TABLES, fileOf, tableOf, DIR: 'data/' };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GALLERY_DATA = api;
})(typeof window !== 'undefined' ? window : globalThis);
