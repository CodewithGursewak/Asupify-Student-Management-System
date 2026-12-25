const { MongoClient } = require('mongodb');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function isConfiguredAtlasUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  if (uri.includes('<username>') || uri.includes('<password>') || uri.includes('<cluster>')) {
    return false;
  }
  return uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
}

const DEFAULT_SETTINGS = {
  institutionName: 'My Institution',
  academicYear: '2026-2027',
  currentSemester: 'Semester 1',
  theme: 'light',
  emailNotifications: 'true',
  attendanceThreshold: '75'
};

// ---------------- MONGODB ATLAS ADAPTER ----------------
async function createMongoRepo(uri, dbName) {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  const users = db.collection('users');
  const sessions = db.collection('sessions');
  const courses = db.collection('courses');
  const students = db.collection('students');
  const attendance = db.collection('attendance');
  const settings = db.collection('settings');
  const counters = db.collection('counters');

  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ id: 1 }, { unique: true }),
    sessions.createIndex({ token: 1 }, { unique: true }),
    courses.createIndex({ code: 1 }, { unique: true }),
    courses.createIndex({ id: 1 }, { unique: true }),
    students.createIndex({ student_code: 1 }, { unique: true }),
    students.createIndex({ email: 1 }, { unique: true }),
    students.createIndex({ id: 1 }, { unique: true }),
    attendance.createIndex({ student_id: 1, course_id: 1, date: 1 }, { unique: true }),
    settings.createIndex({ key: 1 }, { unique: true })
  ]);

  async function nextId(name) {
    const res = await counters.findOneAndUpdate(
      { _id: name },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return res.seq;
  }

  if ((await settings.countDocuments()) === 0) {
    const docs = Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value }));
    await settings.insertMany(docs);
  }

  const sanitize = (doc) => {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return rest;
  };

  async function enrichStudents(list) {
    const courseDocs = await courses.find({}).toArray();
    const cMap = Object.fromEntries(courseDocs.map(c => [c.id, c]));
    return list.map(s => {
      const clean = sanitize(s);
      const c = clean.course_id ? cMap[clean.course_id] : null;
      return {
        ...clean,
        course_name: c ? c.name : null,
        course_code: c ? c.code : null
      };
    });
  }

  console.log(`Connected to MongoDB Atlas (db: ${dbName})`);

  return {
    mode: 'mongodb',
    async close() {
      await client.close();
    },
    async findUserByEmail(email) {
      return sanitize(await users.findOne({ email }));
    },
    async findUserById(id) {
      const u = sanitize(await users.findOne({ id: Number(id) }));
      if (!u) return null;
      const { password_hash, ...safe } = u;
      return safe;
    },
    async createUser({ name, email, passwordHash, role, department }) {
      const id = await nextId('users');
      const doc = {
        id,
        name,
        email,
        password_hash: passwordHash,
        role: role || 'admin',
        phone: '',
        department: department || 'Administration',
        bio: '',
        avatar: 'assets/images/admin-avatar.png',
        created_at: new Date().toISOString()
      };
      await users.insertOne(doc);
      const { password_hash, ...safe } = doc;
      return safe;
    },
    async updateUser(id, { name, phone, department, bio }) {
      await users.updateOne({ id: Number(id) }, { $set: { name, phone, department, bio } });
      return this.findUserById(id);
    },
    async updateUserPassword(id, passwordHash) {
      await users.updateOne({ id: Number(id) }, { $set: { password_hash: passwordHash } });
    },
    async createSession(token, userId) {
      await sessions.insertOne({ token, user_id: Number(userId), created_at: new Date().toISOString() });
    },
    async findSessionUser(token) {
      const sess = await sessions.findOne({ token });
      if (!sess) return null;
      return this.findUserById(sess.user_id);
    },
    async deleteSession(token) {
      await sessions.deleteOne({ token });
    },
    async getDashboardStats() {
      const [totalStudents, activeStudents, totalCourses, allStudents, attDocs, courseDocs] = await Promise.all([
        students.countDocuments(),
        students.countDocuments({ status: 'Active' }),
        courses.countDocuments(),
        students.find({}).toArray(),
        attendance.find({}).toArray(),
        courses.find({}).toArray()
      ]);

      const avgGpa = allStudents.length
        ? Number((allStudents.reduce((acc, s) => acc + (Number(s.gpa) || 0), 0) / allStudents.length).toFixed(2))
        : 0;
      const attended = attDocs.filter(a => a.status === 'Present' || a.status === 'Late').length;
      const attendanceRate = attDocs.length ? Math.round((attended / attDocs.length) * 100) : 0;

      const recentRaw = await students.find({}).sort({ id: -1 }).limit(5).toArray();
      const recentStudents = await enrichStudents(recentRaw);

      const courseDistribution = courseDocs.map(c => ({
        id: c.id,
        code: c.code,
        name: c.name,
        student_count: allStudents.filter(s => s.course_id === c.id).length
      })).sort((a, b) => b.student_count - a.student_count || a.name.localeCompare(b.name));

      const statusCounts = {};
      for (const s of allStudents) {
        statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
      }
      const statusBreakdown = Object.entries(statusCounts).map(([status, count]) => ({ status, count }));

      return {
        stats: { totalStudents, activeStudents, totalCourses, avgGpa, attendanceRate },
        recentStudents,
        courseDistribution,
        statusBreakdown
      };
    },
    async listStudents({ search, courseId, status, page, limit }) {
      const filter = {};
      if (search) {
        const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter.$or = [{ first_name: rx }, { last_name: rx }, { email: rx }, { student_code: rx }];
      }
      if (courseId) filter.course_id = Number(courseId);
      if (status) filter.status = status;

      const total = await students.countDocuments(filter);
      const docs = await students.find(filter).sort({ id: -1 }).skip((page - 1) * limit).limit(limit).toArray();
      return {
        students: await enrichStudents(docs),
        pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    },
    async getStudentById(id) {
      const doc = await students.findOne({ id: Number(id) });
      if (!doc) return null;
      const [student] = await enrichStudents([doc]);
      const attDocs = await attendance.find({ student_id: Number(id) }).sort({ date: -1 }).limit(20).toArray();
      const courseDocs = await courses.find({}).toArray();
      const cMap = Object.fromEntries(courseDocs.map(c => [c.id, c]));
      const att = attDocs.map(a => ({
        ...sanitize(a),
        course_name: cMap[a.course_id]?.name || null,
        course_code: cMap[a.course_id]?.code || null
      }));
      return { student, attendance: att };
    },
    async findStudentByEmail(email, excludeId = null) {
      const query = { email };
      if (excludeId !== null) query.id = { $ne: Number(excludeId) };
      return sanitize(await students.findOne(query));
    },
    async findStudentByCode(code) {
      return sanitize(await students.findOne({ student_code: code }));
    },
    async createStudent(data) {
      const id = await nextId('students');
      const doc = {
        id,
        ...data,
        avatar: 'assets/images/default-avatar.png',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      await students.insertOne(doc);
      const [enriched] = await enrichStudents([doc]);
      return enriched;
    },
    async updateStudent(id, data) {
      await students.updateOne(
        { id: Number(id) },
        { $set: { ...data, updated_at: new Date().toISOString() } }
      );
      const doc = await students.findOne({ id: Number(id) });
      const [enriched] = await enrichStudents([doc]);
      return enriched;
    },
    async deleteStudent(id) {
      await students.deleteOne({ id: Number(id) });
      await attendance.deleteMany({ student_id: Number(id) });
    },
    async listCourses() {
      const [courseDocs, studentDocs] = await Promise.all([
        courses.find({}).sort({ code: 1 }).toArray(),
        students.find({}, { projection: { course_id: 1 } }).toArray()
      ]);
      return courseDocs.map(c => ({
        ...sanitize(c),
        student_count: studentDocs.filter(s => s.course_id === c.id).length
      }));
    },
    async getCourseById(id) {
      return sanitize(await courses.findOne({ id: Number(id) }));
    },
    async findCourseByCode(code) {
      return sanitize(await courses.findOne({ code }));
    },
    async createCourse(data) {
      const id = await nextId('courses');
      const doc = { id, ...data, created_at: new Date().toISOString() };
      await courses.insertOne(doc);
      return sanitize(doc);
    },
    async updateCourse(id, data) {
      await courses.updateOne({ id: Number(id) }, { $set: data });
      return sanitize(await courses.findOne({ id: Number(id) }));
    },
    async deleteCourse(id) {
      await courses.deleteOne({ id: Number(id) });
      await students.updateMany({ course_id: Number(id) }, { $set: { course_id: null } });
      await attendance.deleteMany({ course_id: Number(id) });
    },
    async getAttendance({ date, courseId }) {
      const filter = {};
      if (courseId) filter.course_id = Number(courseId);
      const [studentDocs, attDocs, courseDocs] = await Promise.all([
        students.find(filter).sort({ first_name: 1 }).toArray(),
        attendance.find({ date }).toArray(),
        courses.find({}).toArray()
      ]);
      const cMap = Object.fromEntries(courseDocs.map(c => [c.id, c]));
      const aMap = Object.fromEntries(attDocs.map(a => [a.student_id, a]));
      return studentDocs.map(s => {
        const rec = aMap[s.id];
        return {
          student_id: s.id,
          student_code: s.student_code,
          first_name: s.first_name,
          last_name: s.last_name,
          course_id: s.course_id,
          course_code: cMap[s.course_id]?.code || null,
          course_name: cMap[s.course_id]?.name || null,
          status: rec ? rec.status : 'Present',
          remarks: rec ? rec.remarks : '',
          recorded: rec ? 1 : 0
        };
      });
    },
    async saveAttendanceBatch(date, entries) {
      for (const entry of entries) {
        if (!entry.student_id || !entry.course_id || !entry.status) continue;
        await attendance.updateOne(
          { student_id: Number(entry.student_id), course_id: Number(entry.course_id), date },
          {
            $set: {
              status: entry.status,
              remarks: entry.remarks || ''
            },
            $setOnInsert: {
              created_at: new Date().toISOString()
            }
          },
          { upsert: true }
        );
      }
    },
    async getSettings() {
      const rows = await settings.find({}).toArray();
      return Object.fromEntries(rows.map(r => [r.key, r.value]));
    },
    async updateSettings(entries) {
      for (const [key, value] of Object.entries(entries)) {
        await settings.updateOne({ key }, { $set: { value: String(value) } }, { upsert: true });
      }
      return this.getSettings();
    }
  };
}

// ---------------- SQLITE FALLBACK ADAPTER ----------------
function createSqliteRepo(dbPath = path.join(__dirname, 'student_ms.db')) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      phone TEXT DEFAULT '',
      department TEXT DEFAULT 'Administration',
      bio TEXT DEFAULT '',
      avatar TEXT DEFAULT 'assets/images/admin-avatar.png',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      instructor TEXT NOT NULL,
      credits INTEGER NOT NULL DEFAULT 3,
      schedule TEXT DEFAULT 'Mon/Wed 10:00 AM',
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT NOT NULL UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      date_of_birth TEXT DEFAULT '',
      gender TEXT DEFAULT 'Prefer not to say',
      address TEXT DEFAULT '',
      course_id INTEGER,
      enrollment_date TEXT NOT NULL DEFAULT (date('now')),
      semester TEXT DEFAULT 'Semester 1',
      gpa REAL NOT NULL DEFAULT 3.5,
      status TEXT NOT NULL DEFAULT 'Active',
      guardian_name TEXT DEFAULT '',
      guardian_phone TEXT DEFAULT '',
      avatar TEXT DEFAULT 'assets/images/default-avatar.png',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'Late')),
      remarks TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, course_id, date),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  if (db.prepare('SELECT COUNT(*) AS c FROM settings').get().c === 0) {
    const ins = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  }

  return {
    mode: 'sqlite',
    async close() { db.close(); },
    async findUserByEmail(email) { return db.prepare('SELECT * FROM users WHERE email = ?').get(email) || null; },
    async findUserById(id) { return db.prepare('SELECT id, name, email, role, phone, department, bio, avatar, created_at FROM users WHERE id = ?').get(id) || null; },
    async createUser({ name, email, passwordHash, role, department }) {
      const info = db.prepare('INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)').run(name, email, passwordHash, role, department);
      return this.findUserById(info.lastInsertRowid);
    },
    async updateUser(id, { name, phone, department, bio }) {
      db.prepare('UPDATE users SET name = ?, phone = ?, department = ?, bio = ? WHERE id = ?').run(name, phone, department, bio, id);
      return this.findUserById(id);
    },
    async updateUserPassword(id, passwordHash) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
    },
    async createSession(token, userId) {
      db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
    },
    async findSessionUser(token) {
      return db.prepare(`SELECT u.id, u.name, u.email, u.role, u.phone, u.department, u.bio, u.avatar, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token) || null;
    },
    async deleteSession(token) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    },
    async getDashboardStats() {
      const totalStudents = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
      const activeStudents = db.prepare("SELECT COUNT(*) AS count FROM students WHERE status = 'Active'").get().count;
      const totalCourses = db.prepare('SELECT COUNT(*) AS count FROM courses').get().count;
      const avgGpa = db.prepare('SELECT ROUND(AVG(gpa), 2) AS avgGpa FROM students').get().avgGpa || 0;
      const att = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('Present', 'Late') THEN 1 ELSE 0 END) AS attended FROM attendance").get();
      const attendanceRate = att.total > 0 ? Math.round((att.attended / att.total) * 100) : 0;
      const recentStudents = db.prepare('SELECT s.*, c.name AS course_name, c.code AS course_code FROM students s LEFT JOIN courses c ON c.id = s.course_id ORDER BY s.id DESC LIMIT 5').all();
      const courseDistribution = db.prepare('SELECT c.id, c.code, c.name, COUNT(s.id) AS student_count FROM courses c LEFT JOIN students s ON s.course_id = c.id GROUP BY c.id ORDER BY student_count DESC, c.name ASC').all();
      const statusBreakdown = db.prepare('SELECT status, COUNT(*) AS count FROM students GROUP BY status').all();
      return { stats: { totalStudents, activeStudents, totalCourses, avgGpa, attendanceRate }, recentStudents, courseDistribution, statusBreakdown };
    },
    async listStudents({ search, courseId, status, page, limit }) {
      const where = [];
      const params = [];
      if (search) {
        where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.email LIKE ? OR s.student_code LIKE ?)');
        const q = `%${search}%`;
        params.push(q, q, q, q);
      }
      if (courseId) { where.push('s.course_id = ?'); params.push(Number(courseId)); }
      if (status) { where.push('s.status = ?'); params.push(status); }
      const wc = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = db.prepare(`SELECT COUNT(*) AS count FROM students s ${wc}`).get(...params).count;
      const rows = db.prepare(`SELECT s.*, c.name AS course_name, c.code AS course_code FROM students s LEFT JOIN courses c ON c.id = s.course_id ${wc} ORDER BY s.id DESC LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
      return { students: rows, pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) } };
    },
    async getStudentById(id) {
      const student = db.prepare('SELECT s.*, c.name AS course_name, c.code AS course_code FROM students s LEFT JOIN courses c ON c.id = s.course_id WHERE s.id = ?').get(id);
      if (!student) return null;
      const att = db.prepare('SELECT a.*, c.name AS course_name, c.code AS course_code FROM attendance a LEFT JOIN courses c ON c.id = a.course_id WHERE a.student_id = ? ORDER BY a.date DESC LIMIT 20').all(id);
      return { student, attendance: att };
    },
    async findStudentByEmail(email, excludeId = null) {
      if (excludeId !== null) return db.prepare('SELECT id FROM students WHERE email = ? AND id != ?').get(email, excludeId) || null;
      return db.prepare('SELECT id FROM students WHERE email = ?').get(email) || null;
    },
    async findStudentByCode(code) {
      return db.prepare('SELECT id FROM students WHERE student_code = ?').get(code) || null;
    },
    async createStudent(d) {
      const info = db.prepare(`INSERT INTO students (student_code, first_name, last_name, email, phone, date_of_birth, gender, address, course_id, enrollment_date, semester, gpa, status, guardian_name, guardian_phone, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.student_code, d.first_name, d.last_name, d.email, d.phone, d.date_of_birth, d.gender, d.address, d.course_id, d.enrollment_date, d.semester, d.gpa, d.status, d.guardian_name, d.guardian_phone, d.notes);
      return (await this.getStudentById(info.lastInsertRowid)).student;
    },
    async updateStudent(id, d) {
      db.prepare(`UPDATE students SET student_code=?, first_name=?, last_name=?, email=?, phone=?, date_of_birth=?, gender=?, address=?, course_id=?, enrollment_date=?, semester=?, gpa=?, status=?, guardian_name=?, guardian_phone=?, notes=?, updated_at=datetime('now') WHERE id=?`)
        .run(d.student_code, d.first_name, d.last_name, d.email, d.phone, d.date_of_birth, d.gender, d.address, d.course_id, d.enrollment_date, d.semester, d.gpa, d.status, d.guardian_name, d.guardian_phone, d.notes, id);
      return (await this.getStudentById(id)).student;
    },
    async deleteStudent(id) {
      db.prepare('DELETE FROM students WHERE id = ?').run(id);
    },
    async listCourses() {
      return db.prepare('SELECT c.*, COUNT(s.id) AS student_count FROM courses c LEFT JOIN students s ON s.course_id = c.id GROUP BY c.id ORDER BY c.code ASC').all();
    },
    async getCourseById(id) { return db.prepare('SELECT * FROM courses WHERE id = ?').get(id) || null; },
    async findCourseByCode(code) { return db.prepare('SELECT id FROM courses WHERE code = ?').get(code) || null; },
    async createCourse(d) {
      const info = db.prepare('INSERT INTO courses (code, name, department, instructor, credits, schedule, description) VALUES (?, ?, ?, ?, ?, ?, ?)').run(d.code, d.name, d.department, d.instructor, d.credits, d.schedule, d.description);
      return this.getCourseById(info.lastInsertRowid);
    },
    async updateCourse(id, d) {
      db.prepare('UPDATE courses SET code=?, name=?, department=?, instructor=?, credits=?, schedule=?, description=? WHERE id=?').run(d.code, d.name, d.department, d.instructor, d.credits, d.schedule, d.description, id);
      return this.getCourseById(id);
    },
    async deleteCourse(id) {
      db.prepare('DELETE FROM courses WHERE id = ?').run(id);
    },
    async getAttendance({ date, courseId }) {
      const where = courseId ? 'WHERE s.course_id = ?' : '';
      const params = courseId ? [date, Number(courseId)] : [date];
      return db.prepare(`SELECT s.id AS student_id, s.student_code, s.first_name, s.last_name, s.course_id, c.code AS course_code, c.name AS course_name, COALESCE(a.status, 'Present') AS status, COALESCE(a.remarks, '') AS remarks, CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END AS recorded FROM students s LEFT JOIN courses c ON c.id = s.course_id LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ? ${where} ORDER BY s.first_name ASC`).all(...params);
    },
    async saveAttendanceBatch(date, entries) {
      const ins = db.prepare(`INSERT INTO attendance (student_id, course_id, date, status, remarks) VALUES (?, ?, ?, ?, ?) ON CONFLICT(student_id, course_id, date) DO UPDATE SET status = excluded.status, remarks = excluded.remarks`);
      for (const e of entries) {
        if (!e.student_id || !e.course_id || !e.status) continue;
        ins.run(Number(e.student_id), Number(e.course_id), date, e.status, e.remarks || '');
      }
    },
    async getSettings() {
      return Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map(r => [r.key, r.value]));
    },
    async updateSettings(entries) {
      const ins = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      for (const [k, v] of Object.entries(entries)) ins.run(k, String(v));
      return this.getSettings();
    }
  };
}

async function connectDb(options = {}) {
  if (options.sqlitePath) {
    return createSqliteRepo(options.sqlitePath);
  }
  const uri = options.mongoUri || process.env.MONGODB_URI;
  const dbName = options.dbName || process.env.DB_NAME || 'student_ms';
  if (isConfiguredAtlasUri(uri)) {
    return createMongoRepo(uri, dbName);
  }
  console.log('MONGODB_URI is not configured with credentials yet. Using local SQLite fallback. Update backend/.env to connect to MongoDB Atlas.');
  return createSqliteRepo(path.join(__dirname, 'student_ms.db'));
}

module.exports = {
  connectDb,
  hashPassword,
  verifyPassword,
  isConfiguredAtlasUri
};
