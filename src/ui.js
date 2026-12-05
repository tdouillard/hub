/* Small DOM helpers shared by the hub and the consent page. */

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const emailOk = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim());

/* Two letters for the avatar: "thomas.douillard@…" -> "TD". */
export function initials(email) {
  const local = (String(email || '').split('@')[0] || '?').replace(/[^a-zA-Z.\-_ ]/g, '');
  const parts = local.split(/[.\-_ ]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
}

/* Shows or hides a field error next to an input and sets aria-invalid. */
export function setFieldError(input, errorEl, bad) {
  input.setAttribute('aria-invalid', String(bad));
  errorEl.hidden = !bad;
}

let toastTimer = 0;
/* Polite status message at the bottom of the page (role=status lives in the markup). */
export function toast(message, { root = document } = {}) {
  const el = root.querySelector('#toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}
