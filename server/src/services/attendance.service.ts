/**
 * Attendance calculations — pure, deterministic functions.
 */

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  excused: number;
}

/** late and excused sessions count toward attendance; only 'absent' hurts. */
export function attendancePercent(counts: AttendanceCounts): number | null {
  const total = counts.present + counts.absent + counts.late + counts.excused;
  if (total === 0) return null;
  const attended = counts.present + counts.late + counts.excused;
  return Math.round((attended / total) * 1000) / 10;
}

export function isBelowThreshold(percent: number | null, threshold: number): boolean {
  return percent !== null && percent < threshold;
}

export function countsFromStatuses(statuses: AttendanceStatus[]): AttendanceCounts {
  const counts: AttendanceCounts = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const s of statuses) counts[s] += 1;
  return counts;
}
