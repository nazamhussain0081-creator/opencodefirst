/**
 * Mercy General Hospital - SQLite database setup (Phase 1)
 * Uses Node.js built-in node:sqlite (Node.js 22.5+ / 24+).
 */
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'hospital.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS doctors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    specialization TEXT NOT NULL,
    experience TEXT NOT NULL,
    available_days TEXT NOT NULL,
    available_time TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER REFERENCES users(id),
    doctor_id INTEGER REFERENCES doctors(id),
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    patient_name TEXT,
    patient_phone TEXT,
    booking_type TEXT NOT NULL DEFAULT 'Online',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS prescriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
    medicine TEXT NOT NULL,
    dosage TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_slot
    ON appointments (doctor_id, date, time)
    WHERE status != 'cancelled';
`);

// Safe migration: allow 'completed' status in older databases that have the 3-status CHECK.
const appointmentsTable = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'appointments'").get();
if (appointmentsTable && !String(appointmentsTable.sql).includes("'completed'")) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE appointments_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER REFERENCES users(id),
        doctor_id INTEGER REFERENCES doctors(id),
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO appointments_new (id, patient_id, doctor_id, date, time, status, created_at)
        SELECT id, patient_id, doctor_id, date, time, status, created_at FROM appointments;
      DROP TABLE appointments;
      ALTER TABLE appointments_new RENAME TO appointments;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_slot
        ON appointments (doctor_id, date, time)
        WHERE status != 'cancelled';
    `);
    db.exec('COMMIT');
    console.log('[Database] Migrated appointments.status CHECK to include completed');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// Safe migration: add manual/walk-in booking columns to older databases.
const appointmentColumns = new Set(db.prepare('PRAGMA table_info(appointments)').all().map((c) => c.name));
if (!appointmentColumns.has('patient_name')) {
  db.exec('ALTER TABLE appointments ADD COLUMN patient_name TEXT');
  console.log('[Database] Added missing appointments.patient_name column');
}
if (!appointmentColumns.has('patient_phone')) {
  db.exec('ALTER TABLE appointments ADD COLUMN patient_phone TEXT');
  console.log('[Database] Added missing appointments.patient_phone column');
}
if (!appointmentColumns.has('booking_type')) {
  db.exec("ALTER TABLE appointments ADD COLUMN booking_type TEXT NOT NULL DEFAULT 'Online'");
  console.log('[Database] Added missing appointments.booking_type column');
}
db.exec("UPDATE appointments SET booking_type = 'Online' WHERE booking_type IS NULL OR booking_type = ''");

// Safe migration: add role and doctor_id columns for older databases.
const userColumns = db.prepare("PRAGMA table_info(users)").all();
const hasRoleColumn = userColumns.some((col) => col.name === 'role');
if (!hasRoleColumn) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'patient'");
  console.log('[Database] Added missing users.role column (default: patient)');
}
if (!userColumns.some((col) => col.name === 'doctor_id')) {
  db.exec('ALTER TABLE users ADD COLUMN doctor_id INTEGER REFERENCES doctors(id)');
  console.log('[Database] Added missing users.doctor_id column');
}

// Safe migration: extend doctors table for admin management (keeps existing columns/data).
const doctorColumns = db.prepare("PRAGMA table_info(doctors)").all();
const doctorColNames = new Set(doctorColumns.map((c) => c.name));
const addDoctorColumn = (name, sql) => {
  if (!doctorColNames.has(name)) {
    db.exec(sql);
    console.log('[Database] Added missing doctors.' + name + ' column');
  }
};
addDoctorColumn('department', "ALTER TABLE doctors ADD COLUMN department TEXT");
addDoctorColumn('qualification', "ALTER TABLE doctors ADD COLUMN qualification TEXT NOT NULL DEFAULT ''");
addDoctorColumn('fee', "ALTER TABLE doctors ADD COLUMN fee INTEGER NOT NULL DEFAULT 0");
addDoctorColumn('timing', "ALTER TABLE doctors ADD COLUMN timing TEXT");
addDoctorColumn('is_active', "ALTER TABLE doctors ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
addDoctorColumn('start_hour', "ALTER TABLE doctors ADD COLUMN start_hour INTEGER");
addDoctorColumn('end_hour', "ALTER TABLE doctors ADD COLUMN end_hour INTEGER");

const DEFAULT_AVAILABLE_DAYS = 'Mon,Tue,Wed,Thu,Fri,Sat';

function canonicalAvailableDays(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const parts = raw.split(',').map((p) => p.trim());
  const out = [];
  for (const part of parts) {
    if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i.test(part)) return null;
    const day = part[0].toUpperCase() + part.slice(1).toLowerCase();
    if (!out.includes(day)) out.push(day);
  }
  return out.length ? out.join(',') : null;
}

