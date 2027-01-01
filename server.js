const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const crypto = require('crypto');
const { promisify } = require('util');
const { db } = require('./database');

const scrypt = promisify(crypto.scrypt);
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const SESSION_COOKIE = 'mgh_session';
const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function parseCookies(req) {
  const cookies = {};
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2], 'hex');
  if (!expected.length) return false;
  const derived = await scrypt(password, parts[1], expected.length);
  return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
}

// Ensure a default admin account exists (idempotent, safe on every startup).
(async () => {
  try {
    const adminEmail = 'admin@mercy.com';
    const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(adminEmail);
    if (!existing) {
      const passwordHash = await hashPassword('Admin123');
      db.prepare(`
        INSERT INTO users (name, phone, email, password, role)
        VALUES (?, ?, ?, ?, 'admin')
      `).run('System Admin', '0000000000', adminEmail, passwordHash);
      console.log('[Auth] Created default admin account:', adminEmail);
    } else if (existing.role !== 'admin') {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(existing.id);
      console.log('[Auth] Ensured admin role for:', adminEmail);
    }
  } catch (err) {
    console.error('[Auth] Admin seed failed:', err.message);
  }
})();

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return sessionCookie(token, SESSION_MAX_AGE);
}

function getCurrentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;

  const row = db.prepare(`
    SELECT u.id, u.name, u.phone, u.email, u.role, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);

  if (!row) return null;
  if (row.expires_at <= new Date().toISOString()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: row.id, name: row.name, phone: row.phone, email: row.email, role: row.role };
}

function safeFilePath(requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const relativePath = decoded === '/' ? '/index.html' : decoded;
  const normalized = path.normalize(relativePath).replace(/^([.]{2}[\\/])+/, '');
  const fullPath = path.join(ROOT, normalized);

  // Prevent path traversal outside the project directory.
  if (!fullPath.startsWith(ROOT)) return null;
  return fullPath;
}

function serveStatic(req, res, pathname) {
  const filePath = safeFilePath(pathname);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // SPA-like fallback for unknown routes: serve the main page.
      const indexPath = path.join(ROOT, 'index.html');
      fs.readFile(indexPath, (indexErr, content) => {
        if (indexErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=UTF-8' });
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
        res.end(content);
      });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, content) => {
      if (readErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=UTF-8' });
        res.end('Server error');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': content.length,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
      });
      res.end(content);
    });
  });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      // Limit body size to 1MB.
      if (data.length > 1_000_000) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formatHourLabel = (hour24) => {
  const h = ((Number(hour24) % 24) + 24) % 24;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:00 ${h >= 12 ? 'PM' : 'AM'}`;
};
const normalizeAvailableDays = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return [];
  const out = [];
  const seen = new Set();
  for (const part of raw.split(',')) {
    const key = part.trim().slice(0, 3).toLowerCase();
    const match = DAY_NAMES.find((d) => d.toLowerCase() === key);
    if (match && !seen.has(match)) {
      seen.add(match);
      out.push(match);
    }
  }
  return out;
};
const availableDaysText = (value) => {
  const days = normalizeAvailableDays(value);
  return days.length ? days.join(', ') : 'Not set';
};
const parseHour = (value, fallback) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
};
const getDoctorHours = (doctor) => {
  const start = parseHour(doctor && doctor.start_hour, 9);
  let end = parseHour(doctor && doctor.end_hour, 17);
  if (end < start) end = start;
  return { start, end };
};
const buildTimeSlots = (startHour, endHour) => {
  const slots = [];
  for (let hour24 = startHour; hour24 <= endHour; hour24++) {
    slots.push(formatHourLabel(hour24));
  }
  return slots;
};
const parseTimeTo24Hour = (timeStr) => {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const period = m[3].toUpperCase();
  if (hour < 1 || hour > 12 || (minute !== 0 && minute !== 30)) return null;
  if (period === 'AM') hour = hour === 12 ? 0 : hour;
  else hour = hour === 12 ? 12 : hour + 12;
  return { hour, minute };
};
const getDayNameForDate = (dateStr) => {
  const [year, month, day] = String(dateStr || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) return null;
  return DAY_NAMES[dt.getUTCDay()];
};

