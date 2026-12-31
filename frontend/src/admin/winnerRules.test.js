import assert from 'node:assert/strict';
import test from 'node:test';
import { isPosition, rankOf, winnerProblems } from './winnerRules.js';

const cat = w => w.split('|')[0];   // test entries: "<category>|<submission>:<file>"
const W = (c, n, award = 'Winner') => Array.from({ length: n }, (_, i) => ({ entry: `${c}|${100 + i}:${c}_${i}.jpg`, award }));
const check = (list, J, titles) => winnerProblems(list, J, titles, cat);
const ranked = { winnerMode: 'ranked', exclusive: true }, places = ['1st Place', '2nd Place', '3rd Place', 'Merit Award'];

test('many equal "Winner" awards in one category are valid', () => {
  assert.deepEqual(check(W('a1', 10), ranked, ['Winner']), []);
  assert.deepEqual(check(W('a1', 10), { winnerMode: 'equal' }, ['Winner']), []);
});

test('Children\'s Day shape: 3 age groups × 10 Winners with a limit of 10 per category', () => {
  const all = [...W('a1', 10), ...W('a2', 10), ...W('a3', 10)];
  assert.deepEqual(check(all, { ...ranked, winnersN: 10 }, ['Winner']), []);
  assert.equal(all.every(w => rankOf(ranked, ['Winner'], w.award) === ''), true);
});

test('the per-category limit is enforced', () => {
  assert.match(check(W('a1', 11), { winnersN: 10 }, ['Winner'])[0], /11 winners selected, the limit is 10/);
});

test('ranked positions are unique per category; recognition titles repeat', () => {
  assert.equal(isPosition(ranked, places, '1st Place'), true);
  assert.equal(isPosition(ranked, places, 'Merit Award'), false);
  assert.match(check([...W('a1', 2, '1st Place')], ranked, places)[0], /“1st Place” is a ranked position/);
  assert.deepEqual(check([...W('a1', 1, '1st Place'), ...W('a2', 1, '1st Place')], ranked, places), []);   // one per category
  assert.deepEqual(check(W('a1', 5, 'Merit Award'), ranked, places), []);
  assert.equal(rankOf(ranked, places, '2nd Place'), 2);
});

test('shared positions are allowed when the competition is not exclusive or uses equal recognition', () => {
  assert.deepEqual(check(W('a1', 2, '1st Place'), { ...ranked, exclusive: false }, places), []);
  assert.deepEqual(check(W('a1', 2, '1st Place'), { winnerMode: 'equal' }, places), []);
});

test('the same entry cannot be selected twice, whatever the award labels', () => {
  const one = W('a1', 1)[0];
  assert.match(check([one, { ...one, award: 'Merit Award' }], ranked, ['Winner'])[0], /same entry/);
});
