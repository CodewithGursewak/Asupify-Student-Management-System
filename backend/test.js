const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('./server');
const { isConfiguredAtlasUri } = require('./db');

let server;
let baseUrl;
let authToken;
let createdCourseId;
let createdStudentId;

test.before(async () => {
  server = await createServer({ sqlitePath: ':memory:' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await server.repo.close();
    await new Promise(resolve => server.close(resolve));
  }
});

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const data = await res.json();
  return { status: res.status, data };
}

test('Atlas URI validator detects placeholders vs real URIs', () => {
  assert.equal(isConfiguredAtlasUri('mongodb+srv://<username>:<password>@<cluster>.mongodb.net/student_ms'), false);
  assert.equal(isConfiguredAtlasUri('mongodb+srv://user:pass@cluster0.abcde.mongodb.net/student_ms'), true);
});

test('GET /api/health returns ok', async () => {
  const { status, data } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(data.status, 'ok');
});

test('Protected route rejects unauthenticated request', async () => {
  const { status } = await api('/api/students');
  assert.equal(status, 401);
});

test('User registration and login work on clean database', async () => {
  const regRes = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Admin User',
      email: 'admin@university.edu',
      password: 'password123',
      department: 'Administration'
    })
  });
  assert.equal(regRes.status, 201);
  assert.ok(regRes.data.token);

  const loginRes = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@university.edu', password: 'password123' })
  });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.data.token);
  authToken = loginRes.data.token;
});

test('Dashboard starts empty with zero counts before data is added', async () => {
  const { status, data } = await api('/api/dashboard');
  assert.equal(status, 200);
  assert.equal(data.stats.totalStudents, 0);
  assert.equal(data.stats.totalCourses, 0);
  assert.deepEqual(data.recentStudents, []);
});

test('Courses CRUD works', async () => {
  const createRes = await api('/api/courses', {
    method: 'POST',
    body: JSON.stringify({
      code: 'CS101',
      name: 'Computer Science',
      department: 'Computing',
      instructor: 'Dr. Smith',
      credits: 4
    })
  });
  assert.equal(createRes.status, 201);
  createdCourseId = createRes.data.course.id;

  const listRes = await api('/api/courses');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.courses.length, 1);
});

test('Students full CRUD lifecycle works', async () => {
  const createRes = await api('/api/students', {
    method: 'POST',
    body: JSON.stringify({
      first_name: 'Riya',
      last_name: 'Verma',
      email: 'riya.verma@university.edu',
      phone: '+91 9876543210',
      course_id: createdCourseId,
      gpa: 3.9,
      status: 'Active'
    })
  });
  assert.equal(createRes.status, 201);
  createdStudentId = createRes.data.student.id;
  assert.ok(createdStudentId);

  const getRes = await api(`/api/students/${createdStudentId}`);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.student.first_name, 'Riya');

  const listRes = await api('/api/students?search=riya');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.students.length, 1);

  const updateRes = await api(`/api/students/${createdStudentId}`, {
    method: 'PUT',
    body: JSON.stringify({ first_name: 'Riya', gpa: 4.0, status: 'Graduated' })
  });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.data.student.status, 'Graduated');
});

test('Attendance batch save and fetch works', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const saveRes = await api('/api/attendance', {
    method: 'POST',
    body: JSON.stringify({
      date: today,
      entries: [{ student_id: createdStudentId, course_id: createdCourseId, status: 'Late', remarks: 'Traffic' }]
    })
  });
  assert.equal(saveRes.status, 200);

  const getRes = await api(`/api/attendance?date=${today}&courseId=${createdCourseId}`);
  assert.equal(getRes.status, 200);
  const rec = getRes.data.records.find(r => r.student_id === createdStudentId);
  assert.equal(rec.status, 'Late');
  assert.equal(rec.remarks, 'Traffic');
});

test('Student and Course deletion works', async () => {
  const delStudent = await api(`/api/students/${createdStudentId}`, { method: 'DELETE' });
  assert.equal(delStudent.status, 200);

  const afterDel = await api(`/api/students/${createdStudentId}`);
  assert.equal(afterDel.status, 404);

  const delCourse = await api(`/api/courses/${createdCourseId}`, { method: 'DELETE' });
  assert.equal(delCourse.status, 200);
});
