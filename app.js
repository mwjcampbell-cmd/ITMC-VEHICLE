import { getAllVehicles, upsertVehicle, deleteVehicle, clearAll } from './db.js';

const $ = (id) => document.getElementById(id);

// UI elements
const listEl = $('list');
const emptyEl = $('empty');
const toastEl = $('toast');

const dlg = $('dlg');
const form = $('form');
const dlgTitle = $('dlgTitle');

const btnAdd = $('btnAdd');
const btnMenu = $('btnMenu');
const drawer = $('drawer');
const drawerScrim = $('drawerScrim');
const btnCloseDrawer = $('btnCloseDrawer');

const btnClose = $('btnClose');
const btnDelete = $('btnDelete');
const btnCopyPlate = $('btnCopyPlate');

const btnExport = $('btnExport');
const fileImport = $('fileImport');
const btnClear = $('btnClear');
const btnRefreshApp = $('btnRefreshApp');

const searchEl = $('search');
const filterEl = $('filter');
const sortEl = $('sort');

const fields = {
  id: $('id'),
  owner: $('owner'),
  plate: $('plate'),
  nickname: $('nickname'),
  regoExpiry: $('regoExpiry'),
  wofExpiry: $('wofExpiry'),
  regoHold: $('regoHold'),
  notes: $('notes'),
};

let vehicles = [];

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
}

function normPlate(s) {
  return (s || '').trim().toUpperCase().replace(/\s+/g, '');
}

function parseDateISO(iso) {
  if (!iso) return null;
  const [y,m,d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m-1, d));
}

function fmt(iso) {
  if (!iso) return '—';
  const d = parseDateISO(iso);
  if (!d) return '—';
  const local = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return local.toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' });
}

function daysUntil(iso) {
  const d = parseDateISO(iso);
  if (!d) return null;
  const now = new Date();
  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = d.getTime() - todayUTC;
  return Math.floor(diffMs / (24*60*60*1000));
}

function statusPill(label, kind) {
  return `<span class="pill ${kind}">${label}</span>`;
}

function expiryBadge(iso, label) {
  const du = daysUntil(iso);
  if (du === null) return statusPill(`${label}: —`, 'warn');
  if (du < 0) return statusPill(`${label}: expired`, 'bad');
  if (du <= 30) return statusPill(`${label}: ${du}d`, 'warn');
  return statusPill(`${label}: ${du}d`, 'ok');
}

function computeSortKey(v) {
  // soonest of rego/wof (hold doesn't change numeric expiry, it's a flag)
  const a = daysUntil(v.regoExpiry);
  const b = daysUntil(v.wofExpiry);
  const big = 10**9;
  const aa = (a === null) ? big : a;
  const bb = (b === null) ? big : b;
  return Math.min(aa, bb);
}

function matches(v, q) {
  q = (q||'').trim().toLowerCase();
  if (!q) return true;
  const hay = [v.owner, v.plate, v.nickname, v.notes].join(' ').toLowerCase();
  return hay.includes(q);
}

function isExpired(v) {
  const r = daysUntil(v.regoExpiry);
  const w = daysUntil(v.wofExpiry);
  return (r !== null && r < 0) || (w !== null && w < 0);
}

function isDueSoon(v) {
  const r = daysUntil(v.regoExpiry);
  const w = daysUntil(v.wofExpiry);
  return (r !== null && r >= 0 && r <= 30) || (w !== null && w >= 0 && w <= 30);
}

function applyFilter(arr) {
  const f = filterEl.value;
  if (f === 'expired') return arr.filter(isExpired);
  if (f === 'due') return arr.filter(v => isDueSoon(v) && !isExpired(v));
  if (f === 'hold') return arr.filter(v => !!v.regoHold);
  return arr;
}

function applySort(arr) {
  const s = sortEl.value;
  const copy = [...arr];
  if (s === 'plate') copy.sort((a,b) => (a.plate||'').localeCompare(b.plate||''));
  else if (s === 'owner') copy.sort((a,b) => (a.owner||'').localeCompare(b.owner||''));
  else copy.sort((a,b) => computeSortKey(a) - computeSortKey(b));
  return copy;
}

