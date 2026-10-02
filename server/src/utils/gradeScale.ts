/**
 * Standard 4.0 letter grade scale. Deterministic — never delegated to the LLM.
 */
export const GRADE_SCALE: Record<string, number> = {
  'A': 4.0,
  'A-': 3.7,
  'B+': 3.3,
  'B': 3.0,
  'B-': 2.7,
  'C+': 2.3,
  'C': 2.0,
  'C-': 1.7,
  'D+': 1.3,
  'D': 1.0,
  'F': 0.0,
};

export function gradePointFor(letter: string): number | null {
  const key = letter.trim().toUpperCase();
  if (!(key in GRADE_SCALE)) return null;
  return GRADE_SCALE[key];
}

export const VALID_GRADES = Object.keys(GRADE_SCALE);
