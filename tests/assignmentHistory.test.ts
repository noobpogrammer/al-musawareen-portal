import assert from 'node:assert/strict';
import test from 'node:test';
import { mapAssignmentFromDb, mapAssignmentToDb } from '../src/utils/assignmentHelpers';
import { calculateStarRating, calculateUserAverageRating } from '../src/utils/starRating';
import type { ShotReport, UserProfile } from '../src/types';

const raw = {
  id: 'history-test', date: '2026-10-01', topics: ['A', 'B', 'C', 'D'],
  assigned_users: ['99180002'], data_copying_deadline_date: '2026-10-02',
  data_copying_deadline_time: '08:00 PM', member_decline_reasons: { '99180002': 'Historical reason' }
};
const before = mapAssignmentFromDb(raw);
const after = mapAssignmentFromDb({ ...raw, deleted_at: '2026-10-18T06:00:00Z', deleted_by: 'admin-test' });
const user = { itsNumber: '99180002' } as UserProfile;
const report = {
  id: 'report-test', assignmentId: raw.id, itsNumber: user.itsNumber,
  timestamp: '2026-10-03T12:00:00Z', completedTouchPoints: ['A', 'B'], grade: 'A',
  redStarFlags: { assignmentCancelledFault: true }
} as ShotReport;

test('deletion preserves computed gold/red stars, deadline penalties and completion details', () => {
  const rating = calculateStarRating(report, before, user);
  assert.equal(rating.goldStars, 1);
  assert.equal(rating.redStars, 2);
  assert.equal(rating.completionPercent, 50);
  assert.deepEqual(calculateStarRating(report, after, user), rating);
  assert.deepEqual(calculateUserAverageRating([report], [after], user),
    calculateUserAverageRating([report], [before], user));
  // Demonstrate why discarding assignment context would corrupt historical stars.
  assert.notDeepEqual(calculateStarRating(report, undefined, user), rating);
});

test('deletion preserves administrative star overrides and grades', () => {
  const overridden = { ...report, adminOverride: { goldStars: 2.5, redStars: 3, isOverride: true, note: 'Historical override' } };
  assert.deepEqual(calculateStarRating(overridden, after, user), calculateStarRating(overridden, before, user));
  assert.equal(overridden.grade, 'A');
  assert.equal(calculateStarRating(overridden, after, user).goldStars, 2.5);
});

test('database mapping keeps deletion audit separate from editable assignment fields', () => {
  assert.equal(after.deletedAt, '2026-10-18T06:00:00Z');
  assert.equal(after.deletedBy, 'admin-test');
  const update = mapAssignmentToDb(after);
  assert.equal('deleted_at' in update, false);
  assert.equal('deleted_by' in update, false);
  assert.deepEqual([before, after].filter(a => !a.deletedAt), [before]);
});
