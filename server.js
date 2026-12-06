// Moheda Bio – Skärmstyrning. Ingen installation behövs, kör bara: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const DB_FILE = path.join(DATA, 'db.json');
const PUBLIC = path.join(__dirname, 'public');
const THUMBS = path.join(DATA, 'thumbs');
fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(THUMBS, { recursive: true });

const defaultScreen = (n) => ({ name: `Skärm ${n}`, rotation: 0, interval: 12, playlist: [] });
function defaults() {
  return {
    rev: 0,
    settings: { cinema: 'Moheda Bio' },
    items: [],
    pricelists: [],
    slides: [],
    schedules: [{ id: 's1', name: 'Schema', entries: [] }],
    screens: { 1: defaultScreen(1), 2: defaultScreen(2) },
  };
}

// Äldre data hade ett enda schema (schedule); nu finns flera namngivna (schedules)
function migrate(d) {
  if (!Array.isArray(d.schedules) || !d.schedules.length) d.schedules = [{ id: 's1', name: 'Schema', entries: Array.isArray(d.schedule) ? d.schedule : [] }];
  delete d.schedule;
  return d;
}

function load() {
  try {
    const d = migrate(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    return { ...defaults(), ...d };
  } catch {
    return defaults();
  }
}
let db = load();

function persist() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

function cleanupUploads() {
  const used = new Set(db.items.map((i) => i.poster).filter(Boolean));
  for (const sl of db.slides || []) { if (sl.image) used.add(sl.image); for (const r of sl.rows || []) if (r.poster) used.add(r.poster); }
  for (const f of fs.readdirSync(UPLOADS)) if (!used.has(f)) fs.unlink(path.join(UPLOADS, f), () => {});
  for (const f of fs.readdirSync(THUMBS)) if (!used.has(f.replace(/\.jpg$/, '')) && !used.has(f)) fs.unlink(path.join(THUMBS, f), () => {});
}


// --- pinkod ---
const AUTH_FILE = path.join(DATA, 'auth.json');
let auth = { salt: '', hash: '', sessions: [] };
try { auth = { ...auth, ...JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) }; } catch {}
const saveAuth = () => fs.writeFileSync(AUTH_FILE, JSON.stringify(auth));
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
function setPin(pin) { auth.salt = crypto.randomBytes(16).toString('hex'); auth.hash = hashPin(pin, auth.salt); saveAuth(); }
function getSid(req) { return /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1]; }
const isAuthed = (req) => { const s = getSid(req); return !!s && auth.sessions.includes(s); };
function newSession(res) {
  const t = crypto.randomBytes(24).toString('hex');
  auth.sessions = [...auth.sessions.slice(-19), t]; saveAuth();
  res.setHeader('Set-Cookie', `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);
}
const fails = new Map(); // ip -> {n, until}


// Små miniatyrer till pekskärmen (Raspberry Pi orkar inte stora bilder). Skapas med macOS 'sips';
// finns inte sips används originalbilden.
const thumbJobs = new Map();
function makeThumb(name) {
  const dst = path.join(THUMBS, name + '.jpg');
  if (fs.existsSync(dst)) return Promise.resolve(dst);
  if (thumbJobs.has(name)) return thumbJobs.get(name);
  const job = new Promise((resolve) => {
    execFile('sips', ['-Z', '420', '-s', 'format', 'jpeg', '-s', 'formatOptions', '72', path.join(UPLOADS, name), '--out', dst],
      (err) => { thumbJobs.delete(name); resolve(err || !fs.existsSync(dst) ? null : dst); });
  });
  thumbJobs.set(name, job);
  return job;
}

// --- live-uppdatering till skärmarna (Server-Sent Events) ---
const clients = new Set();
function broadcast() {
  for (const res of clients) res.write(`data: ${db.rev}\n\n`);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml',
};
const IMG_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' };

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('För stor fil')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendFile(res, file, cache) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Hittades inte'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': cache ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(buf);
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);

  try {
    if (p === '/api/auth' && req.method === 'GET') return json(res, 200, { setup: !auth.hash, authed: isAuthed(req) });

    if (p === '/api/login' && req.method === 'POST') {
      const { pin } = JSON.parse((await readBody(req, 1e4)).toString('utf8'));
      const ip = req.socket.remoteAddress, f = fails.get(ip) || { n: 0, until: 0 };
      if (Date.now() < f.until) return json(res, 429, { error: 'För många försök. Vänta en minut.' });
      if (!auth.hash) {
        if (!/^\d{4,12}$/.test(String(pin))) return json(res, 400, { error: 'Pinkoden ska vara 4–12 siffror.' });
        setPin(pin); newSession(res); return json(res, 200, { ok: true });
      }
      const ok = crypto.timingSafeEqual(Buffer.from(hashPin(pin, auth.salt)), Buffer.from(auth.hash));
      if (!ok) {
        f.n++; if (f.n >= 5) { f.n = 0; f.until = Date.now() + 60000; }
        fails.set(ip, f); return json(res, 401, { error: 'Fel pinkod.' });
      }
      fails.delete(ip); newSession(res); return json(res, 200, { ok: true });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      auth.sessions = auth.sessions.filter((t) => t !== getSid(req)); saveAuth();
      res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); return json(res, 200, { ok: true });
    }

    // allt nedan som ändrar något kräver inloggning
    if (req.method !== 'GET' && !isAuthed(req)) return json(res, 401, { error: 'Inte inloggad' });

    if (p === '/api/pin' && req.method === 'POST') {
      const { pin } = JSON.parse((await readBody(req, 1e4)).toString('utf8'));
      if (!/^\d{4,12}$/.test(String(pin))) return json(res, 400, { error: 'Pinkoden ska vara 4–12 siffror.' });
      setPin(pin); auth.sessions = [getSid(req)]; saveAuth(); return json(res, 200, { ok: true });
    }

    if (p === '/api/state' && req.method === 'GET') return json(res, 200, db);

    if (p === '/api/state' && req.method === 'PUT') {
      const body = JSON.parse((await readBody(req, 5e6)).toString('utf8'));
      db = { ...defaults(), ...migrate(body), rev: db.rev + 1 };
      persist(); cleanupUploads(); broadcast();
      return json(res, 200, { rev: db.rev });
    }

    if (p === '/api/upload' && req.method === 'POST') {
      const ext = IMG_EXT[(req.headers['content-type'] || '').split(';')[0]];
      if (!ext) return json(res, 400, { error: 'Endast bilder (jpg, png, webp, gif, avif)' });
      const buf = await readBody(req, 25e6);
      const name = crypto.randomBytes(8).toString('hex') + ext;
      fs.writeFileSync(path.join(UPLOADS, name), buf);
      return json(res, 200, { file: name });
    }

    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`data: ${db.rev}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (p.startsWith('/thumbs/')) {
      const name = path.basename(p);
      if (!fs.existsSync(path.join(UPLOADS, name))) { res.writeHead(404); return res.end('Hittades inte'); }
      const t = await makeThumb(name);
      return sendFile(res, t || path.join(UPLOADS, name), true);
    }

    if (p.startsWith('/uploads/')) {
      const f = path.join(UPLOADS, path.basename(p));
      return sendFile(res, f, true);
    }

    if (p === '/touch' || p === '/pi') return sendFile(res, path.join(PUBLIC, 'touch.html'));
    if (/^\/skarm\/\d+\/?$/.test(p)) return sendFile(res, path.join(PUBLIC, 'screen.html'));
    if (p === '/' || p === '/admin') return sendFile(res, path.join(PUBLIC, 'admin.html'));

    const f = path.normalize(path.join(PUBLIC, p));
    if (f.startsWith(PUBLIC + path.sep)) return sendFile(res, f);
    res.writeHead(404); res.end('Hittades inte');
  } catch (e) {
    json(res, 500, { error: e.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const host = ips[0] || 'localhost';
  console.log('\n  Moheda Bio – Skärmstyrning är igång\n');
  console.log(`  Kontrollpanel:  http://${host}:${PORT}/`);
  console.log(`  Skärm 1:        http://${host}:${PORT}/skarm/1`);
  console.log(`  Skärm 2:        http://${host}:${PORT}/skarm/2`);
  console.log(`  Pekskärm (Pi):  http://${host}:${PORT}/touch\n`);
});
