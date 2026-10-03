/**
 * Seed script — creates realistic demo data through the REAL services:
 * documents are ingested through the actual extraction/chunking/embedding
 * pipeline so RAG works out of the box.
 *
 * Usage:
 *   npm run seed            → seeds only if the database is empty
 *   npm run seed -- --reset → deletes all data and seeds again
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { hashPassword } from './utils/password.js';
import { processDocument, newStoredFilename } from './services/documents.service.js';
import { gradePointFor } from './utils/gradeScale.js';
import { config, ensureDirectories } from './config.js';
import { logger } from './utils/logger.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed-materials');
const reset = process.argv.includes('--reset');

const db = await createDatabase();
await runMigrations(db);

// ─────────────────────────── Universities ───────────────────────────
// Migration 002 creates the demo university and backfills existing data.
// IUB is the first supported university: directory-level facts only — the
// platform never claims official IUB integration, policies or catalogs.

await db.query(
  `INSERT INTO universities (name, short_name, country, city, status)
   VALUES ('Independent University, Bangladesh', 'IUB', 'Bangladesh', 'Dhaka', 'active')
   ON CONFLICT (name) DO NOTHING`,
);
await db.query(
  `INSERT INTO programs (university_id, name, degree_type, is_official)
   SELECT u.id, v.name, v.degree, false
   FROM universities u
   CROSS JOIN (VALUES
     ('BSc in Computer Science and Engineering (community-suggested)', 'BSc'),
     ('BSc in Electrical and Electronic Engineering (community-suggested)', 'BSc'),
     ('BBA (community-suggested)', 'BBA'),
     ('MBA (community-suggested)', 'MBA')
   ) AS v(name, degree)
   WHERE u.name = 'Independent University, Bangladesh'
   ON CONFLICT (university_id, name) DO NOTHING`,
);

const existing = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM users WHERE role = 'admin'");
if (existing.rows[0].count > 0 && !reset) {
  logger.info('Database already seeded. Use `npm run seed -- --reset` to reseed.');
  await db.close();
  process.exit(0);
}

if (reset) {
  logger.info('Resetting database...');
  await db.transaction(async (tx) => {
    await tx.query(`
      TRUNCATE TABLE audit_logs, notifications, announcements, flashcards, quiz_attempts, quiz_questions, quizzes,
        study_tasks, study_plans, messages, conversations, document_chunks, documents,
        grades, attendance, exams, submissions, assignments, enrollments, courses,
        academic_sessions, students, instructors, departments, users
      RESTART IDENTITY CASCADE
    `);
  });
  // Remove stale uploads.
  ensureDirectories();
  for (const f of fs.readdirSync(config.uploadDir)) fs.unlinkSync(path.join(config.uploadDir, f));
}

logger.info('Seeding...');

// ─────────────────────────── Departments & sessions ───────────────────────────
const departments = await db.query<{ id: string; code: string }>(
  `INSERT INTO departments (name, code) VALUES
     ('Computer Science and Engineering', 'CSE'),
     ('Electrical and Electronic Engineering', 'EEE'),
     ('Mathematics', 'MTH'),
     ('Business Administration', 'BBA')
   RETURNING id, code`,
);
const dept = Object.fromEntries(departments.rows.map((d) => [d.code, d.id]));

const sessions = await db.query<{ id: string; name: string }>(
  `INSERT INTO academic_sessions (name, start_date, end_date, is_current) VALUES
     ('Spring 2026', '2026-01-15', '2026-05-30', false),
     ('Fall 2026', '2026-09-01', '2026-12-20', true)
   RETURNING id, name`,
);
const session = Object.fromEntries(sessions.rows.map((s) => [s.name, s.id]));

// ─────────────────────────── Users ───────────────────────────
async function createUser(email: string, password: string, fullName: string, role: string, profile: Record<string, unknown> = {}) {
  const hash = await hashPassword(password);
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email, hash, fullName, role],
  );
  const id = rows[0].id;
  if (role === 'student') {
    await db.query('INSERT INTO students (user_id, student_number, department_id, enrollment_year) VALUES ($1, $2, $3, $4)', [
      id,
      profile.studentNumber ?? null,
      profile.departmentId ?? null,
      profile.enrollmentYear ?? 2024,
    ]);
  } else if (role === 'instructor') {
    await db.query('INSERT INTO instructors (user_id, department_id, title, office) VALUES ($1, $2, $3, $4)', [
      id,
      profile.departmentId ?? null,
      profile.title ?? null,
      profile.office ?? null,
    ]);
  }
  return id;
}

const adminId = await createUser('admin@university.edu', 'Admin@123', 'System Administrator', 'admin');
const smithId = await createUser('j.smith@university.edu', 'Instructor@123', 'Dr. James Smith', 'instructor', {
  departmentId: dept.CSE,
  title: 'Associate Professor',
  office: 'CSE Building, Room 402',
});
const chenId = await createUser('m.chen@university.edu', 'Instructor@123', 'Dr. Maria Chen', 'instructor', {
  departmentId: dept.CSE,
  title: 'Assistant Professor',
  office: 'CSE Building, Room 318',
});
const alexId = await createUser('alex@university.edu', 'Student@123', 'Alex Johnson', 'student', {
  studentNumber: '2024-CSE-014',
  departmentId: dept.CSE,
  enrollmentYear: 2024,
});
const mayaId = await createUser('maya@university.edu', 'Student@123', 'Maya Rahman', 'student', {
  studentNumber: '2024-CSE-027',
  departmentId: dept.CSE,
  enrollmentYear: 2024,
});
const omarId = await createUser('omar@university.edu', 'Student@123', 'Omar Faruk', 'student', {
  studentNumber: '2023-CSE-045',
  departmentId: dept.CSE,
  enrollmentYear: 2023,
});
const saraId = await createUser('sara@university.edu', 'Student@123', 'Sara Ahmed', 'student', {
  studentNumber: '2024-CSE-033',
  departmentId: dept.CSE,
  enrollmentYear: 2024,
});
const studentIds = [alexId, mayaId, omarId, saraId];
void adminId;

// ─────────────────────────── Courses ───────────────────────────
async function createCourse(code: string, title: string, credits: number, instructorId: string, sessionId: string, description: string, syllabus: string, schedule: object) {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO courses (code, title, credits, description, syllabus, schedule, department_id, instructor_id, session_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [code, title, credits, description, syllabus, JSON.stringify(schedule), dept.CSE, instructorId, sessionId],
  );
  return rows[0].id;
}

const cse313 = await createCourse(
  'CSE313',
  'Compiler Design',
  3,
  smithId,
  session['Fall 2026'],
  'Principles of compiler construction: lexical analysis, parsing, syntax-directed translation, intermediate code generation, code optimization and runtime environments.',
  'Week 1-2: Introduction & Lexical Analysis\nWeek 3-5: Parsing\nWeek 6-7: Syntax Directed Translation\nWeek 8: Midterm\nWeek 9-10: Intermediate Code Generation\nWeek 11-12: Code Optimization\nWeek 13-14: Code Generation & Runtime Environments',
  { days: ['Sun', 'Tue'], time: '10:00 - 11:30', room: 'CSE-201' },
);
const cse216 = await createCourse(
  'CSE216',
  'Data Structures',
  3,
  chenId,
  session['Fall 2026'],
  'Fundamental data structures: arrays, linked lists, stacks, queues, trees, hash tables and graphs, with complexity analysis and applications.',
  'Week 1-3: Linear Structures\nWeek 4-6: Trees\nWeek 7-8: Hash Tables\nWeek 8: Midterm\nWeek 9-11: Graphs\nWeek 12-13: Sorting & Heaps',
  { days: ['Mon', 'Wed'], time: '14:00 - 15:30', room: 'CSE-105' },
);
const cse221 = await createCourse(
  'CSE221',
  'Algorithms',
  3,
  smithId,
  session['Fall 2026'],
  'Design and analysis of algorithms: divide and conquer, dynamic programming, greedy methods, graph algorithms and NP-completeness.',
  'Week 1-2: Complexity Analysis\nWeek 3-4: Divide & Conquer\nWeek 5-7: Dynamic Programming\nWeek 8: Midterm\nWeek 9-11: Greedy & Graph Algorithms\nWeek 12-13: NP-Completeness',
  { days: ['Sun', 'Thu'], time: '08:00 - 09:30', room: 'CSE-302' },
);
const cse101 = await createCourse(
  'CSE101',
  'Introduction to Programming',
  3,
  chenId,
  session['Spring 2026'],
  'Structured programming in C: variables, control flow, functions, arrays, pointers and basic file handling.',
  'Basics of C programming through functions and arrays.',
  { days: ['Tue', 'Thu'], time: '09:00 - 10:30', room: 'CSE-101' },
);
const cse112 = await createCourse(
  'CSE112',
  'Discrete Mathematics',
  3,
  smithId,
  session['Spring 2026'],
  'Logic, sets, relations, functions, combinatorics, graph theory and number theory for computer scientists.',
  'Foundations of discrete mathematics.',
  { days: ['Mon', 'Thu'], time: '11:00 - 12:30', room: 'CSE-204' },
);

// ─────────────────────────── Enrollments ───────────────────────────
const currentCourses = [cse313, cse216, cse221];
const pastCourses = [cse101, cse112];
for (const studentId of studentIds) {
  for (const courseId of currentCourses) {
    await db.query('INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2)', [studentId, courseId]);
  }
  for (const courseId of pastCourses) {
    const { rows } = await db.query<{ id: string }>("INSERT INTO enrollments (student_id, course_id, status) VALUES ($1, $2, 'completed') RETURNING id", [
      studentId,
      courseId,
    ]);
    await db.query("UPDATE enrollments SET status = 'completed' WHERE id = $1", [rows[0].id]);
  }
}

// Grades for the completed Spring 2026 courses (realistic distribution).
const springGrades: Record<string, Array<{ courseId: string; letter: string }>> = {
  [alexId]: [
    { courseId: cse101, letter: 'A' },
    { courseId: cse112, letter: 'A-' },
  ],
  [mayaId]: [
    { courseId: cse101, letter: 'B+' },
    { courseId: cse112, letter: 'A' },
  ],
  [omarId]: [
    { courseId: cse101, letter: 'B' },
    { courseId: cse112, letter: 'B-' },
  ],
  [saraId]: [
    { courseId: cse101, letter: 'A-' },
    { courseId: cse112, letter: 'B+' },
  ],
};
for (const [studentId, grades] of Object.entries(springGrades)) {
  for (const g of grades) {
    const enrollment = await db.query<{ id: string }>('SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2', [studentId, g.courseId]);
    const points = gradePointFor(g.letter);
    if (enrollment.rows.length > 0 && points !== null) {
      await db.query('INSERT INTO grades (enrollment_id, letter, grade_point, graded_by) VALUES ($1, $2, $3, $4)', [
        enrollment.rows[0].id,
        g.letter,
        points,
        smithId,
      ]);
    }
  }
}

// ─────────────────────────── Assignments ───────────────────────────
const daysFromNow = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
await db.query(
  `INSERT INTO assignments (course_id, title, description, due_at, total_points, created_by) VALUES
     ($1, 'Lexical Analyzer Implementation', 'Write a lexer for a subset of C using your favorite language. Submit source code and a report covering tokens, patterns and the longest match rule.', $4, 100, $7),
     ($1, 'Parser Design Assignment', 'Given the grammar of expressions, eliminate left recursion, left-factor the grammar, and construct the LL(1) parsing table.', $5, 100, $7),
     ($2, 'AVL Tree Library', 'Implement an AVL tree with insert, delete and search operations. Include unit tests proving balance is maintained.', $6, 100, $8),
     ($3, 'Divide & Conquer Problem Set', 'Solve the 8 problems on recurrences and divide-and-conquer algorithms from the problem set.', $9, 50, $7)`,
  [cse313, cse216, cse221, daysFromNow(3), daysFromNow(10), daysFromNow(7), smithId, chenId, daysFromNow(9)],
);
// One past assignment already due (overdue for those who did not submit).
await db.query(
  `INSERT INTO assignments (course_id, title, description, due_at, total_points, created_by) VALUES
     ($1, 'Regular Expressions Worksheet', 'Convert 10 regular expressions to NFAs using Thompson construction.', $2, 50, $3)`,
  [cse313, daysFromNow(-4), smithId],
);

// Submissions: Alex submitted the regex worksheet; Omar is in progress.
const regexAssignment = await db.query<{ id: string }>("SELECT id FROM assignments WHERE title = 'Regular Expressions Worksheet'");
const lexerAssignment = await db.query<{ id: string; due_at: string }>("SELECT id, due_at FROM assignments WHERE title = 'Lexical Analyzer Implementation'");
await db.query(
  `INSERT INTO submissions (assignment_id, student_id, status, submitted_at, notes) VALUES ($1, $2, 'submitted', $3, 'Completed all 10 conversions, see attached reasoning in notes.')`,
  [regexAssignment.rows[0].id, alexId, daysFromNow(-5)],
);
await db.query(
  `INSERT INTO submissions (assignment_id, student_id, status, submitted_at, notes) VALUES ($1, $2, 'submitted', $3, 'Submitted initial version.')`,
  [regexAssignment.rows[0].id, mayaId, daysFromNow(-5)],
);
await db.query(`INSERT INTO submissions (assignment_id, student_id, status, notes) VALUES ($1, $2, 'in_progress', 'Half done — struggling with token priorities.')`, [
  lexerAssignment.rows[0].id,
  alexId,
]);

// ─────────────────────────── Exams ───────────────────────────
const futureDate = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
await db.query(
  `INSERT INTO exams (course_id, title, exam_type, exam_date, start_time, duration_minutes, room, topics) VALUES
     ($1, 'Compiler Design Midterm', 'midterm', $4, '10:00', 90, 'Exam Hall A', 'Lexical analysis, finite automata, parsing (top-down and bottom-up), context-free grammars.'),
     ($2, 'Data Structures Midterm', 'midterm', $5, '14:00', 90, 'Exam Hall B', 'Linear structures, trees, AVL rotations, hash tables.'),
     ($3, 'Algorithms Quiz 2', 'quiz', $6, '08:00', 30, 'CSE-302', 'Recurrences, merge sort, quicksort analysis.'),
     ($1, 'Compiler Design Final', 'final', $7, '10:00', 180, 'Exam Hall A', 'Full syllabus with emphasis on SDT, intermediate code and optimization.')`,
  [cse313, cse216, cse221, futureDate(10), futureDate(12), futureDate(5), futureDate(40)],
);

// ─────────────────────────── Attendance (last 6 weeks) ───────────────────────────
const rng = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const rand = rng(42);
for (const courseId of currentCourses) {
  for (let week = 6; week >= 0; week--) {
    for (const dayOffset of [0, 2]) {
      const date = new Date(Date.now() - week * 7 * 86400000 - dayOffset * 86400000);
      if (date < new Date(Date.now() - 42 * 86400000)) continue;
      const sessionDate = date.toISOString().slice(0, 10);
      for (const studentId of studentIds) {
        const roll = rand();
        const status = roll > 0.9 ? 'absent' : roll > 0.86 ? 'late' : 'present';
        await db.query(
          `INSERT INTO attendance (course_id, student_id, session_date, status, recorded_by) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (course_id, student_id, session_date) DO NOTHING`,
          [courseId, studentId, sessionDate, status, courseId === cse216 ? chenId : smithId],
        );
      }
    }
  }
}

// ─────────────────────────── Announcements ───────────────────────────
await db.query(
  `INSERT INTO announcements (course_id, author_id, title, body) VALUES
     (NULL, $1, 'Welcome to Fall 2026', 'The academic session has started. Please check your course pages for schedules and materials. Add-drop ends this Friday.'),
     ($2, $3, 'Midterm syllabus posted', 'The midterm covers lectures 1 through 5: lexical analysis, finite automata and parsing. Practice problems are on the course page.'),
     ($4, $5, 'Lab session moved', 'This week''s lab session moves to Thursday 16:00 in Lab 3 due to a room conflict.')`,
  [adminId, cse313, smithId, cse216, chenId],
);

// ─────────────────────────── Documents through the REAL pipeline ───────────────────────────
ensureDirectories();
const materialFiles = [
  { file: 'cse313-lexical-analysis.txt', course: cse313, title: 'CSE313 Lecture 3 — Lexical Analysis' },
  { file: 'cse313-parsing.txt', course: cse313, title: 'CSE313 Lecture 5 — Parsing' },
  { file: 'cse216-trees-hashes-graphs.txt', course: cse216, title: 'CSE216 Unit 2 — Trees, Hash Tables and Graphs' },
];

for (const m of materialFiles) {
  const sourcePath = path.join(seedDir, m.file);
  const content = fs.readFileSync(sourcePath, 'utf8');
  const storedName = newStoredFilename(m.file);
  fs.writeFileSync(path.join(config.uploadDir, storedName), content);
  const stat = fs.statSync(sourcePath);
  const doc = await db.query<{ id: string }>(
    `INSERT INTO documents (course_id, uploader_id, title, original_filename, stored_filename, mime_type, size_bytes, doc_type, status)
     VALUES ($1, $2, $3, $4, $5, 'text/plain', $6, 'txt', 'processing') RETURNING id`,
    [m.course, m.course === cse216 ? chenId : smithId, m.title, m.file, storedName, stat.size],
  );
  await processDocument(db, doc.rows[0].id);
  const check = await db.query<{ status: string; chunk_count: number }>('SELECT status, chunk_count FROM documents WHERE id = $1', [doc.rows[0].id]);
  logger.info(`Seeded document "${m.title}" → ${check.rows[0].status} (${check.rows[0].chunk_count} chunks)`);
}

// Scope everything the seed created to the demo university. IUB students pick
// their own university during onboarding and are never touched by this.
await db.query("UPDATE departments SET university_id = (SELECT id FROM universities WHERE name = 'Demo University') WHERE university_id IS NULL");
await db.query("UPDATE academic_sessions SET university_id = (SELECT id FROM universities WHERE name = 'Demo University') WHERE university_id IS NULL");
await db.query("UPDATE courses SET university_id = (SELECT id FROM universities WHERE name = 'Demo University') WHERE university_id IS NULL");
await db.query("UPDATE users SET university_id = (SELECT id FROM universities WHERE name = 'Demo University') WHERE university_id IS NULL");

const finalCounts = await db.query<{ users: number; courses: number; documents: number; chunks: number }>(
  `SELECT (SELECT count(*)::int FROM users) AS users,
          (SELECT count(*)::int FROM courses) AS courses,
          (SELECT count(*)::int FROM documents) AS documents,
          (SELECT count(*)::int FROM document_chunks) AS chunks`,
);
logger.info(`Seed complete: ${JSON.stringify(finalCounts.rows[0])}`);
logger.info('');
logger.info('─── Demo credentials ───');
logger.info('Admin:      admin@university.edu / Admin@123');
logger.info('Instructor: j.smith@university.edu / Instructor@123');
logger.info('Instructor: m.chen@university.edu / Instructor@123');
logger.info('Student:    alex@university.edu / Student@123');
logger.info('Student:    maya@university.edu / Student@123');

await db.close();
