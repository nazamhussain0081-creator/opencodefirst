const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { db } = require('./database');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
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

async function handleAppointment(req, res) {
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

function getDoctor(req, res, idText) {
  const id = Number(idText);
  if (!/^\d+$/.test(idText) || !Number.isInteger(id) || id < 1) {
    return sendJson(res, 400, { error: 'Invalid doctor id' });
  }

  const doctor = db.prepare('SELECT * FROM doctors WHERE id = ?').get(id);
  if (!doctor) {
    return sendJson(res, 404, { error: 'Doctor not found' });
  }
  return sendJson(res, 200, doctor);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  // Basic API endpoint for the appointment form.
  if (req.method === 'POST' && pathname === '/api/appointments') {
    return handleAppointment(req, res);
  }

  // Database-backed read endpoints.
  if (req.method === 'GET' && pathname === '/api/doctors') {
    return sendJson(res, 200, db.prepare('SELECT * FROM doctors ORDER BY id').all());
  }

  if (req.method === 'GET' && pathname.startsWith('/api/doctors/')) {
    return getDoctor(req, res, pathname.slice('/api/doctors/'.length));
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
