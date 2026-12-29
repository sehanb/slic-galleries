import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyTarget } from './legacy.js';

test('QR and shared links from the old pages keep working', () => {
  assert.equal(legacyTarget('/portal.html', '#/upload?event=xmas'), '/employee/upload?event=xmas');
  assert.equal(legacyTarget('/portal.html', '#/entry?competition=staff-photography-2026'), '/employee/entry?competition=staff-photography-2026');
  assert.equal(legacyTarget('/submit.html', '#/open-competition/road-safety-art-2026'), '/submit/open-competition/road-safety-art-2026');
  assert.equal(legacyTarget('/index.html', '#/event?id=awards'), '/event/awards');
  assert.equal(legacyTarget('/', '#/competitions/open'), '/open-competitions');
  assert.equal(legacyTarget('/', '#/gallery'), '/gallery');
  assert.equal(legacyTarget('/admin.html', '#/approvals'), '/admin/approvals');
  assert.equal(legacyTarget('/galleries/portal.html', '#/dashboard'), '/employee/dashboard');
  assert.equal(legacyTarget('/event/awards', ''), null);
});
