// Mi Negocio 24/7 — Frontend (vanilla JS)
let me = null;
let subscription = null;

const $ = id => document.getElementById(id);
const fmt = n => 'RD$' + Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('es-DO', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts) {
  const res = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...(opts || {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error del servidor.');
  return data;
}

function setMsg(id, text, ok) {
  const el = $(id);
  if (!el) return;
  el.textContent = text || '';
  el.className = 'form-msg' + (text ? (ok ? ' ok' : ' error') : '');
}

function go(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  $('view-' + view).classList.remove('hidden');
  $('topnav').classList.toggle('hidden', !!me);
  $('topnav-user').classList.toggle('hidden', !me);
  window.scrollTo(0, 0);
}

function showTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tabpane').forEach(p => p.classList.add('hidden'));
  $('tab-' + name).classList.remove('hidden');
  if (name === 'dashboard') loadDashboard();
  if (name === 'clients') loadClients();
  if (name === 'sales') loadSales();
  if (name === 'expenses') loadExpenses();
  if (name === 'subscription') loadSubscription();
  if (name === 'profile') loadProfile();
  if (name === 'owner') loadOwner();
}

async function boot() {
  try {
    const info = await api('/api/public-info');
    if (info.plan) $('landing-price').textContent = Number(info.plan.price).toLocaleString('es-DO');
  } catch (e) { /* la portada sigue funcionando sin el precio */ }
  try {
    const data = await api('/api/auth/me');
    me = data.user;
    subscription = data.subscription;
    enterApp();
  } catch (e) {
    me = null;
    go('landing');
  }
}

function enterApp() {
  $('user-chip').textContent = me.business_name + (me.is_owner ? ' · Propietario' : '');
  $('app-title').textContent = me.business_name;
  $('app-sub').textContent = 'Hola, ' + me.owner_name + ' · ' + me.email;
  $('tab-owner').classList.toggle('hidden', !me.is_owner);
  $('expired-banner').classList.toggle('hidden', !(subscription && subscription.expired));
  go('app');
  showTab('dashboard');
}

async function register(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const data = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    me = data.user; subscription = data.subscription;
    setMsg('register-msg', 'Cuenta creada. Bienvenido a Mi Negocio 24/7.', true);
    enterApp();
  } catch (err) { setMsg('register-msg', err.message); }
}

async function login(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    me = data.user; subscription = data.subscription;
    enterApp();
  } catch (err) { setMsg('login-msg', err.message); }
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) {}
  me = null; subscription = null;
  go('landing');
}

async function sendSupport(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/support', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    setMsg('support-msg', 'Mensaje enviado. Gracias, te responderemos pronto.', true);
    e.target.reset();
  } catch (err) { setMsg('support-msg', err.message); }
}

// ---- Panel del negocio ----
async function loadDashboard() {
  try {
    const d = await api('/api/dashboard');
    $('stat-sales').textContent = fmt(d.sales_month);
    $('stat-expenses').textContent = fmt(d.expenses_month);
    $('stat-profit').textContent = fmt(d.profit_month);
    $('stat-clients').textContent = d.clients_count;
    $('recent-sales').innerHTML = d.recent_sales.length
      ? d.recent_sales.map(s => `<li>${esc(s.description)} — <strong>${fmt(s.amount)}</strong></li>`).join('')
      : '<li>Sin ventas registradas.</li>';
    $('recent-expenses').innerHTML = d.recent_expenses.length
      ? d.recent_expenses.map(s => `<li>${esc(s.description)} — <strong>${fmt(s.amount)}</strong></li>`).join('')
      : '<li>Sin gastos registrados.</li>';
  } catch (err) { console.error(err); }
}

async function loadClients() {
  const q = $('client-search').value || '';
  const data = await api('/api/clients?q=' + encodeURIComponent(q));
  $('client-list').innerHTML = data.clients.length
    ? data.clients.map(c => `
      <div class="row-card">
        <div><div class="title">${esc(c.name)}</div>
        <div class="sub">${esc(c.phone || '')} ${c.email ? '· ' + esc(c.email) : ''}</div></div>
        <div><button class="btn btn-outline btn-sm" onclick="showClient(${c.id})">Historial</button>
        <button class="btn btn-danger btn-sm" onclick="deleteClient(${c.id})">Eliminar</button></div>
      </div>`).join('')
    : '<p class="muted">Sin clientes todavía.</p>';
  const sel = $('sale-client');
  sel.innerHTML = '<option value="">Sin cliente</option>' + data.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
}