function escapeHtml(s='') {
  return s.replace(/[&<>"']/g, (c) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), 1400);
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
    return true;
  } catch {
    // Fallback for older iOS webviews
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      toast('Copied');
      return true;
    } catch {
      toast('Copy failed');
      return false;
    } finally {
      ta.remove();
    }
  }
}

function render() {
  const q = searchEl.value;
  let out = vehicles.filter(v => matches(v, q));
  out = applyFilter(out);
  out = applySort(out);

  listEl.innerHTML = '';
  emptyEl.classList.toggle('hidden', out.length !== 0);

  for (const v of out) {
    const soonest = computeSortKey(v);
    let overallKind = 'ok';
    if (soonest < 0) overallKind = 'bad';
    else if (soonest <= 30) overallKind = 'warn';

    const holdPill = v.regoHold ? statusPill('Rego on hold', 'hold') : '';

    const title = [
      `<span class="mono">${escapeHtml(v.plate)}</span>`,
      v.nickname ? `<span>— ${escapeHtml(v.nickname)}</span>` : '',
      statusPill(overallKind === 'bad' ? 'Expired' : (overallKind === 'warn' ? 'Due soon' : 'OK'), overallKind),
      holdPill
    ].filter(Boolean).join(' ');

    const meta = `
      <div class="meta">
        <span>Owner: <b>${escapeHtml(v.owner)}</b></span>
        <span>Rego: <b>${fmt(v.regoExpiry)}</b></span>
        <span>WoF: <b>${fmt(v.wofExpiry)}</b></span>
      </div>
    `;

    const badges = `
      <div class="meta">
        ${expiryBadge(v.regoExpiry, 'Rego')}
        ${expiryBadge(v.wofExpiry, 'WoF')}
      </div>
    `;

    const notes = v.notes ? `<div class="meta">${escapeHtml(v.notes)}</div>` : '';

    const el = document.createElement('div');
    el.className = 'item';
    el.innerHTML = `
      <div class="left">
        <div class="title">${title}</div>
        ${meta}
        ${badges}
        ${notes}
      </div>
      <div class="actions">
        <button class="btn" data-copy="${escapeHtml(v.plate)}" title="Copy plate">Copy plate</button>
        <button class="btn" data-edit="${v.id}">Edit</button>
      </div>
    `;
    listEl.appendChild(el);
  }
}

// Modal handling
function openAdd() {
  dlgTitle.textContent = 'Add vehicle';
  fields.id.value = '';
  fields.owner.value = '';
  fields.plate.value = '';
  fields.nickname.value = '';
  fields.regoExpiry.value = '';
  fields.wofExpiry.value = '';
  fields.regoHold.checked = false;
  fields.notes.value = '';
  btnDelete.style.display = 'none';
  btnCopyPlate.disabled = true;
  dlg.showModal();
}

function openEdit(v) {
  dlgTitle.textContent = 'Edit vehicle';
  fields.id.value = v.id;
  fields.owner.value = v.owner || '';
  fields.plate.value = v.plate || '';
  fields.nickname.value = v.nickname || '';
  fields.regoExpiry.value = v.regoExpiry || '';
  fields.wofExpiry.value = v.wofExpiry || '';
  fields.regoHold.checked = !!v.regoHold;
  fields.notes.value = v.notes || '';
  btnDelete.style.display = '';
  btnCopyPlate.disabled = !v.plate;
  dlg.showModal();
}

async function load() {
  vehicles = await getAllVehicles();
  // Migrate older records to include regoHold
  let changed = false;
  for (const v of vehicles) {
    if (typeof v.regoHold === 'undefined') {
      v.regoHold = false;
      changed = true;
      await upsertVehicle(v);
    }
  }
  if (changed) vehicles = await getAllVehicles();
  render();
}