function localDateString(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function validateBookingDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Please choose a valid date.';
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return 'Please choose a valid date.';
  }
  if (date < localDateString()) return 'Please choose today or a future date.';
  return null;
}

function handleAvailability(req, res, url) {
  const doctorId = Number(url.searchParams.get('doctor_id') || url.searchParams.get('doctorId'));
  const date = String(url.searchParams.get('date') || '').trim();
  if (!Number.isInteger(doctorId) || doctorId < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return sendJson(res, 400, { ok: false, error: 'Provide doctorId and date' });
  }

  const doctor = db.prepare('SELECT * FROM doctors WHERE id = ?').get(doctorId);
  if (!doctor || Number(doctor.is_active) === 0) return sendJson(res, 404, { ok: false, error: 'Doctor not found' });

  const { start, end } = getDoctorHours(doctor);
  const slots = buildTimeSlots(start, end);
  const dayName = getDayNameForDate(date);
  const availableDays = normalizeAvailableDays(doctor.available_days);
  const available = !!dayName && availableDays.includes(dayName);
  const booked = db.prepare(`
    SELECT time FROM appointments
    WHERE doctor_id = ? AND date = ? AND status != 'cancelled'
  `).all(doctorId, date).map((row) => row.time);

  return sendJson(res, 200, {
    ok: true,
    slots: available ? slots : [],
    booked,
    available,
    availableDays,
    availableDaysText: availableDaysText(doctor.available_days),
    startHour: start,
    endHour: end,
    message: available ? '' : `Doctor is not available on this day. Available days: ${availableDaysText(doctor.available_days)}`
  });
}

async function handleBookAppointment(req, res) {
  try {
    const user = getCurrentUser(req);
    if (!user) {
      return sendJson(res, 401, { ok: false, errors: ['Please login first to book an appointment'] });
    }
    if (user.role !== 'patient') {
      return sendJson(res, 403, { ok: false, errors: ['Only patients can book appointments'] });
    }

    const body = await parseBody(req);
    const doctorId = Number(body.doctor_id);
    const date = String(body.date || '').trim();
    const time = String(body.time || '').trim();

    const errors = [];
    if (!Number.isInteger(doctorId) || doctorId < 1) errors.push('Please select a doctor.');
    const dateError = validateBookingDate(date);
    if (dateError) errors.push(dateError);
    if (errors.length) return sendJson(res, 400, { ok: false, errors });

    const doctor = db.prepare('SELECT * FROM doctors WHERE id = ?').get(doctorId);
    if (!doctor) return sendJson(res, 400, { ok: false, errors: ['Selected doctor was not found'] });

    const dayName = getDayNameForDate(date);
    const availableDays = normalizeAvailableDays(doctor.available_days);
    if (!dayName || !availableDays.includes(dayName)) {
      return sendJson(res, 400, {
        ok: false,
        error: `Doctor is not available on this day. Available days: ${availableDaysText(doctor.available_days)}`,
        errors: [`Doctor is not available on this day. Available days: ${availableDaysText(doctor.available_days)}`]
      });
    }

    const { start, end } = getDoctorHours(doctor);
    const allowedSlots = buildTimeSlots(start, end);
    const parsedTime = parseTimeTo24Hour(time);
    if (!allowedSlots.includes(time) || !parsedTime || parsedTime.hour < start || parsedTime.hour > end || parsedTime.minute !== 0) {
      return sendJson(res, 400, {
        ok: false,
        error: `Selected time is outside the doctor's hours (${formatHourLabel(start)} - ${formatHourLabel(end)}).`,
        errors: [`Selected time is outside the doctor's hours (${formatHourLabel(start)} - ${formatHourLabel(end)}).`]
      });
    }

    const conflict = db.prepare(`
      SELECT id FROM appointments
      WHERE doctor_id = ? AND date = ? AND time = ? AND status != 'cancelled'
    `).get(doctorId, date, time);
    if (conflict) {
      return sendJson(res, 409, { ok: false, message: 'This time slot is already booked for this doctor. Please choose another time.' });
    }

    const result = db.prepare(`
      INSERT INTO appointments (patient_id, doctor_id, date, time, status)
      VALUES (?, ?, ?, ?, 'pending')
    `).run(user.id, doctorId, date, time);

    const id = Number(result.lastInsertRowid);
    const reference = `APT-${100 + id}`;
    return sendJson(res, 201, {
      ok: true,
      appointmentId: reference,
      message: `Appointment booked! Reference: ${reference} | Doctor: ${doctor.name} | Date: ${date} | Time: ${time} | Status: pending`,
      appointment: {
        id,
        reference,
        patient_id: user.id,
        doctor_id: doctorId,
        doctor: doctor.name,
        date,
        time,
        status: 'pending'
      }
    });
  } catch (err) {
    if (String(err.message || '').includes('UNIQUE')) {
      return sendJson(res, 409, { ok: false, message: 'This time slot is already booked for this doctor. Please choose another time.' });
    }
    const status = err.message === 'Payload too large' ? 413 : 400;
    return sendJson(res, status, { ok: false, errors: [err.message || 'Bad request'] });
  }
}

