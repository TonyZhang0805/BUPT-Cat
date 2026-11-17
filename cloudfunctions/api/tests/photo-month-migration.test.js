'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { backfillPhotoMonths } = require('../handlers/maintenance');
const { currentMonth } = require('../lib/photo-month');

const owner = { _id: 'o1', role: 'owner' };

function cat(id, photos) {
  return { _id: id, name: id, deleted: false, status: 'approved', photos };
}

test('backfillPhotoMonths：缺失的补本月，已有合法月份原样保留，幂等', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', [
        { photoId: 'p1', status: 'approved' },
        { photoId: 'p2', status: 'approved', takenMonth: '2024-06' },
        { photoId: 'p3', status: 'pending', takenMonth: 'bad' },
      ]),
      cat('c2', []),
      { _id: 'c3', name: '已删除猫', deleted: true, photos: [{ photoId: 'p4', status: 'approved' }] },
    ],
  });

  const first = await backfillPhotoMonths({ db, user: owner });
  assert.equal(first.month, currentMonth());
  assert.equal(first.updatedCats, 1);
  assert.equal(first.updatedPhotos, 2);

  const photos = db.get('cats', 'c1').photos;
  assert.equal(photos[0].takenMonth, first.month);
  assert.equal(photos[1].takenMonth, '2024-06');
  assert.equal(photos[2].takenMonth, first.month, '非法值也补本月');
  assert.equal(db.get('cats', 'c3').photos[0].takenMonth, undefined, '已删除猫不处理');

  const second = await backfillPhotoMonths({ db, user: owner });
  assert.equal(second.updatedCats, 0);
  assert.equal(second.updatedPhotos, 0);
});

test('backfillPhotoMonths：只允许 owner', async () => {
  for (const user of [{ _id: 'a1', role: 'admin' }, { _id: 'u1', role: 'user' }, null]) {
    const db = createFakeDb({ cats: [cat('c1', [{ photoId: 'p1' }])] });
    await assert.rejects(
      () => backfillPhotoMonths({ db, user }),
      (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.owner.only'
    );
    assert.equal(db.get('cats', 'c1').photos[0].takenMonth, undefined);
  }
});
