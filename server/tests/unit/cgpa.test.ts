import { describe, it, expect } from 'vitest';
import { computeCgpa, semesterGpas, whatIfCgpa, round2, type GradedCourse } from '../../src/services/cgpa.service.js';

const course = (code: string, credits: number, letter: string, points: number, semester = 'Fall 2026'): GradedCourse => ({
  courseCode: code,
  courseTitle: `Title ${code}`,
  credits,
  letter,
  points,
  semesterName: semester,
});

describe('computeCgpa', () => {
  it('computes the credit-weighted CGPA', () => {
    const courses = [course('A101', 3, 'A', 4.0), course('B102', 3, 'B', 3.0), course('C103', 2, 'F', 0.0)];
    const result = computeCgpa(courses);
    // (3*4 + 3*3 + 2*0) / 8 = 21/8 = 2.625 → 2.63
    expect(result.cgpa).toBe(2.63);
    expect(result.totalCredits).toBe(8);
    expect(result.earnedCredits).toBe(6); // F earns nothing
  });

  it('returns null cgpa when nothing graded', () => {
    expect(computeCgpa([]).cgpa).toBeNull();
  });

  it('matches the classic 3.39 example shape', () => {
    const courses = [course('A', 3, 'A-', 3.7), course('B', 3, 'B', 3.0), course('C', 4, 'B+', 3.3), course('D', 3, 'A', 4.0)];
    const result = computeCgpa(courses);
    const manual = round2((3 * 3.7 + 3 * 3.0 + 4 * 3.3 + 3 * 4.0) / 13);
    expect(result.cgpa).toBe(manual);
    expect(result.cgpa).toBeGreaterThan(3.3);
    expect(result.cgpa).toBeLessThan(3.5);
  });
});

describe('semesterGpas', () => {
  it('groups GPA by semester', () => {
    const courses = [
      course('A101', 3, 'A', 4.0, 'Spring 2026'),
      course('B102', 3, 'C', 2.0, 'Fall 2026'),
      course('C103', 3, 'A', 4.0, 'Spring 2026'),
    ];
    const semesters = semesterGpas(courses);
    const spring = semesters.find((s) => s.semesterName === 'Spring 2026')!;
    expect(spring.gpa).toBe(4.0);
    expect(spring.credits).toBe(6);
    const fall = semesters.find((s) => s.semesterName === 'Fall 2026')!;
    expect(fall.gpa).toBe(2.0);
  });
});

describe('whatIfCgpa', () => {
  it('projects the CGPA with hypothetical grades deterministically', () => {
    const graded = [course('A101', 3, 'A', 4.0), course('B102', 3, 'C', 2.0)];
    const hypothetical = [
      { courseCode: 'C103', courseTitle: 'T', credits: 3, semesterName: 'Projected', letter: 'A', points: 4.0 },
      { courseCode: 'D104', courseTitle: 'T', credits: 3, semesterName: 'Projected', letter: 'B', points: 3.0 },
    ];
    const result = whatIfCgpa(graded, hypothetical);
    expect(result.currentCgpa).toBe(3.0);
    // (3*4 + 3*2 + 3*4 + 3*3) / 12 = 39/12 = 3.25
    expect(result.projectedCgpa).toBe(3.25);
    expect(result.breakdown.filter((b) => b.source === 'hypothetical')).toHaveLength(2);
  });
});

describe('round2', () => {
  it('rounds to two decimals', () => {
    expect(round2(3.14159)).toBe(3.14);
    expect(round2(2.675)).toBe(2.68);
  });
});
