// Utilidades comunes: llamadas al proceso principal, avisos y estado compartido.
const $ = (sel) => document.querySelector(sel);
const modal = $('#modal');
const modalBody = $('#modal-body');

let accounts = [];
let globalIdentity = {};
let hasGh = true;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Iconos dibujados: los emojis salen distintos en cada sistema.
const ICONS = {
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  warn: '<path d="M12 4 2.5 20h19zM12 10v5M12 17.5v.5"/>',
  lock: '<path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  chat: '<path d="M4 5h16v11H11l-5 4v-4H4z"/>',
  box: '<path d="M4 8v11h16V8M3 4h18v4H3zM10 12h4"/>',
  up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
};
function icon(name) {
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

async function call(name, ...args) {
  const r = await window.api.call(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), isError ? 6000 : 3000);
}

// Deshabilita el botón mientras corre la acción y muestra los errores en un aviso.
async function busy(btn, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = 'Un momento…';
  try {
    return await fn();
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

function labelFor(alias) {
  return accounts.find((a) => a.alias === alias)?.label;
}
