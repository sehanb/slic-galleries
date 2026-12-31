/* Winner validation from the competition's own judging settings (backend: Services/WinnerRules.cs — keep the two in step).
   1. One award per entry: the same photograph (entry id = "<submission id>:<file name>") cannot be selected twice.
   2. winnersN (when set): at most that many winners in each category.
   3. Unique positions only where the rules ask for them: Ranked format, exclusive (default), more than one award title, and the
      title is a position (1st Place, Gold, Runner-up …). Recognition titles — Winner, Merit Award, Special Recognition,
      Finalist, Highly Commended … — may be given to any number of entries, as may every title under Equal recognition.
   Award labels are never used to detect duplicate entries. */
const REPEATABLE = /^(winner|winners|merit|merit award|certificate of merit|special recognition|special award|special mention|finalist|finalists|highly commended|commended|honou?rable mention|recognition|participation|consolation|consolation prize|shortlisted)$/i;

/** J: judging settings ({ winnerMode, exclusive, winnersN }); titles: the competition's award titles. */
export const isPosition = (J, titles, award) =>
  (J?.winnerMode || 'ranked') === 'ranked' && J?.exclusive !== false && (titles || []).length > 1 && !REPEATABLE.test(String(award || '').trim());

/** The rank saved with an award: its place in the title list for a position, otherwise none (''). */
export const rankOf = (J, titles, award) => {
  if (!isPosition(J, titles, award)) return '';
  const i = titles.findIndex(t => t.toLowerCase() === String(award).trim().toLowerCase());
  return i < 0 ? '' : i + 1;
};

/** Every problem with a winners list ([] = valid). winners: [{ entry, award }]; catOf(entry) → category id; catName(id) → label. */
export function winnerProblems(winners, J, titles, catOf, catName = c => c) {
  const e = [], seen = new Set(), by = new Map();
  for (const w of winners) {
    if (seen.has(w.entry)) e.push(`The same entry (${w.entry.slice(w.entry.indexOf(':') + 1)}) is selected more than once.`);
    seen.add(w.entry);
    const c = catOf(w.entry) || ''; by.set(c, [...(by.get(c) || []), w]);
  }
  for (const [c, L] of by) {
    const nm = (c && catName(c)) || 'the competition';
    if (+J?.winnersN > 0 && L.length > +J.winnersN) e.push(`${nm}: ${L.length} winners selected, the limit is ${J.winnersN}.`);
    const n = {}; L.filter(w => isPosition(J, titles, w.award)).forEach(w => { const k = w.award.trim().toLowerCase(); n[k] = (n[k] || 0) + 1; if (n[k] === 2) e.push(`${nm}: “${w.award.trim()}” is a ranked position and can be given only once.`); });
  }
  return [...new Set(e)];
}