async function showClient(id) {
  const data = await api('/api/clients/' + id);
  const d = $('client-detail');
  d.classList.remove('hidden');
  d.innerHTML = `<h3>${esc(data.client.name)}</h3>
    <p class="muted">${esc(data.client.phone || '')} ${data.client.email ? '· ' + esc(data.client.email) : ''}</p>
    <p>${esc(data.client.notes || '')}</p>
    <p>Total comprado: <strong>${fmt(data.total_bought)}</strong> (${data.sales.length} ventas)</p>
    <ul class="list">${data.sales.map(s => `<li>${esc(s.description)} — <strong>${fmt(s.amount)}</strong> · ${fmtDate(s.created_at)}</li>`).join('') || '<li>Sin ventas.</li>'}</ul>`;
}

async function createClient(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/clients', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    setMsg('client-msg', 'Cliente agregado.', true);
    e.target.reset();
    loadClients();
  } catch (err) { setMsg('client-msg', err.message); }
}

async function deleteClient(id) {
  if (!confirm('¿Eliminar este cliente?')) return;
  try { await api('/api/clients/' + id, { method: 'DELETE' }); loadClients(); }
  catch (err) { alert(err.message); }
}

async function loadSales() {
  const data = await api('/api/sales');
  $('sale-list').innerHTML = data.sales.length
    ? data.sales.map(s => `
      <div class="row-card">
        <div><div class="title">${esc(s.description)}</div>
        <div class="sub">${esc(s.client_name || 'Sin cliente')} · ${fmtDate(s.created_at)}</div></div>
        <div class="amount">${fmt(s.amount)}</div>
        <button class="btn btn-danger btn-sm" onclick="deleteSale(${s.id})">Eliminar</button>
      </div>`).join('')
    : '<p class="muted">Sin ventas registradas.</p>';
}

async function createSale(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const body = Object.fromEntries(f);
  if (body.client_id) body.client_id = Number(body.client_id);
  try {
    await api('/api/sales', { method: 'POST', body: JSON.stringify(body) });
    setMsg('sale-msg', 'Venta registrada.', true);
    e.target.reset();
    loadSales();
  } catch (err) { setMsg('sale-msg', err.message); }
}

async function deleteSale(id) {
  if (!confirm('¿Eliminar esta venta?')) return;
  try { await api('/api/sales/' + id, { method: 'DELETE' }); loadSales(); }
  catch (err) { alert(err.message); }
}

async function loadExpenses() {
  const data = await api('/api/expenses');
  $('expense-list').innerHTML = data.expenses.length
    ? data.expenses.map(s => `
      <div class="row-card">
        <div><div class="title">${esc(s.description)}</div>
        <div class="sub">${fmtDate(s.created_at)}</div></div>
        <div class="amount">${fmt(s.amount)}</div>
        <button class="btn btn-danger btn-sm" onclick="deleteExpense(${s.id})">Eliminar</button>
      </div>`).join('')
    : '<p class="muted">Sin gastos registrados.</p>';
}

async function createExpense(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/expenses', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    setMsg('expense-msg', 'Gasto registrado.', true);
    e.target.reset();
    loadExpenses();
  } catch (err) { setMsg('expense-msg', err.message); }
}

async function deleteExpense(id) {
  if (!confirm('¿Eliminar este gasto?')) return;
  try { await api('/api/expenses/' + id, { method: 'DELETE' }); loadExpenses(); }
  catch (err) { alert(err.message); }
}

async function loadSubscription() {
  const data = await api('/api/subscription');
  $('sub-plan').textContent = data.plan ? data.plan.name : '—';
  $('sub-price').textContent = data.plan ? fmt(data.plan.price) + ' / ' + data.plan.duration_days + ' días' : '—';
  const sub = data.subscription;
  $('sub-status').textContent = sub ? (sub.expired ? 'Vencida' : 'Activa') : '—';
  $('sub-ends').textContent = sub ? fmtDate(sub.ends_at) : '—';
}

async function loadProfile() {
  $('profile-business').value = me.business_name;
  $('profile-owner').value = me.owner_name;
  $('profile-phone').value = me.phone || '';
  try {
    const st = await api('/api/owner/status');
    $('claim-status').textContent = st.i_am_owner
      ? 'Ya eres el propietario fundador.'
      : st.claimed ? 'La propiedad ya fue reclamada por otro usuario.'
      : st.code_generated ? 'El código ya fue generado. Reclama la propiedad con ese código.'
      : 'La propiedad aún no ha sido reclamada.';
    $('btn-gen-code').disabled = st.claimed || st.code_generated || st.i_am_owner;
  } catch (e) { $('claim-status').textContent = ''; }
}