const formatHourLabel = (hour24) => {
  const h = ((Number(hour24) % 24) + 24) % 24;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:00 ${h >= 12 ? 'PM' : 'AM'}`;
};

function buildTimingText(days, startHour, endHour) {
  const dayPart = days || DEFAULT_AVAILABLE_DAYS;
  const start = Number.isInteger(Number(startHour)) ? Number(startHour) : 9;
  let end = Number.isInteger(Number(endHour)) ? Number(endHour) : 17;
  if (end < start) end = start;
  return `${dayPart.replace(/,/g, ', ')} · ${formatHourLabel(start)} - ${formatHourLabel(end)}`;
}

function backfillDoctorColumns() {
  db.exec(`
    UPDATE doctors
    SET department = COALESCE(NULLIF(department, ''), specialization),
        qualification = COALESCE(qualification, ''),
        is_active = COALESCE(is_active, 1),
        fee = COALESCE(fee, 0),
        start_hour = COALESCE(start_hour, 9),
        end_hour = COALESCE(end_hour, 17)
  `);
  // Existing rows with missing or legacy free-text days get the safe default.
  const updateDoctor = db.prepare(`
    UPDATE doctors
    SET available_days = ?, timing = ?, available_time = ?
    WHERE id = ?
  `);
  for (const row of db.prepare('SELECT id, available_days, start_hour, end_hour FROM doctors').all()) {
    const canonical = canonicalAvailableDays(row.available_days);
    const days = canonical || DEFAULT_AVAILABLE_DAYS;
    const timing = buildTimingText(days, row.start_hour, row.end_hour);
    updateDoctor.run(days, timing, timing, row.id);
  }
}
// Backfill new columns from existing data so nothing disappears.
backfillDoctorColumns();

// Starting doctors from doctors.html, with timings from services.html.
const SEED_DOCTORS = [
  { name: 'Dr. Sarah Mitchell', specialization: 'Cardiology', experience: '15+ years', available_days: 'Mon, Wed, Fri', available_time: '8:00 AM - 8:00 PM' },
  { name: 'Dr. James Carter', specialization: 'Neurology', experience: '18+ years', available_days: 'Tue, Thu, Sat', available_time: '9:00 AM - 6:00 PM' },
  { name: 'Dr. Emily Chen', specialization: 'Pediatrics', experience: '12+ years', available_days: 'Mon, Tue, Thu, Fri', available_time: '8:00 AM - 7:00 PM' },
  { name: 'Dr. Michael Ross', specialization: 'Orthopedics', experience: '14+ years', available_days: 'Mon, Wed, Sat', available_time: '8:00 AM - 6:00 PM (Sat 9:00 AM - 2:00 PM)' },
  { name: 'Dr. Hannah Patel', specialization: 'Cardiology', experience: '10+ years', available_days: 'Tue, Thu, Sat', available_time: '8:00 AM - 8:00 PM' },
  { name: 'Dr. Noah Bennett', specialization: 'Pediatrics', experience: '9+ years', available_days: 'Wed, Fri, Sat', available_time: '8:00 AM - 7:00 PM' },
  { name: 'Dr. David Alvarez', specialization: 'Orthopedics', experience: '11+ years', available_days: 'Tue, Thu, Fri', available_time: '8:00 AM - 6:00 PM (Sat 9:00 AM - 2:00 PM)' },
  { name: 'Dr. Priya Nair', specialization: 'Neurology', experience: '13+ years', available_days: 'Mon, Wed, Fri', available_time: '9:00 AM - 6:00 PM' },
  { name: 'Dr. Olivia Brooks', specialization: 'General Medicine', experience: '16+ years', available_days: 'Mon - Fri', available_time: '8:00 AM - 8:00 PM' },
  { name: 'Dr. Daniel Kim', specialization: 'General Medicine', experience: '8+ years', available_days: 'Mon, Wed, Sat', available_time: '8:00 AM - 8:00 PM' },
  { name: 'Dr. Robert Hayes', specialization: 'Emergency Care', experience: '20+ years', available_days: '24/7 rotating shifts', available_time: '24/7' },
  { name: 'Dr. Amina Yusuf', specialization: 'Emergency Care', experience: '11+ years', available_days: '24/7 rotating shifts', available_time: '24/7' }
];

const { count } = db.prepare('SELECT COUNT(*) AS count FROM doctors').get();
if (count === 0) {
  const insertDoctor = db.prepare(`
    INSERT INTO doctors (name, specialization, experience, available_days, available_time, start_hour, end_hour)
    VALUES (@name, @specialization, @experience, @available_days, @available_time, @start_hour, @end_hour)
  `);
  db.exec('BEGIN');
  try {
    for (const doctor of SEED_DOCTORS) insertDoctor.run(doctor);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  console.log(`[Database] Seeded ${SEED_DOCTORS.length} doctors into hospital.db`);
}
backfillDoctorColumns();

module.exports = { db, DB_PATH };
