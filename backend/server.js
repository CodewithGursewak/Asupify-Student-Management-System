require('dotenv').config();
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { connectDb, hashPassword, verifyPassword } = require('./db');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function getAuthUser(req, repo) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  return repo.findSessionUser(token);
}

async function createServer(dbOptions = {}) {
  const repo = await connectDb(dbOptions);
  const frontendDir = path.resolve(__dirname, '..', 'frontend');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    try {
      if (pathname.startsWith('/api/')) {
        if (pathname === '/api/health' && method === 'GET') {
          return sendJson(res, 200, { status: 'ok', database: repo.mode, timestamp: new Date().toISOString() });
        }

        if (pathname === '/api/auth/register' && method === 'POST') {
          const { name, email, password, role = 'admin', department = 'Administration' } = await readBody(req);
          if (!name || !email || !password) {
            return sendJson(res, 400, { error: 'Name, email, and password are required.' });
          }
          if (password.length < 6) {
            return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
          }
          const cleanEmail = email.trim().toLowerCase();
          const existing = await repo.findUserByEmail(cleanEmail);
          if (existing) {
            return sendJson(res, 409, { error: 'An account with this email already exists.' });
          }
          const user = await repo.createUser({
            name: name.trim(),
            email: cleanEmail,
            passwordHash: hashPassword(password),
            role,
            department
          });
          const token = crypto.randomBytes(32).toString('hex');
          await repo.createSession(token, user.id);
          return sendJson(res, 201, { token, user });
        }

        if (pathname === '/api/auth/login' && method === 'POST') {
          const { email, password } = await readBody(req);
          if (!email || !password) {
            return sendJson(res, 400, { error: 'Email and password are required.' });
          }
          const userRow = await repo.findUserByEmail(email.trim().toLowerCase());
          if (!userRow || !verifyPassword(password, userRow.password_hash)) {
            return sendJson(res, 401, { error: 'Invalid email or password.' });
          }
          const token = crypto.randomBytes(32).toString('hex');
          await repo.createSession(token, userRow.id);
          const { password_hash, ...user } = userRow;
          return sendJson(res, 200, { token, user });
        }

        if (pathname === '/api/auth/logout' && method === 'POST') {
          const header = req.headers.authorization || '';
          const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
          if (token) await repo.deleteSession(token);
          return sendJson(res, 200, { message: 'Logged out successfully.' });
        }

        const user = await getAuthUser(req, repo);
        if (!user) {
          return sendJson(res, 401, { error: 'Unauthorized. Please log in.' });
        }

        if (pathname === '/api/auth/me' && method === 'GET') {
          return sendJson(res, 200, { user });
        }

        if (pathname === '/api/auth/me' && method === 'PUT') {
          const { name, phone, department, bio } = await readBody(req);
          if (!name || !name.trim()) {
            return sendJson(res, 400, { error: 'Name is required.' });
          }
          const updated = await repo.updateUser(user.id, {
            name: name.trim(),
            phone: phone || '',
            department: department || '',
            bio: bio || ''
          });
          return sendJson(res, 200, { user: updated });
        }

        if (pathname === '/api/auth/password' && method === 'PUT') {
          const { currentPassword, newPassword } = await readBody(req);
          if (!currentPassword || !newPassword || newPassword.length < 6) {
            return sendJson(res, 400, { error: 'Current password and new password (min 6 chars) are required.' });
          }
          const row = await repo.findUserByEmail(user.email);
          if (!verifyPassword(currentPassword, row.password_hash)) {
            return sendJson(res, 400, { error: 'Current password is incorrect.' });
          }
          await repo.updateUserPassword(user.id, hashPassword(newPassword));
          return sendJson(res, 200, { message: 'Password updated successfully.' });
        }

        if (pathname === '/api/dashboard' && method === 'GET') {
          const data = await repo.getDashboardStats();
          return sendJson(res, 200, data);
        }

        if (pathname === '/api/students' && method === 'GET') {
          const search = (url.searchParams.get('search') || '').trim();
          const courseId = url.searchParams.get('courseId') || '';
          const status = url.searchParams.get('status') || '';
          const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
          const limit = Math.max(1, Math.min(100, parseInt(url.searchParams.get('limit') || '20', 10)));
          const data = await repo.listStudents({ search, courseId, status, page, limit });
          return sendJson(res, 200, data);
        }

        if (pathname === '/api/students' && method === 'POST') {
          const body = await readBody(req);
          const {
            student_code,
            first_name,
            last_name,
            email,
            phone = '',
            date_of_birth = '',
            gender = 'Prefer not to say',
            address = '',
            course_id = null,
            enrollment_date = new Date().toISOString().slice(0, 10),
            semester = 'Semester 1',
            gpa = 3.5,
            status = 'Active',
            guardian_name = '',
            guardian_phone = '',
            notes = ''
          } = body;

          if (!first_name || !last_name || !email) {
            return sendJson(res, 400, { error: 'First name, last name, and email are required.' });
          }
          const cleanEmail = email.trim().toLowerCase();
          const code = (student_code && student_code.trim()) ||
            `STU-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`;

          if (await repo.findStudentByEmail(cleanEmail)) {
            return sendJson(res, 409, { error: 'A student with this email already exists.' });
          }
          if (await repo.findStudentByCode(code)) {
            return sendJson(res, 409, { error: 'Student ID code already exists.' });
          }

          const student = await repo.createStudent({
            student_code: code,
            first_name: first_name.trim(),
            last_name: last_name.trim(),
            email: cleanEmail,
            phone,
            date_of_birth,
            gender,
            address,
            course_id: course_id ? Number(course_id) : null,
            enrollment_date,
            semester,
            gpa: Number(gpa) || 0,
            status,
            guardian_name,
            guardian_phone,
            notes
          });
          return sendJson(res, 201, { student });
        }

        const studentMatch = pathname.match(/^\/api\/students\/(\d+)$/);
        if (studentMatch) {
          const id = Number(studentMatch[1]);
          const found = await repo.getStudentById(id);
          if (!found) {
            return sendJson(res, 404, { error: 'Student not found.' });
          }
          const existing = found.student;

          if (method === 'GET') {
            return sendJson(res, 200, found);
          }

          if (method === 'PUT') {
            const body = await readBody(req);
            const first_name = (body.first_name ?? existing.first_name).trim();
            const last_name = (body.last_name ?? existing.last_name).trim();
            const email = (body.email ?? existing.email).trim().toLowerCase();
            if (!first_name || !last_name || !email) {
              return sendJson(res, 400, { error: 'First name, last name, and email are required.' });
            }
            if (await repo.findStudentByEmail(email, id)) {
              return sendJson(res, 409, { error: 'Another student already uses this email.' });
            }
            const updated = await repo.updateStudent(id, {
              student_code: body.student_code ?? existing.student_code,
              first_name,
              last_name,
              email,
              phone: body.phone ?? existing.phone,
              date_of_birth: body.date_of_birth ?? existing.date_of_birth,
              gender: body.gender ?? existing.gender,
              address: body.address ?? existing.address,
              course_id: body.course_id !== undefined ? (body.course_id ? Number(body.course_id) : null) : existing.course_id,
              enrollment_date: body.enrollment_date ?? existing.enrollment_date,
              semester: body.semester ?? existing.semester,
              gpa: body.gpa !== undefined ? Number(body.gpa) : existing.gpa,
              status: body.status ?? existing.status,
              guardian_name: body.guardian_name ?? existing.guardian_name,
              guardian_phone: body.guardian_phone ?? existing.guardian_phone,
              notes: body.notes ?? existing.notes
            });
            return sendJson(res, 200, { student: updated });
          }

          if (method === 'DELETE') {
            await repo.deleteStudent(id);
            return sendJson(res, 200, { message: 'Student deleted successfully.' });
          }
        }

        if (pathname === '/api/courses' && method === 'GET') {
          const courses = await repo.listCourses();
          return sendJson(res, 200, { courses });
        }

        if (pathname === '/api/courses' && method === 'POST') {
          const { code, name, department, instructor, credits = 3, schedule = '', description = '' } = await readBody(req);
          if (!code || !name || !department || !instructor) {
            return sendJson(res, 400, { error: 'Code, name, department, and instructor are required.' });
          }
          const cleanCode = code.trim().toUpperCase();
          if (await repo.findCourseByCode(cleanCode)) {
            return sendJson(res, 409, { error: 'Course code already exists.' });
          }
          const course = await repo.createCourse({
            code: cleanCode,
            name: name.trim(),
            department: department.trim(),
            instructor: instructor.trim(),
            credits: Number(credits) || 3,
            schedule,
            description
          });
          return sendJson(res, 201, { course });
        }

        const courseMatch = pathname.match(/^\/api\/courses\/(\d+)$/);
        if (courseMatch) {
          const id = Number(courseMatch[1]);
          const existing = await repo.getCourseById(id);
          if (!existing) return sendJson(res, 404, { error: 'Course not found.' });

          if (method === 'PUT') {
            const body = await readBody(req);
            const course = await repo.updateCourse(id, {
              code: (body.code ?? existing.code).trim().toUpperCase(),
              name: (body.name ?? existing.name).trim(),
              department: (body.department ?? existing.department).trim(),
              instructor: (body.instructor ?? existing.instructor).trim(),
              credits: body.credits !== undefined ? Number(body.credits) : existing.credits,
              schedule: body.schedule ?? existing.schedule,
              description: body.description ?? existing.description
            });
            return sendJson(res, 200, { course });
          }

          if (method === 'DELETE') {
            await repo.deleteCourse(id);
            return sendJson(res, 200, { message: 'Course deleted successfully.' });
          }
        }

        if (pathname === '/api/attendance' && method === 'GET') {
          const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
          const courseId = url.searchParams.get('courseId');
          const records = await repo.getAttendance({ date, courseId });
          return sendJson(res, 200, { date, records });
        }

        if (pathname === '/api/attendance' && method === 'POST') {
          const { date, entries } = await readBody(req);
          if (!date || !Array.isArray(entries)) {
            return sendJson(res, 400, { error: 'Date and entries array are required.' });
          }
          await repo.saveAttendanceBatch(date, entries);
          return sendJson(res, 200, { message: 'Attendance saved successfully.', count: entries.length });
        }

        if (pathname === '/api/settings' && method === 'GET') {
          const settings = await repo.getSettings();
          return sendJson(res, 200, { settings });
        }

        if (pathname === '/api/settings' && method === 'PUT') {
          const body = await readBody(req);
          const settings = await repo.updateSettings(body);
          return sendJson(res, 200, { settings });
        }

        return sendJson(res, 404, { error: 'API endpoint not found.' });
      }

      // Static frontend files
      let reqPath = pathname === '/' ? '/index.html' : pathname;
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(frontendDir, safePath);

      if (!filePath.startsWith(frontendDir)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('404 Not Found');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return res.end(fs.readFileSync(filePath));
    } catch (err) {
      console.error('Server error:', err);
      return sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });

  server.repo = repo;
  return server;
}

if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  createServer()
    .then(server => {
      server.listen(PORT, () => {
        console.log(`Student Management System running at http://localhost:${PORT} [db: ${server.repo.mode}]`);
      });
    })
    .catch(err => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

module.exports = { createServer };