async function saveProfile(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const data = await api('/api/profile', { method: 'PUT', body: JSON.stringify(Object.fromEntries(f)) });
    me = data.user;
    setMsg('profile-msg', 'Perfil actualizado.', true);
    $('app-title').textContent = me.business_name;
  } catch (err) { setMsg('profile-msg', err.message); }
}

async function generateCode() {
  try {
    const data = await api('/api/owner/generate-code', { method: 'POST' });
    const box = $('gen-code-result');
    box.classList.remove('hidden');
    box.textContent = 'Tu código: ' + data.code;
    alert(data.warning);
    $('btn-gen-code').disabled = true;
  } catch (err) { setMsg('claim-msg', err.message); }
}

async function claimOwner(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const data = await api('/api/owner/claim', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    me = data.user;
    setMsg('claim-msg', data.message, true);
    $('tab-owner').classList.remove('hidden');
    loadProfile();
  } catch (err) { setMsg('claim-msg', err.message); }
}

// ---- Panel del propietario ----
async function loadOwner() {
  try {
    const o = await api('/api/owner/overview');
    $('own-total').textContent = o.total_businesses;
    $('own-active').textContent = o.active_accounts;
    $('own-suspended').textContent = o.suspended_accounts;
    $('own-expired').textContent = o.expired_subscriptions;
    $('own-revenue').textContent = fmt(o.confirmed_revenue);
    if (o.plan) {
      $('plan-name').value = o.plan.name;
      $('plan-price').value = o.plan.price;
      $('plan-days').value = o.plan.duration_days;
    }
    const users = await api('/api/owner/users');
    $('owner-users').innerHTML = users.users.map(u => `
      <div class="row-card">
        <div><div class="title">${esc(u.business_name)} ${u.is_owner ? '· Propietario' : ''}</div>
        <div class="sub">${esc(u.owner_name)} · ${esc(u.email)} · Estado: ${esc(u.status)} · Suscripción vence: ${fmtDate(u.subscription_ends_at)}</div></div>
        ${u.is_owner ? '' : (u.status === 'suspended'
          ? `<button class="btn btn-primary btn-sm" onclick="setUserStatus(${u.id}, 'activate')">Activar</button>`
          : `<button class="btn btn-danger btn-sm" onclick="setUserStatus(${u.id}, 'suspend')">Suspender</button>`)}
      </div>`).join('');
    $('pay-user').innerHTML = users.users.filter(u => !u.is_owner).map(u => `<option value="${u.id}">${esc(u.business_name)} (${esc(u.email)})</option>`).join('');
    const pays = await api('/api/owner/payments');
    $('owner-payments').innerHTML = pays.payments.length
      ? pays.payments.map(p => `<li>${esc(p.business_name)} — <strong>${fmt(p.amount)}</strong> · ${esc(p.method)} · ${fmtDate(p.created_at)}</li>`).join('')
      : '<li>Sin pagos confirmados.</li>';
    const sup = await api('/api/owner/support');
    $('owner-support').innerHTML = sup.messages.length
      ? sup.messages.map(m => `<li><strong>${esc(m.name)}</strong> (${esc(m.email)}): ${esc(m.message)}</li>`).join('')
      : '<li>Sin mensajes.</li>';
    const aud = await api('/api/owner/audit');
    $('owner-audit').innerHTML = aud.audit.length
      ? aud.audit.map(a => `<li>${fmtDate(a.created_at)} — <strong>${esc(a.action)}</strong> · ${esc(a.detail)} ${a.actor_email ? '(' + esc(a.actor_email) + ')' : ''}</li>`).join('')
      : '<li>Sin acciones registradas.</li>';
  } catch (err) { alert(err.message); }
}

async function setUserStatus(id, action) {
  try {
    await api('/api/owner/users/' + id + '/' + action, { method: 'POST' });
    loadOwner();
  } catch (err) { alert(err.message); }
}

async function recordPayment(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const body = Object.fromEntries(f);
  body.user_id = Number(body.user_id);
  try {
    const data = await api('/api/owner/payments', { method: 'POST', body: JSON.stringify(body) });
    setMsg('pay-msg', 'Pago confirmado. Suscripción extendida hasta ' + fmtDate(data.subscription_ends_at) + '.', true);
    e.target.reset();
    loadOwner();
  } catch (err) { setMsg('pay-msg', err.message); }
}

async function savePlan(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/owner/plan', { method: 'PUT', body: JSON.stringify(Object.fromEntries(f)) });
    setMsg('plan-msg', 'Plan actualizado.', true);
  } catch (err) { setMsg('plan-msg', err.message); }
}

boot();
