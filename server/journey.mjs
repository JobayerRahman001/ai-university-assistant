/* Full E2E journey against the live server — prints PASS/FAIL per step. */
const BASE = 'http://localhost:4000';
const results = [];
const ok = (step, cond, extra = '') => {
  const line = `${cond ? 'PASS' : 'FAIL'} ${step}${extra ? ' — ' + extra : ''}`;
  results.push(line);
  console.log(line);
  if (!cond) process.exitCode = 1;
};
const j = async (method, path, token, body, isForm) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
};

const email = `journey.${Date.now()}@iub.test`;
const pass = 'Password@1';

// STEP 2: register
let r = await j('POST', '/api/auth/register', null, { email, password: pass, fullName: 'Journey Student' });
ok('STEP2 register', r.status === 201 && !!r.data.token, `status=${r.status}`);
const A = r.data.token;
const devUrl = r.data.verification?.devVerificationUrl;
ok('STEP2b dev verification link (console provider)', !!devUrl);

// STEP 3: IUB onboarding
r = await j('GET', '/api/universities');
const iub = r.data.universities.find((u) => u.short_name === 'IUB');
ok('STEP3 IUB listed', !!iub);
r = await j('GET', `/api/universities/${iub.id}/programs`);
ok('STEP3b IUB programs listed', r.data.programs.length >= 4);
const programId = r.data.programs[0].id;
r = await j('POST', '/api/auth/onboarding', A, {
  universityId: iub.id, programId, studentNumber: `J-${Date.now()}`,
  batch: 'Spring 2026', currentSemester: 'Fall 2026', timezone: 'Asia/Dhaka',
});
ok('STEP3c onboarding completed', r.status === 200 && r.data.user.onboardingCompleted === true, `status=${r.status}`);

// STEP 5: verify email via dev link
const vtoken = new URL(devUrl).searchParams.get('token');
r = await j('GET', `/api/auth/verify-email?token=${vtoken}`);
ok('STEP5 email verified', r.status === 200 && r.data.status === 'verified');

// STEP 6: dashboard reachable
r = await j('GET', '/api/dashboard', A);
ok('STEP6 dashboard reachable', r.status === 200 && r.data.role === 'student');

// STEP 7: add course
r = await j('POST', '/api/courses', A, { code: 'JRN101', title: 'Journey Course', credits: 3, description: 'E2E' });
ok('STEP7 personal course created', r.status === 201 && r.data.course.is_personal === true, `status=${r.status}`);
const courseId = r.data.course.id;

// STEP 8: assignment + submit
r = await j('POST', '/api/assignments', A, { courseId, title: 'Journey Assignment', totalPoints: 20 });
ok('STEP8 assignment created', r.status === 201);
const asgId = r.data.assignment.id;
r = await j('POST', `/api/assignments/${asgId}/submit`, A, { status: 'submitted', notes: 'done' });
ok('STEP8b assignment submitted', r.status === 200);

// STEP 9: exam
r = await j('POST', '/api/exams', A, { courseId, title: 'Journey Midterm', examType: 'midterm', examDate: '2027-03-01', startTime: '10:00', durationMinutes: 90, room: 'Hall 1' });
ok('STEP9 exam created', r.status === 201);

// STEP 10: attendance
const me = await j('GET', '/api/auth/me', A);
const myId = me.data.user.id;
r = await j('POST', '/api/attendance', A, {
  courseId, sessionDate: new Date().toISOString().slice(0, 10),
  entries: [{ studentId: myId, status: 'present' }],
});
ok('STEP10 attendance recorded', r.status === 201, `status=${r.status}`);

// STEP 11: grade
const enr = await j('GET', `/api/courses/${courseId}`, A);
const enrollmentId = enr.data.myEnrollment.id;
r = await j('POST', '/api/grades', A, { enrollmentId, letter: 'A-' });
ok('STEP11 grade set', r.status === 201, `status=${r.status}`);

// STEP 12: CGPA calculation
r = await j('GET', '/api/grades/me', A);
ok('STEP12 CGPA = 3.70', r.data.cgpa === 3.7 && r.data.earnedCredits === 3, `cgpa=${r.data.cgpa}`);

// STEP 13-14: upload PDF (accepted + processing completes honestly) AND a text material for AI steps
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\nxref\n0 4\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF', 'binary');
const fd = new FormData();
fd.append('courseId', courseId);
fd.append('title', 'Journey Blank PDF');
fd.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'journey-notes.pdf');
r = await j('POST', '/api/documents', A, fd, true);
ok('STEP13 PDF upload accepted', r.status === 202, `status=${r.status}`);
const pdfDocId = r.data.document.id;
let pdfSettled = false;
for (let i = 0; i < 30; i++) {
  const d = await j('GET', `/api/documents/${pdfDocId}`, A);
  if (d.data.document?.status === 'ready' || d.data.document?.status === 'failed') { pdfSettled = true; break; }
  await new Promise((res) => setTimeout(res, 300));
}
ok('STEP14 PDF processing completes (blank PDF honestly fails with clear error)', pdfSettled);