// Legacy simple request form on index.html (kept so existing content still works).
async function handleAppointmentRequest(req, res) {
  try {
    const body = await parseBody(req);
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const department = String(body.department || '').trim();
    const date = String(body.date || '').trim();
    const message = String(body.message || '').trim();

    const errors = [];
    if (name.length < 2) errors.push('Please provide your full name.');
    if (phone.length < 7) errors.push('Please provide a valid phone number.');
    if (!isValidEmail(email)) errors.push('Please provide a valid email address.');

    if (errors.length) {
      return sendJson(res, 400, { ok: false, errors });
    }

    // In a real application, this would be saved to a database or sent to a booking system.
    const appointment = {
      id: 'APT-' + Date.now().toString(36).toUpperCase(),
      name,
      phone,
      email,
      department: department || 'General Medicine',
      date: date || null,
      message: message || null,
      receivedAt: new Date().toISOString()
    };

    console.log('[Appointment Request]', appointment);

    return sendJson(res, 200, {
      ok: true,
      message: 'Thank you! Your appointment request has been received. Our team will contact you shortly to confirm.',
      appointmentId: appointment.id
    });
  } catch (err) {
    const status = err.message === 'Payload too large' ? 413 : 400;
    return sendJson(res, status, { ok: false, errors: [err.message || 'Bad request'] });
  }
}

async function handleSignup(req, res) {
  try {
    const body = await parseBody(req);
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');

    const errors = [];
    if (name.length < 2) errors.push('Please enter your full name (at least 2 characters).');
    if (!/^[+\d\s().-]{7,}$/.test(phone)) errors.push('Please enter a valid phone number.');
    if (!isValidEmail(email)) errors.push('Please enter a valid email address.');
    if (password.length < 8) errors.push('Password must be at least 8 characters long.');
    if (password !== confirmPassword) errors.push('Passwords do not match.');

    if (errors.length) return sendJson(res, 400, { ok: false, errors });

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return sendJson(res, 409, { ok: false, errors: ['This email is already registered'] });
    }

    const passwordHash = await hashPassword(password);
    const result = db.prepare(`
      INSERT INTO users (name, phone, email, password, role)
      VALUES (?, ?, ?, ?, 'patient')
    `).run(name, phone, email, passwordHash);

    const userId = Number(result.lastInsertRowid);
    const user = { id: userId, name, phone, email, role: 'patient' };
    return sendJson(res, 201, {
      ok: true,
      message: `Welcome, ${name}! Your account has been created.`,
      user
    }, { 'Set-Cookie': createSession(userId) });
  } catch (err) {
    if (String(err.message || '').includes('UNIQUE')) {
      return sendJson(res, 409, { ok: false, errors: ['This email is already registered'] });
    }
    const status = err.message === 'Payload too large' ? 413 : 400;
    return sendJson(res, status, { ok: false, errors: [err.message || 'Bad request'] });
  }
}