async function saveFromForm() {
  const id = fields.id.value || uid();
  const vehicle = {
    id,
    owner: fields.owner.value.trim(),
    plate: normPlate(fields.plate.value),
    nickname: fields.nickname.value.trim(),
    regoExpiry: fields.regoExpiry.value,
    wofExpiry: fields.wofExpiry.value,
    regoHold: !!fields.regoHold.checked,
    notes: fields.notes.value.trim(),
    updatedAt: new Date().toISOString(),
  };
  await upsertVehicle(vehicle);

  const idx = vehicles.findIndex(x => x.id === id);
  if (idx >= 0) vehicles[idx] = vehicle;
  else vehicles.push(vehicle);

  dlg.close();
  render();
}

async function removeCurrent() {
  const id = fields.id.value;
  if (!id) return;
  await deleteVehicle(id);
  vehicles = vehicles.filter(v => v.id !== id);
  dlg.close();
  render();
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 800);
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  return `${y}${m}${dd}`;
}

async function exportData() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'MCB Vehicle Status',
    vehicles: await getAllVehicles(),
  };
  downloadJson(`mcb-vehicle-status-export-${todayISO()}.json`, payload);
}

async function importData(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  const incoming = Array.isArray(data) ? data : (data.vehicles || []);
  if (!Array.isArray(incoming)) throw new Error('Invalid import file');

  const byKey = new Map(vehicles.map(v => [`${v.plate}__${v.owner}`.toLowerCase(), v]));
  for (const raw of incoming) {
    const v = {
      id: raw.id || uid(),
      owner: (raw.owner || '').trim(),
      plate: normPlate(raw.plate || ''),
      nickname: (raw.nickname || '').trim(),
      regoExpiry: raw.regoExpiry || '',
      wofExpiry: raw.wofExpiry || '',
      regoHold: !!raw.regoHold,
      notes: (raw.notes || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    const key = `${v.plate}__${v.owner}`.toLowerCase();
    const existing = byKey.get(key);
    if (existing) v.id = existing.id;

    await upsertVehicle(v);
    const idx = vehicles.findIndex(x => x.id === v.id);
    if (idx >= 0) vehicles[idx] = v;
    else vehicles.push(v);

    byKey.set(key, v);
  }
  render();
}

// Drawer
function openDrawer() {
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
}
function closeDrawer() {
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

// Events
btnAdd.addEventListener('click', openAdd);
btnClose.addEventListener('click', () => dlg.close());

btnMenu.addEventListener('click', openDrawer);
btnCloseDrawer.addEventListener('click', closeDrawer);
drawerScrim.addEventListener('click', closeDrawer);

listEl.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('button[data-edit]');
  if (editBtn) {
    const id = editBtn.getAttribute('data-edit');
    const v = vehicles.find(x => x.id === id);
    if (v) openEdit(v);
    return;
  }
  const copyBtn = e.target.closest('button[data-copy]');
  if (copyBtn) {
    const plate = copyBtn.getAttribute('data-copy') || '';
    if (plate) await copyToClipboard(plate);
    return;
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  await saveFromForm();
});

btnDelete.addEventListener('click', async () => {
  if (confirm('Delete this vehicle?')) await removeCurrent();
});

btnCopyPlate.addEventListener('click', async () => {
  const plate = normPlate(fields.plate.value);
  if (!plate) return;
  await copyToClipboard(plate);
});

btnExport.addEventListener('click', async () => {
  await exportData();
  closeDrawer();
});

fileImport.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await importData(file);
    toast('Imported');
    closeDrawer();
  } catch (err) {
    alert('Import failed: ' + (err?.message || err));
  } finally {
    fileImport.value = '';
  }
});

btnClear.addEventListener('click', async () => {
  if (!confirm('Clear ALL vehicles from this device?')) return;
  await clearAll();
  vehicles = [];
  render();
  toast('Cleared');
  closeDrawer();
});

btnRefreshApp.addEventListener('click', async () => {
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    }
    // Hard reload (keeps IndexedDB)
    location.reload();
  } catch {
    location.reload();
  }
});

// Search/filter/sort
searchEl.addEventListener('input', render);
filterEl.addEventListener('change', render);
sortEl.addEventListener('change', render);

// Service worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
}

load();
