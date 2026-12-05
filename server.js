// Mi Negocio 24/7 — Servidor
// Node.js 22 + Express + SQLite integrada (node:sqlite). Sin servicios externos.
// Todo en español. Moneda: RD$.
// Seguridad: contraseñas con scrypt, sesiones con cookie httpOnly firmada,
// aislamiento estricto por negocio, propiedad de fundador con código de un solo uso.

'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');

// ---------------------------------------------------------------------------
// Configuración (variables de entorno; nunca secretos en el código)
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT || '3000', 10);
const DATABASE_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'mi-negocio-24-7.db');
const SESSION_SECRET = process.env.SESSION_SECRET || '';
if (!SESSION_SECRET) {
  console.error('ERROR: falta la variable SESSION_SECRET. Copia .env.example a .env y define una clave larga y aleatoria.');
  process.exit(1);
}
const SESSION_DAYS = 30;
const COOKIE_NAME = 'mn_session';
const IS_PROD = process.env.NODE_ENV === 'production';

// ---------------------------------------------------------------------------
// Base de datos
// ---------------------------------------------------------------------------
const db = new DatabaseSync(DATABASE_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS owner_claim (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  code_hash TEXT,
  code_generated_at TEXT,
  claimed_by INTEGER,
  claimed_at TEXT
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  duration_days INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  plan_id INTEGER NOT NULL REFERENCES plans(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  client_id INTEGER REFERENCES clients(id),
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed',
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
`);

// Plan inicial (solo si no existe ninguno)
if (db.prepare('SELECT COUNT(*) AS n FROM plans').get().n === 0) {
  db.prepare("INSERT INTO plans (name, price, duration_days) VALUES ('Mensual', 1490, 30)").run();
}
if (db.prepare('SELECT COUNT(*) AS n FROM owner_claim').get().n === 0) {
  db.prepare('INSERT INTO owner_claim (id) VALUES (1)').run();
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function nowIso() { return new Date().toISOString(); }
function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(derived, 'hex'), Buffer.from(hash, 'hex'));
}
function signSessionId(id) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
  return id + '.' + sig;
}
function verifySignedCookie(value) {
  if (!value) return null;
  const idx = value.lastIndexOf('.');
  if (idx < 1) return null;
  const id = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return id;
}
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  header.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}
function audit(actorUserId, action, detail) {
  db.prepare('INSERT INTO audit_log (actor_user_id, action, detail) VALUES (?, ?, ?)')
    .run(actorUserId, action, detail || '');
}
function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id, business_name: row.business_name, owner_name: row.owner_name,
    email: row.email, phone: row.phone || '', is_owner: row.is_owner === 1,
    status: row.status, created_at: row.created_at
  };
}
function getPlan() {
  return db.prepare('SELECT * FROM plans WHERE active = 1 ORDER BY id LIMIT 1').get();
}
function getSubscription(userId) {
  const sub = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId);
  if (!sub) return null;
  const expired = new Date(sub.ends_at) < new Date();
  return { ...sub, expired, status: expired ? 'expired' : sub.status };
}
function money(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || ''); }

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Autenticación (middleware)
// ---------------------------------------------------------------------------
function requireAuth(req, res, next) {
  const cookies = parseCookies(req);
  const sessionId = verifySignedCookie(cookies[COOKIE_NAME]);
  if (!sessionId) return res.status(401).json({ error: 'No has iniciado sesión.' });
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (!session || new Date(session.expires_at) < new Date()) {
    if (session) db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return res.status(401).json({ error: 'Sesión vencida. Inicia sesión de nuevo.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return res.status(401).json({ error: 'Sesión inválida.' });
  if (user.status === 'suspended') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return res.status(403).json({ error: 'Tu cuenta está suspendida. Contacta al propietario.' });
  }
  req.user = user;
  req.sessionId = sessionId;
  next();
}
function requireOwner(req, res, next) {
  if (!req.user || req.user.is_owner !== 1) {
    return res.status(403).json({ error: 'Acceso denegado. Solo el propietario puede entrar aquí.' });
  }
  next();
}
// Bloquea crear/editar/eliminar cuando la suscripción está vencida (solo lectura).
function requireActiveSubscription(req, res, next) {
  const sub = getSubscription(req.user.id);
  if (sub && sub.expired) {
    return res.status(403).json({ error: 'Tu suscripción está vencida. Renueva tu plan para seguir registrando datos. Puedes seguir consultando tu información.' });
  }
  next();
}
function createSession(res, userId) {
  const id = crypto.randomBytes(32).toString('hex');
  const expiresAt = addDays(new Date(), SESSION_DAYS);
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(id, userId, expiresAt);
  const cookie = COOKIE_NAME + '=' + signSessionId(id)
    + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + (SESSION_DAYS * 24 * 3600)
    + (IS_PROD ? '; Secure' : '');
  res.setHeader('Set-Cookie', cookie);
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------
app.get('/api/public-info', (req, res) => {
  const plan = getPlan();
  res.json({
    name: 'Mi Negocio 24/7',
    tagline: 'Controla tu negocio desde cualquier lugar.',
    plan: plan ? { name: plan.name, price: plan.price, duration_days: plan.duration_days } : null,
    // El pago con tarjeta está EN PREPARACIÓN: no se simula ningún cobro.
    card_payment_status: 'en preparación'
  });
});

app.post('/api/support', (req, res) => {
  const { name, email, message } = req.body || {};
  if (!name || !isValidEmail(email) || !message) {
    return res.status(400).json({ error: 'Completa nombre, correo válido y mensaje.' });
  }
  db.prepare('INSERT INTO support_messages (name, email, message) VALUES (?, ?, ?)')
    .run(String(name).slice(0, 120), String(email).slice(0, 120), String(message).slice(0, 2000));
  res.json({ ok: true, message: 'Mensaje recibido. Te responderemos pronto.' });
});

// ---------------------------------------------------------------------------
// Autenticación
// ---------------------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  const { business_name, owner_name, email, phone, password } = req.body || {};
  if (!business_name || !owner_name || !isValidEmail(email) || !password || password.length < 8) {
    return res.status(400).json({ error: 'Completa todos los campos. La contraseña debe tener al menos 8 caracteres.' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(String(email).toLowerCase());
  if (exists) return res.status(400).json({ error: 'Ya existe una cuenta con ese correo.' });
  const plan = getPlan();
  if (!plan) return res.status(500).json({ error: 'No hay un plan activo configurado.' });
  const now = nowIso();
  const result = db.prepare(
    'INSERT INTO users (business_name, owner_name, email, phone, password_hash) VALUES (?, ?, ?, ?, ?)'
  ).run(String(business_name).slice(0, 150), String(owner_name).slice(0, 120),
    String(email).toLowerCase(), String(phone || '').slice(0, 30), hashPassword(password));
  db.prepare('INSERT INTO subscriptions (user_id, plan_id, starts_at, ends_at) VALUES (?, ?, ?, ?)')
    .run(result.lastInsertRowid, plan.id, now, addDays(new Date(), plan.duration_days));
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  audit(user.id, 'register', 'Negocio registrado: ' + user.business_name);
  createSession(res, user.id);
  res.status(201).json({ ok: true, user: publicUser(user), subscription: getSubscription(user.id) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Correo y contraseña son obligatorios.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Tu cuenta está suspendida. Contacta al propietario.' });
  }
  createSession(res, user.id);
  res.json({ ok: true, user: publicUser(user), subscription: getSubscription(user.id) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  res.setHeader('Set-Cookie', COOKIE_NAME + '=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user), subscription: getSubscription(req.user.id) });
});

// ---------------------------------------------------------------------------
// Panel del negocio
// ---------------------------------------------------------------------------
app.get('/api/dashboard', requireAuth, (req, res) => {
  const uid = req.user.id;
  const month = new Date().toISOString().slice(0, 7); // YYYY-MM
  const salesMonth = db.prepare(
    "SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS n FROM sales WHERE user_id = ? AND strftime('%Y-%m', created_at) = ?"
  ).get(uid, month);
  const expMonth = db.prepare(
    "SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS n FROM expenses WHERE user_id = ? AND strftime('%Y-%m', created_at) = ?"
  ).get(uid, month);
  const clients = db.prepare('SELECT COUNT(*) AS n FROM clients WHERE user_id = ?').get(uid);
  const recentSales = db.prepare('SELECT * FROM sales WHERE user_id = ? ORDER BY id DESC LIMIT 5').all(uid);
  const recentExpenses = db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY id DESC LIMIT 5').all(uid);
  res.json({
    month,
    sales_month: money(salesMonth.total), sales_count: salesMonth.n,
    expenses_month: money(expMonth.total), expenses_count: expMonth.n,
    profit_month: money(salesMonth.total - expMonth.total),
    clients_count: clients.n,
    subscription: getSubscription(uid),
    recent_sales: recentSales,
    recent_expenses: recentExpenses
  });
});

// Clientes
app.get('/api/clients', requireAuth, (req, res) => {
  const q = (req.query.q || '').trim();
  let rows;
  if (q) {
    rows = db.prepare(
      'SELECT * FROM clients WHERE user_id = ? AND (name LIKE ? OR phone LIKE ? OR email LIKE ?) ORDER BY name'
    ).all(req.user.id, '%' + q + '%', '%' + q + '%', '%' + q + '%');
  } else {
    rows = db.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name').all(req.user.id);
  }
  res.json({ clients: rows });
});

app.post('/api/clients', requireAuth, requireActiveSubscription, (req, res) => {
  const { name, phone, email, notes } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre del cliente es obligatorio.' });
  if (email && !isValidEmail(email)) return res.status(400).json({ error: 'Correo inválido.' });
  const r = db.prepare('INSERT INTO clients (user_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, String(name).slice(0, 150), String(phone || '').slice(0, 30),
      String(email || '').slice(0, 120), String(notes || '').slice(0, 1000));
  res.status(201).json({ ok: true, client: db.prepare('SELECT * FROM clients WHERE id = ?').get(r.lastInsertRowid) });
});

app.get('/api/clients/:id', requireAuth, (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!client) return res.status(404).json({ error: 'Cliente no encontrado en tu negocio.' });
  const sales = db.prepare('SELECT * FROM sales WHERE client_id = ? AND user_id = ? ORDER BY id DESC')
    .all(client.id, req.user.id);
  const total = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM sales WHERE client_id = ? AND user_id = ?')
    .get(client.id, req.user.id);
  res.json({ client, sales, total_bought: money(total.total) });
});

app.put('/api/clients/:id', requireAuth, requireActiveSubscription, (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!client) return res.status(404).json({ error: 'Cliente no encontrado en tu negocio.' });
  const { name, phone, email, notes } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre del cliente es obligatorio.' });
  db.prepare('UPDATE clients SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ?')
    .run(String(name).slice(0, 150), String(phone || '').slice(0, 30),
      String(email || '').slice(0, 120), String(notes || '').slice(0, 1000), client.id);
  res.json({ ok: true, client: db.prepare('SELECT * FROM clients WHERE id = ?').get(client.id) });
});

app.delete('/api/clients/:id', requireAuth, requireActiveSubscription, (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!client) return res.status(404).json({ error: 'Cliente no encontrado en tu negocio.' });
  db.prepare('DELETE FROM clients WHERE id = ?').run(client.id);
  res.json({ ok: true });
});

// Ventas
app.get('/api/sales', requireAuth, (req, res) => {
  const rows = db.prepare(
    `SELECT s.*, c.name AS client_name FROM sales s
     LEFT JOIN clients c ON c.id = s.client_id
     WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 200`
  ).all(req.user.id);
  res.json({ sales: rows });
});

app.post('/api/sales', requireAuth, requireActiveSubscription, (req, res) => {
  const { client_id, description, amount } = req.body || {};
  const amt = Number(amount);
  if (!description || !isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'Descripción y monto mayor a 0 son obligatorios.' });
  }
  if (client_id) {
    const client = db.prepare('SELECT id FROM clients WHERE id = ? AND user_id = ?')
      .get(client_id, req.user.id);
    if (!client) return res.status(400).json({ error: 'Ese cliente no pertenece a tu negocio.' });
  }
  const r = db.prepare('INSERT INTO sales (user_id, client_id, description, amount) VALUES (?, ?, ?, ?)')
    .run(req.user.id, client_id || null, String(description).slice(0, 200), money(amt));
  res.status(201).json({ ok: true, sale: db.prepare('SELECT * FROM sales WHERE id = ?').get(r.lastInsertRowid) });
});

app.delete('/api/sales/:id', requireAuth, requireActiveSubscription, (req, res) => {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!sale) return res.status(404).json({ error: 'Venta no encontrada en tu negocio.' });
  db.prepare('DELETE FROM sales WHERE id = ?').run(sale.id);
  res.json({ ok: true });
});

// Gastos
app.get('/api/expenses', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(req.user.id);
  res.json({ expenses: rows });
});

app.post('/api/expenses', requireAuth, requireActiveSubscription, (req, res) => {
  const { description, amount } = req.body || {};
  const amt = Number(amount);
  if (!description || !isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'Descripción y monto mayor a 0 son obligatorios.' });
  }
  const r = db.prepare('INSERT INTO expenses (user_id, description, amount) VALUES (?, ?, ?)')
    .run(req.user.id, String(description).slice(0, 200), money(amt));
  res.status(201).json({ ok: true, expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid) });
});

app.delete('/api/expenses/:id', requireAuth, requireActiveSubscription, (req, res) => {
  const exp = db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!exp) return res.status(404).json({ error: 'Gasto no encontrado en tu negocio.' });
  db.prepare('DELETE FROM expenses WHERE id = ?').run(exp.id);
  res.json({ ok: true });
});

// Suscripción y perfil del negocio
app.get('/api/subscription', requireAuth, (req, res) => {
  const plan = getPlan();
  res.json({ plan, subscription: getSubscription(req.user.id), card_payment_status: 'en preparación' });
});

app.put('/api/profile', requireAuth, requireActiveSubscription, (req, res) => {
  const { business_name, owner_name, phone } = req.body || {};
  if (!business_name || !owner_name) {
    return res.status(400).json({ error: 'El nombre del negocio y el nombre del dueño son obligatorios.' });
  }
  db.prepare('UPDATE users SET business_name = ?, owner_name = ?, phone = ? WHERE id = ?')
    .run(String(business_name).slice(0, 150), String(owner_name).slice(0, 120),
      String(phone || '').slice(0, 30), req.user.id);
  res.json({ ok: true, user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

// ---------------------------------------------------------------------------
// Propiedad del fundador (código de activación de un solo uso)
// ---------------------------------------------------------------------------
// El código NUNCA se escribe en el código fuente ni se guarda en texto plano:
// solo se guarda su hash SHA-256. Se genera una sola vez en toda la vida de la
// aplicación y se muestra una sola vez en la respuesta de este endpoint.
app.post('/api/owner/generate-code', requireAuth, (req, res) => {
  const claim = db.prepare('SELECT * FROM owner_claim WHERE id = 1').get();
  if (claim.claimed_by) {
    return res.status(400).json({ error: 'La propiedad ya fue reclamada.' });
  }
  if (claim.code_hash) {
    return res.status(400).json({ error: 'El código de activación ya fue generado. Solo se genera una vez.' });
  }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase(); // 8 caracteres
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  db.prepare('UPDATE owner_claim SET code_hash = ?, code_generated_at = ? WHERE id = 1')
    .run(codeHash, nowIso());
  audit(req.user.id, 'owner_code_generated', 'Se generó el código de activación de propietario (una sola vez).');
  // Se muestra UNA SOLA VEZ. El fundador debe guardarlo en un lugar seguro.
  res.json({ ok: true, code, warning: 'Guarda este código en un lugar seguro. No se volverá a mostrar.' });
});

app.post('/api/owner/claim', requireAuth, (req, res) => {
  const { code } = req.body || {};
  const claim = db.prepare('SELECT * FROM owner_claim WHERE id = 1').get();
  if (claim.claimed_by) {
    return res.status(400).json({ error: 'La propiedad ya fue reclamada.' });
  }
  if (!claim.code_hash || !code) {
    return res.status(400).json({ error: 'Aún no se ha generado el código de activación.' });
  }
  const codeHash = crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');
  if (codeHash !== claim.code_hash) {
    return res.status(400).json({ error: 'Código de activación incorrecto.' });
  }
  db.prepare('UPDATE users SET is_owner = 1 WHERE id = ?').run(req.user.id);
  db.prepare('UPDATE owner_claim SET claimed_by = ?, claimed_at = ? WHERE id = 1').run(req.user.id, nowIso());
  audit(req.user.id, 'owner_claimed', 'Propiedad de fundador reclamada por ' + req.user.email);
  res.json({ ok: true, message: 'Eres el propietario fundador de Mi Negocio 24/7.', user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

app.get('/api/owner/status', requireAuth, (req, res) => {
  const claim = db.prepare('SELECT * FROM owner_claim WHERE id = 1').get();
  res.json({
    claimed: !!claim.claimed_by,
    claimed_by_me: claim.claimed_by === req.user.id,
    code_generated: !!claim.code_hash,
    i_am_owner: req.user.is_owner === 1
  });
});

// ---------------------------------------------------------------------------
// Panel exclusivo del propietario
// ---------------------------------------------------------------------------
app.get('/api/owner/overview', requireAuth, requireOwner, (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const activeUsers = db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active'").get().n;
  const suspendedUsers = db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'suspended'").get().n;
  const expiredSubs = db.prepare(
    "SELECT COUNT(*) AS n FROM subscriptions WHERE ends_at < datetime('now')"
  ).get().n;
  const revenue = db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE status = 'confirmed'").get().total;
  const recentUsers = db.prepare('SELECT id, business_name, owner_name, email, status, is_owner, created_at FROM users ORDER BY id DESC LIMIT 10').all();
  const plan = getPlan();
  res.json({
    total_businesses: totalUsers, active_accounts: activeUsers, suspended_accounts: suspendedUsers,
    expired_subscriptions: expiredSubs, confirmed_revenue: money(revenue), plan, recent_users: recentUsers
  });
});

app.get('/api/owner/users', requireAuth, requireOwner, (req, res) => {
  const rows = db.prepare(
    `SELECT u.id, u.business_name, u.owner_name, u.email, u.phone, u.is_owner, u.status, u.created_at,
            s.ends_at AS subscription_ends_at
     FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id
     ORDER BY u.id DESC`
  ).all();
  res.json({ users: rows });
});

app.post('/api/owner/users/:id/suspend', requireAuth, requireOwner, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Negocio no encontrado.' });
  if (target.is_owner === 1) return res.status(400).json({ error: 'No se puede suspender al propietario.' });
  db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(target.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  audit(req.user.id, 'suspend_user', 'Cuenta suspendida: ' + target.business_name + ' (' + target.email + ')');
  res.json({ ok: true });
});

app.post('/api/owner/users/:id/activate', requireAuth, requireOwner, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Negocio no encontrado.' });
  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(target.id);
  audit(req.user.id, 'activate_user', 'Cuenta activada: ' + target.business_name + ' (' + target.email + ')');
  res.json({ ok: true });
});

// Registrar un pago CONFIRMADO (transferencia o efectivo verificado por el
// propietario). Esto extiende la suscripción 30 días. No hay cobros simulados:
// el pago con tarjeta permanece «en preparación» hasta conectar una pasarela real.
app.post('/api/owner/payments', requireAuth, requireOwner, (req, res) => {
  const { user_id, amount, method, note } = req.body || {};
  const amt = Number(amount);
  if (!user_id || !isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'Negocio y monto mayor a 0 son obligatorios.' });
  }
  if (!['transferencia', 'efectivo', 'otro'].includes(method)) {
    return res.status(400).json({ error: 'Método no válido. Usa transferencia, efectivo u otro.' });
  }
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(user_id);
  if (!target) return res.status(404).json({ error: 'Negocio no encontrado.' });
  const plan = getPlan();
  const sub = getSubscription(target.id);
  const base = sub && new Date(sub.ends_at) > new Date() ? new Date(sub.ends_at) : new Date();
  const newEnds = addDays(base, plan ? plan.duration_days : 30);
  db.prepare("INSERT INTO payments (user_id, amount, method, note, status, recorded_by) VALUES (?, ?, ?, ?, 'confirmed', ?)")
    .run(target.id, money(amt), method, String(note || '').slice(0, 300), req.user.id);
  db.prepare("UPDATE subscriptions SET ends_at = ?, status = 'active' WHERE user_id = ?").run(newEnds, target.id);
  audit(req.user.id, 'record_payment', 'Pago confirmado RD$' + money(amt) + ' (' + method + ') para ' + target.business_name + '. Suscripción hasta ' + newEnds.slice(0, 10) + '.');
  res.json({ ok: true, subscription_ends_at: newEnds });
});

app.get('/api/owner/payments', requireAuth, requireOwner, (req, res) => {
  const rows = db.prepare(
    `SELECT p.*, u.business_name FROM payments p
     JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 200`
  ).all();
  res.json({ payments: rows });
});

app.put('/api/owner/plan', requireAuth, requireOwner, (req, res) => {
  const { price, name, duration_days } = req.body || {};
  const p = Number(price);
  const d = parseInt(duration_days, 10);
  if (!isFinite(p) || p <= 0) return res.status(400).json({ error: 'El precio debe ser mayor a 0.' });
  if (!isFinite(d) || d <= 0) return res.status(400).json({ error: 'La duración en días debe ser mayor a 0.' });
  db.prepare('UPDATE plans SET name = ?, price = ?, duration_days = ? WHERE id = (SELECT id FROM plans WHERE active = 1 ORDER BY id LIMIT 1)')
    .run(String(name || 'Mensual').slice(0, 60), money(p), d);
  audit(req.user.id, 'update_plan', 'Plan actualizado: ' + (name || 'Mensual') + ' RD$' + money(p) + ' / ' + d + ' días.');
  res.json({ ok: true, plan: getPlan() });
});

app.get('/api/owner/support', requireAuth, requireOwner, (req, res) => {
  const rows = db.prepare('SELECT * FROM support_messages ORDER BY id DESC LIMIT 200').all();
  res.json({ messages: rows });
});

app.post('/api/owner/support/:id/read', requireAuth, requireOwner, (req, res) => {
  db.prepare('UPDATE support_messages SET is_read = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/owner/audit', requireAuth, requireOwner, (req, res) => {
  const rows = db.prepare(
    `SELECT a.*, u.email AS actor_email FROM audit_log a
     LEFT JOIN users u ON u.id = a.actor_user_id ORDER BY a.id DESC LIMIT 200`
  ).all();
  res.json({ audit: rows });
});

app.get('/api/owner/backup', requireAuth, requireOwner, (req, res) => {
  const tables = ['users', 'plans', 'subscriptions', 'clients', 'sales', 'expenses', 'payments', 'audit_log', 'support_messages', 'owner_claim'];
  const dump = { exported_at: nowIso(), app: 'Mi Negocio 24/7' };
  for (const t of tables) {
    const rows = db.prepare('SELECT * FROM ' + t).all();
    if (t === 'users') {
      dump[t] = rows.map(r => ({ ...r, password_hash: '[protegido]' }));
    } else if (t === 'owner_claim') {
      dump[t] = rows.map(r => ({ ...r, code_hash: r.code_hash ? '[protegido]' : null }));
    } else {
      dump[t] = rows;
    }
  }
  audit(req.user.id, 'backup_download', 'Copia de seguridad JSON descargada.');
  res.setHeader('Content-Disposition', 'attachment; filename="mi-negocio-24-7-backup.json"');
  res.json(dump);
});

// ---------------------------------------------------------------------------
// SPA fallback y arranque
// ---------------------------------------------------------------------------
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Ruta no encontrada.' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log('Mi Negocio 24/7 escuchando en el puerto ' + PORT);
  console.log('Base de datos: ' + DATABASE_PATH);
});