async function handleLogin(req, res) {
  try {
    const body = await parseBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!isValidEmail(email) || !password) {
      return sendJson(res, 400, { ok: false, errors: ['Wrong email or password'] });
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !(await verifyPassword(password, row.password))) {
      return sendJson(res, 401, { ok: false, errors: ['Wrong email or password'] });
    }

    const user = { id: row.id, name: row.name, phone: row.phone, email: row.email, role: row.role };
    return sendJson(res, 200, {
      ok: true,
      message: `Welcome back, ${user.name}!`,
      user
    }, { 'Set-Cookie': createSession(row.id) });
  } catch (err) {
    const status = err.message === 'Payload too large' ? 413 : 400;
    return sendJson(res, status, { ok: false, errors: [err.message || 'Bad request'] });
  }
}

function handleLogout(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
}

function getDoctor(req, res, idText) {
  const id = Number(idText);
  if (!/^d+$/.test(idText) || !Number.isInteger(id) || id < 1) {
    return sendJson(res, 400, { ok: false, error: 'Invalid doctor id' });
  }

  const doctor = db.prepare('SELECT * FROM doctors WHERE id = ? AND COALESCE(is_active, 1) = 1').get(id);
  if (!doctor) {
    return sendJson(res, 404, { ok: false, error: 'Doctor not found' });
  }
  return sendJson(res, 200, normalizeDoctor(doctor));
}

function requireAdmin(req, res) {
  const user = getCurrentUser(req);
  if (!user) {
    sendJson(res, 401, { ok: false, error: 'Please login first' });
    return null;
  }
  if (user.role !== 'admin') {
    sendJson(res, 403, { ok: false, error: 'Admin access required' });
    return null;
  }
  return user;
}

