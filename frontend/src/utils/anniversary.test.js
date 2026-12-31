import test from 'node:test';
import assert from 'node:assert/strict';
import { anniversaryYears } from './anniversary.js';

test('anniversary: never below 65, then the Sri Lanka calendar year minus 1962', () => {
  for (const [y, n] of [[2026, 65], [2027, 65], [2028, 66], [2029, 67], [2030, 68], [2037, 75]]) assert.equal(anniversaryYears(new Date(`${y}-06-15T12:00:00Z`)), n);
  assert.equal(anniversaryYears(new Date('2027-12-31T18:00:00Z')), 65);   // still 2027 in Colombo
  assert.equal(anniversaryYears(new Date('2027-12-31T19:00:00Z')), 66);   // 1 Jan 2028 in Colombo (UTC+5:30)
});
