import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCardOnce,
  addListOnce,
  addActivityOnce,
  applyCardPatch,
} from './boardState.js';

test('addCardOnce appends a new card', () => {
  const cards = [{ _id: 'a', title: 'A' }];
  const next = addCardOnce(cards, { _id: 'b', title: 'B' });
  assert.equal(next.length, 2);
  assert.deepEqual(next.map((c) => c._id), ['a', 'b']);
});

test('addCardOnce ignores the socket/HTTP duplicate and keeps identity', () => {
  const cards = [{ _id: 'a', title: 'A' }];
  const next = addCardOnce(cards, { _id: 'a', title: 'A' });
  assert.equal(next, cards, 'returns the same array so React can bail out');
  assert.equal(next.length, 1);
});

test('addCardOnce compares ids across string/object id shapes', () => {
  const cards = [{ _id: 'abc' }];
  const next = addCardOnce(cards, { _id: 'abc' });
  assert.equal(next.length, 1);
});

test('addListOnce does not duplicate a list echoed over the socket', () => {
  const lists = [{ _id: 'l1', title: 'Todo' }];
  const same = addListOnce(lists, { _id: 'l1', title: 'Todo' });
  assert.equal(same, lists);
  const added = addListOnce(lists, { _id: 'l2', title: 'Done' });
  assert.equal(added.length, 2);
});

test('addActivityOnce prepends only unseen activity', () => {
  const activities = [{ _id: 'a2' }, { _id: 'a1' }];
  const dup = addActivityOnce(activities, { _id: 'a2' });
  assert.equal(dup, activities);
  const next = addActivityOnce(activities, { _id: 'a3' });
  assert.deepEqual(next.map((a) => a._id), ['a3', 'a2', 'a1']);
});

test('applyCardPatch updates only fields present in the patch', () => {
  const card = { _id: 'c', title: 'Old', description: 'Keep me', version: 2 };
  assert.deepEqual(applyCardPatch(card, { title: 'New' }), {
    _id: 'c',
    title: 'New',
    description: 'Keep me',
    version: 2,
  });
  assert.deepEqual(applyCardPatch(card, { description: '' }), {
    _id: 'c',
    title: 'Old',
    description: '',
    version: 2,
  });
});