function normalizeDoctor(row) {
  if (!row) return row;
  const { start, end } = getDoctorHours(row);
  return {
    ...row,
    department: row.department || row.specialization || '',
    specialization: row.specialization || row.department || '',
    timing: row.timing || row.available_time || '',
    available_time: row.available_time || row.timing || '',
    available_days: availableDaysText(row.available_days),
    start_hour: start,
    end_hour: end,
    qualification: row.qualification || '',
    fee: Number(row.fee || 0),
    is_active: Number(row.is_active == null ? 1 : row.is_active)
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  // Real appointment booking (Phase 3) and legacy request form endpoint.
  if (req.method === 'POST' && pathname === '/api/appointments') {
    return handleBookAppointment(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/appointment-requests') {
    return handleAppointmentRequest(req, res);
  }

  if (req.method === 'GET' && (pathname === '/api/availability' || pathname === '/api/booked-slots')) {
    return handleAvailability(req, res, url);
  }

  // Account endpoints (Phase 2).
  if (req.method === 'POST' && pathname === '/api/signup') {
    return handleSignup(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    return handleLogin(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/logout') {
    return handleLogout(req, res);
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    return sendJson(res, 200, { user: getCurrentUser(req) });
  }

  // Database-backed read endpoints.
  if (req.method === 'GET' && pathname === '/api/doctors') {
    const rows = db.prepare('SELECT * FROM doctors WHERE COALESCE(is_active, 1) = 1 ORDER BY id').all().map(normalizeDoctor);
    return sendJson(res, 200, rows);
  }

  // Admin doctor management (must be before generic /api/doctors/:id).
  if (req.method === 'GET' && (pathname === '/api/admin/doctors' || pathname === '/api/admin/doctors/')) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const rows = db.prepare('SELECT * FROM doctors ORDER BY id DESC').all().map(normalizeDoctor);
    return sendJson(res, 200, { ok: true, doctors: rows });
  }

  if (req.method === 'POST' && (pathname === '/api/admin/doctors' || pathname === '/api/admin/doctors/')) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const body = await parseBody(req);
      const name = String(body.name || '').trim();
      const department = String(body.department || body.specialization || '').trim();
      const qualification = String(body.qualification || '').trim();
      const experience = String(body.experience || '').trim();
      const fee = Number(body.fee);
      const timing = String(body.timing || body.available_time || '').trim();
      const days = Array.isArray(body.available_days) || Array.isArray(body.availableDays)
        ? normalizeAvailableDays([].concat(body.available_days ?? body.availableDays).join(','))
        : normalizeAvailableDays(body.available_days ?? body.availableDays);
      const availableDays = days.length ? days.join(',') : 'Mon,Tue,Wed,Thu,Fri,Sat';
      const startHour = parseHour(body.start_hour ?? body.startHour, 9);
      const endHour = parseHour(body.end_hour ?? body.endHour, 17);

      const errors = [];
      if (name.length < 2) errors.push('Doctor name is required.');
      if (!department) errors.push('Department is required.');
      if (!qualification) errors.push('Qualification is required.');
      if (!experience) errors.push('Experience is required.');
      if (!Number.isFinite(fee) || fee < 0) errors.push('Fee must be a valid number (0 or more).');
      if (!timing) errors.push('Timing is required.');
      if (!days.length) errors.push('Please select at least one available day.');
      if ((body.start_hour !== undefined && !Number.isInteger(Number(body.start_hour))) || startHour < 0 || startHour > 23) errors.push('Start hour must be between 0 and 23.');
      if ((body.end_hour !== undefined && !Number.isInteger(Number(body.end_hour))) || endHour < 0 || endHour > 23) errors.push('End hour must be between 0 and 23.');
      if (endHour < startHour) errors.push('End hour must be after start hour.');
      if (errors.length) return sendJson(res, 400, { ok: false, errors, error: errors[0] });

      const result = db.prepare(`
        INSERT INTO doctors (name, specialization, department, experience, qualification, fee, available_days, available_time, timing, start_hour, end_hour, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(name, department, department, experience, qualification, Math.round(fee), availableDays, timing, timing, startHour, endHour);
      const doctor = normalizeDoctor(db.prepare('SELECT * FROM doctors WHERE id = ?').get(result.lastInsertRowid));
      return sendJson(res, 201, { ok: true, doctor });
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      return sendJson(res, status, { ok: false, error: err.message || 'Bad request' });
    }
  }

  if ((req.method === 'PATCH' || req.method === 'POST') && pathname.startsWith('/api/admin/doctors/')) {
    const parts = pathname.split('/').filter(Boolean); // [api,admin,doctors,:id] or [...,:id,deactivate]
    const admin = requireAdmin(req, res);
    if (!admin) return;

    // /api/admin/doctors/:id/deactivate
    if (parts.length === 5 && parts[4] === 'deactivate') {
      const id = Number(parts[3]);
      if (!Number.isInteger(id) || id < 1) return sendJson(res, 400, { ok: false, error: 'Invalid doctor id' });
      const existing = db.prepare('SELECT * FROM doctors WHERE id = ?').get(id);
      if (!existing) return sendJson(res, 404, { ok: false, error: 'Doctor not found' });
      db.prepare('UPDATE doctors SET is_active = 0 WHERE id = ?').run(id);
      const doctor = normalizeDoctor(db.prepare('SELECT * FROM doctors WHERE id = ?').get(id));
      return sendJson(res, 200, { ok: true, message: 'Doctor deactivated', doctor });
    }

    // /api/admin/doctors/:id (edit)
    if (parts.length === 4) {
      const id = Number(parts[3]);
      if (!Number.isInteger(id) || id < 1) return sendJson(res, 400, { ok: false, error: 'Invalid doctor id' });
      const existing = db.prepare('SELECT * FROM doctors WHERE id = ?').get(id);
      if (!existing) return sendJson(res, 404, { ok: false, error: 'Doctor not found' });
      try {
        const body = await parseBody(req);
        const name = body.name !== undefined ? String(body.name).trim() : (existing.name || '');
        const department = body.department !== undefined || body.specialization !== undefined
          ? String(body.department ?? body.specialization).trim()
          : (existing.department || existing.specialization || '');
        const qualification = body.qualification !== undefined ? String(body.qualification).trim() : (existing.qualification || '');
        const experience = body.experience !== undefined ? String(body.experience).trim() : (existing.experience || '');
        const fee = body.fee !== undefined ? Number(body.fee) : Number(existing.fee || 0);
        const timing = body.timing !== undefined || body.available_time !== undefined
          ? String(body.timing ?? body.available_time).trim()
          : (existing.timing || existing.available_time || '');
        const hasDays = body.available_days !== undefined || body.availableDays !== undefined;
        const days = hasDays
          ? (Array.isArray(body.available_days ?? body.availableDays)
            ? normalizeAvailableDays([].concat(body.available_days ?? body.availableDays).join(','))
            : normalizeAvailableDays(body.available_days ?? body.availableDays))
          : normalizeAvailableDays(existing.available_days);
        const availableDays = days.length ? days.join(',') : normalizeAvailableDays(existing.available_days).join(',');
        const startHour = body.start_hour !== undefined || body.startHour !== undefined
          ? parseHour(body.start_hour ?? body.startHour, -1)
          : getDoctorHours(existing).start;
        const endHour = body.end_hour !== undefined || body.endHour !== undefined
          ? parseHour(body.end_hour ?? body.endHour, -1)
          : getDoctorHours(existing).end;

        const errors = [];
        if (name.length < 2) errors.push('Doctor name is required.');
        if (!department) errors.push('Department is required.');
        if (!qualification) errors.push('Qualification is required.');
        if (!experience) errors.push('Experience is required.');
        if (!Number.isFinite(fee) || fee < 0) errors.push('Fee must be a valid number (0 or more).');
        if (!timing) errors.push('Timing is required.');
        if (hasDays && !days.length) errors.push('Please select at least one available day.');
        if (startHour < 0 || startHour > 23) errors.push('Start hour must be between 0 and 23.');
        if (endHour < 0 || endHour > 23) errors.push('End hour must be between 0 and 23.');
        if (endHour < startHour) errors.push('End hour must be after start hour.');
        if (errors.length) return sendJson(res, 400, { ok: false, errors, error: errors[0] });

        db.prepare(`
          UPDATE doctors
          SET name = ?, specialization = ?, department = ?, experience = ?, qualification = ?, fee = ?, available_days = ?, available_time = ?, timing = ?, start_hour = ?, end_hour = ?
          WHERE id = ?
        `).run(name, department, department, experience, qualification, Math.round(fee), availableDays, timing, timing, startHour, endHour, id);
        const doctor = normalizeDoctor(db.prepare('SELECT * FROM doctors WHERE id = ?').get(id));
        return sendJson(res, 200, { ok: true, doctor });
      } catch (err) {
        const status = err.message === 'Payload too large' ? 413 : 400;
        return sendJson(res, status, { ok: false, error: err.message || 'Bad request' });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'API endpoint not found' });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/doctors/')) {
    return getDoctor(req, res, pathname.slice('/api/doctors/'.length));
  }

  if (req.method === 'GET' && (pathname === '/api/my-appointments' || pathname === '/api/my-appointments/')) {
    const user = getCurrentUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Please login first' });
    const rows = db.prepare(`
      SELECT a.id, a.date, a.time, a.status, a.created_at,
             d.name AS doctor_name, d.specialization AS department
      FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = ?
      ORDER BY a.date DESC, a.time DESC, a.id DESC
    `).all(user.id);
    return sendJson(res, 200, { ok: true, appointments: rows });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/appointments/') && pathname.endsWith('/cancel')) {
    const parts = pathname.split('/');
    const id = Number(parts[3]);
    if (!Number.isInteger(id) || id < 1 || parts.length !== 5) {
      return sendJson(res, 400, { ok: false, error: 'Invalid appointment id' });
    }
    const user = getCurrentUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Please login first' });
    const appt = db.prepare('SELECT id, patient_id, status FROM appointments WHERE id = ?').get(id);
    if (!appt || appt.patient_id !== user.id) {
      return sendJson(res, 404, { ok: false, error: 'Appointment not found' });
    }
    if (appt.status === 'cancelled') {
      return sendJson(res, 200, { ok: true, message: 'Appointment already cancelled' });
    }
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(id);
    return sendJson(res, 200, { ok: true, message: 'Appointment cancelled' });
  }

  // Admin-only endpoints.
  if (req.method === 'GET' && (pathname === '/api/admin/appointments' || pathname === '/api/admin/appointments/')) {
    const user = getCurrentUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Please login first' });
    if (user.role !== 'admin') return sendJson(res, 403, { ok: false, error: 'Admin access required' });
    const rows = db.prepare(`
      SELECT a.id, a.date, a.time, a.status, a.created_at,
             u.name AS patient_name, u.phone AS patient_phone, u.email AS patient_email,
             d.name AS doctor_name, d.specialization AS department
      FROM appointments a
      LEFT JOIN users u ON u.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      ORDER BY a.created_at DESC, a.id DESC
    `).all();
    return sendJson(res, 200, { ok: true, appointments: rows });
  }

  if ((req.method === 'PATCH' || req.method === 'POST') && pathname.startsWith('/api/admin/appointments/') && (pathname.endsWith('/status') || pathname.endsWith('/status/'))) {
    const parts = pathname.split('/').filter(Boolean); // [api,admin,appointments,:id,status]
    const user = getCurrentUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Please login first' });
    if (user.role !== 'admin') return sendJson(res, 403, { ok: false, error: 'Admin access required' });

    const id = Number(parts[3]);
    if (parts.length !== 5 || !Number.isInteger(id) || id < 1) {
      return sendJson(res, 400, { ok: false, error: 'Invalid appointment id' });
    }

    let body;
    try {
      body = await parseBody(req);
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      return sendJson(res, status, { ok: false, error: err.message || 'Bad request' });
    }

    const nextStatus = String(body.status || '').trim().toLowerCase();
    if (!['confirmed', 'cancelled'].includes(nextStatus)) {
      return sendJson(res, 400, { ok: false, error: 'Status must be confirmed or cancelled' });
    }

    const appt = db.prepare('SELECT id, status FROM appointments WHERE id = ?').get(id);
    if (!appt) return sendJson(res, 404, { ok: false, error: 'Appointment not found' });
    if (String(appt.status).toLowerCase() === 'cancelled') {
      return sendJson(res, 400, { ok: false, error: 'Cancelled appointment cannot be changed' });
    }

    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(nextStatus, id);
    return sendJson(res, 200, { ok: true, message: 'Appointment status updated', appointment: { id, status: nextStatus } });
  }

  if (req.method === 'GET' && pathname === '/api/appointments') {
    return sendJson(res, 200, db.prepare('SELECT * FROM appointments ORDER BY id').all());
  }

  // Health check endpoint.
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, status: 'healthy', time: new Date().toISOString() });
  }

  // Never expose the SQLite database file as a static asset.
  if (pathname === '/hospital.db') {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
    res.end('Forbidden');
    return;
  }

  // Ensure unknown API routes always return JSON (never HTML from static fallback).
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return sendJson(res, 404, { ok: false, error: 'API endpoint not found' });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=UTF-8' });
    res.end('Method not allowed');
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`Mercy General Hospital website running at http://localhost:${PORT}`);
  console.log('Press Ctrl+C to stop the server.');
});