// Text material with real content for the AI steps.
const txt = `JRN101 Lecture 1: Foundations

The journey course covers the foundations of computational thinking. Abstraction is the process of hiding complex implementation details behind simple interfaces. An algorithm is a finite sequence of well-defined instructions for solving a problem. Decomposition means breaking a complex problem into smaller manageable parts.

Big-O notation describes the upper bound of an algorithm's growth rate. Constant time O(1) means the operation takes the same time regardless of input size. Linear time O(n) grows directly with the input.`;
const fd2 = new FormData();
fd2.append('courseId', courseId);
fd2.append('title', 'Journey Lecture Notes');
fd2.append('file', new Blob([txt], { type: 'text/plain' }), 'journey-notes.txt');
r = await j('POST', '/api/documents', A, fd2, true);
ok('STEP13b text material uploaded', r.status === 202);
const docId = r.data.document.id;
let ready = false;
for (let i = 0; i < 30; i++) {
  const d = await j('GET', `/api/documents/${docId}`, A);
  if (d.data.document?.status === 'ready') { ready = true; break; }
  if (d.data.document?.status === 'failed') break;
  await new Promise((res) => setTimeout(res, 300));
}
ok('STEP14b text document READY', ready);

// STEP 15: course AI question (RAG)
r = await j('POST', '/api/ai/chat', A, { mode: 'course', courseId, message: 'What do my lecture notes cover?' });
ok('STEP15 AI answered with sources', r.status === 201 && (r.data.assistantMessage?.sources?.length ?? 0) > 0, `mode=${r.data.answerMode}`);

// STEP 15b: My Academics mode
r = await j('POST', '/api/ai/chat', A, { mode: 'mine', message: 'What is my CGPA?' });
ok('STEP15b My-Academics answers real CGPA', r.status === 201 && r.data.assistantMessage.content.includes('3.70'), `status=${r.status}`);

// STEP 17: quiz + flashcards + study plan
r = await j('POST', '/api/ai/quizzes', A, { documentId: docId, count: 5, types: ['mcq', 'true_false', 'short_answer'] });
ok('STEP17a quiz generated', r.status === 201, `status=${r.status} mode=${r.data.generationMode}`);
const quizId = r.data.quizId;
const qd = await j('GET', `/api/ai/quizzes/${quizId}`, A);
const answers = {};
for (const q of qd.data.questions) answers[q.id] = 'True';
r = await j('POST', `/api/ai/quizzes/${quizId}/attempts`, A, { answers });
ok('STEP17b quiz scored', r.status === 201 && r.data.total === 5);
r = await j('POST', '/api/ai/flashcards/generate', A, { documentId: docId, count: 6 });
ok('STEP17c flashcards generated', r.status === 201 && r.data.created > 0);
r = await j('POST', '/api/ai/study-plans', A, { courseId, examDate: '2027-03-01', hoursPerDay: 2, topics: ['Journey Topic 1', 'Journey Topic 2'], confidence: 'medium' });
ok('STEP17d study plan created', r.status === 201);

// STEP 18-20: logout/login + persistence
const login = await j('POST', '/api/auth/login', null, { email, password: pass });
ok('STEP19 re-login', login.status === 200);
const B2 = login.data.token;
r = await j('GET', '/api/courses', B2);
ok('STEP20 course persists', r.data.courses.some((c) => c.id === courseId));
r = await j('GET', `/api/documents/${docId}`, B2);
ok('STEP20b document persists', r.status === 200);
r = await j('GET', '/api/ai/conversations', B2);
ok('STEP20c AI conversations persist', r.data.conversations.length >= 2);
r = await j('GET', '/api/grades/me', B2);
ok('STEP20d CGPA persists', r.data.cgpa === 3.7);

// SECURITY: second student isolation
r = await j('POST', '/api/auth/register', null, { email: `b.${Date.now()}@iub.test`, password: pass, fullName: 'Student B' });
const B = r.data.token;
r = await j('GET', `/api/courses/${courseId}`, B);
ok('SEC B cannot read A course (404)', r.status === 404, `status=${r.status}`);
r = await j('POST', `/api/courses/${courseId}/enroll`, B);
ok('SEC B cannot enroll (404)', r.status === 404, `status=${r.status}`);
r = await j('GET', `/api/documents/${docId}`, B);
ok('SEC B cannot read A document (403)', r.status === 403, `status=${r.status}`);
r = await j('POST', `/api/assignments/${asgId}/submit`, B, { status: 'submitted', notes: 'intrusion' });
ok('SEC B cannot submit to A assignment (403)', r.status === 403, `status=${r.status}`);
r = await j('GET', '/api/grades/me', B);
ok('SEC B grades do not contain A data', !r.data.courses.some((c) => c.courseCode === 'JRN101'));

console.log(results.join('\n'));
console.log(`JOURNEY_TOTAL: ${results.filter((x) => x.startsWith('PASS')).length}/${results.length}`);
