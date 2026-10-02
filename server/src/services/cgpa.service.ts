/**
 * CGPA engine — pure, deterministic functions. Never delegated to the LLM.
 */

export interface GradedCourse {
  courseCode: string;
  courseTitle: string;
  credits: number;
  letter: string;
  points: number;
  semesterName: string;
}

export interface SemesterGpa {
  semesterName: string;
  gpa: number;
  credits: number;
  courses: number;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeCgpa(courses: GradedCourse[]): { cgpa: number | null; totalCredits: number; earnedCredits: number } {
  let creditPoints = 0;
  let totalCredits = 0;
  let earnedCredits = 0;
  for (const c of courses) {
    creditPoints += c.credits * c.points;
    totalCredits += c.credits;
    if (c.points > 0) earnedCredits += c.credits;
  }
  return {
    cgpa: totalCredits > 0 ? round2(creditPoints / totalCredits) : null,
    totalCredits,
    earnedCredits,
  };
}

export function semesterGpas(courses: GradedCourse[]): SemesterGpa[] {
  const bySemester = new Map<string, GradedCourse[]>();
  for (const c of courses) {
    const list = bySemester.get(c.semesterName) ?? [];
    list.push(c);
    bySemester.set(c.semesterName, list);
  }
  const result: SemesterGpa[] = [];
  for (const [semesterName, list] of bySemester) {
    const { cgpa, totalCredits } = computeCgpa(list);
    result.push({ semesterName, gpa: cgpa ?? 0, credits: totalCredits, courses: list.length });
  }
  // Order semesters by first course appearance in chronological order provided by caller.
  return result;
}

export interface HypotheticalGrade {
  courseCode: string;
  courseTitle: string;
  credits: number;
  semesterName: string;
  letter: string;
  points: number;
}

/**
 * What-if projection: combines already-graded courses with hypothetical grades
 * for selected ungraded courses and computes the projected CGPA deterministically.
 */
export function whatIfCgpa(
  gradedCourses: GradedCourse[],
  hypothetical: HypotheticalGrade[],
): { currentCgpa: number | null; projectedCgpa: number | null; breakdown: Array<{ courseCode: string; letter: string; credits: number; points: number; source: 'actual' | 'hypothetical' }> } {
  const breakdown = [
    ...gradedCourses.map((c) => ({ courseCode: c.courseCode, letter: c.letter, credits: c.credits, points: c.points, source: 'actual' as const })),
    ...hypothetical.map((c) => ({ courseCode: c.courseCode, letter: c.letter, credits: c.credits, points: c.points, source: 'hypothetical' as const })),
  ];
  const current = computeCgpa(gradedCourses);
  const projected = computeCgpa([...gradedCourses, ...hypothetical.map((h) => ({ ...h, letter: h.letter, points: h.points }))]);
  return {
    currentCgpa: current.cgpa,
    projectedCgpa: projected.cgpa,
    breakdown,
  };
}
