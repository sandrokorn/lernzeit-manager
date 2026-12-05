/**
 * Zentrale Sicherheits-, Validierungs- und Toast-Hilfsfunktionen (QA-04).
 * Stellt XSS-Schutz, Eingabeprüfungen und Toasts bereit; Passwort-Hashing erfolgt
 * produktiv serverseitig durch Supabase Auth (bcrypt & JWT).
 */

const TOAST_ICONS = Object.freeze({
  success: 'fa-circle-check',
  warning: 'fa-triangle-exclamation',
  error: 'fa-circle-xmark',
  info: 'fa-circle-info',
});

export const SecurityUtils = {
  /**
   * Maskiert HTML-Sonderzeichen (&, <, >, ", ') gegen Cross-Site-Scripting (XSS).
   * @param {unknown} value
   * @returns {string}
   */
  escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Prüft eine Farbe gegen eine Hex-Allowlist (#RRGGBB) gegen CSS-Injection.
   * @param {unknown} hex
   * @param {string} [fallback='#0369A1']
   * @returns {string}
   */
  sanitizeColor(hex, fallback = '#0369A1') {
    return typeof hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : fallback;
  },

  /**
   * Prüft interne IDs / UUIDs gegen eine Zeichen-Allowlist.
   * @param {unknown} id
   * @returns {string}
   */
  sanitizeId(id) {
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)) return id;
    return this.escapeHtml(id);
  },

  /**
   * Erzwingt einen begrenzten numerischen Wert.
   * @param {unknown} value
   * @param {number} fallback
   * @param {number} [min=-Infinity]
   * @param {number} [max=Infinity]
   * @returns {number}
   */
  sanitizeNumber(value, fallback, min = -Infinity, max = Infinity) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  },

  /**
   * Prüft, ob ein String ein gültiges ISO-Kalenderdatum ('JJJJ-MM-TT') ist.
   * @param {unknown} isoDate
   * @returns {boolean}
   */
  isValidISO(isoDate) {
    if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  },

  /**
   * Zentrale, durch DOMPurify geschützte HTML-Senke.
   * @param {HTMLElement|null} element
   * @param {string} html
   */
  setSafeHtml(element, html) {
    if (!element) return;
    const cleanHtml =
      window.DOMPurify && typeof window.DOMPurify.sanitize === 'function'
        ? window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
        : html;
    element.innerHTML = cleanHtml;
  },

  /**
   * Prüft eine E-Mail-Adresse auf ein plausibles Format.
   * @param {string} email
   * @returns {boolean}
   */
  isValidEmail(email) {
    return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  },

  /**
   * Prüft Mindestanforderungen an neue Passwörter (mind. 8 Zeichen, Buchstabe & Ziffer).
   * @param {string} password
   * @returns {{ valid: boolean, message: string }}
   */
  validatePasswordStrength(password) {
    if (typeof password !== 'string' || password.length < 8) {
      return { valid: false, message: 'Das Passwort muss mindestens 8 Zeichen lang sein.' };
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return { valid: false, message: 'Das Passwort muss mindestens einen Buchstaben und eine Ziffer enthalten.' };
    }
    return { valid: true, message: '' };
  },
};

/**
 * Zeigt eine XSS-freie Toast-Meldung (createElement + textContent) an.
 * @param {string} message
 * @param {'success'|'warning'|'error'|'info'} [type='success']
 */
export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const safeType = TOAST_ICONS[type] ? type : 'info';
  const toast = document.createElement('div');
  toast.className = `toast toast-${safeType}`;
  toast.setAttribute('role', safeType === 'error' ? 'alert' : 'status');

  const icon = document.createElement('i');
  icon.className = `fa-solid ${TOAST_ICONS[safeType]}`;
  icon.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.textContent = String(message ?? '');

  toast.append(icon, text);
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 260);
  }, 3400);
}