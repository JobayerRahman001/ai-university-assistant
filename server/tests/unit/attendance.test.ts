import { describe, it, expect } from 'vitest';
import { attendancePercent, isBelowThreshold, countsFromStatuses, type AttendanceStatus } from '../../src/services/attendance.service.js';

describe('attendancePercent', () => {
  it('computes percent treating late and excused as attended', () => {
    const counts = countsFromStatuses([
      ...Array<AttendanceStatus>(16).fill('present'),
      'absent',
      'late',
    ]);
    // 18 classes: 16 present + 1 late attended = 17/18 = 94.4%
    expect(attendancePercent(counts)).toBe(94.4);
  });

  it('returns null when there are no records', () => {
    expect(attendancePercent({ present: 0, absent: 0, late: 0, excused: 0 })).toBeNull();
  });

  it('matches the CSE313 example: 18 present, 3 absent = 85.7%', () => {
    const counts = countsFromStatuses([...Array(18).fill('present'), ...Array(3).fill('absent')]);
    expect(attendancePercent(counts)).toBe(85.7);
  });
});

describe('isBelowThreshold', () => {
  it('flags below 75%', () => {
    expect(isBelowThreshold(74.9, 75)).toBe(true);
    expect(isBelowThreshold(75, 75)).toBe(false);
    expect(isBelowThreshold(null, 75)).toBe(false);
  });
});
