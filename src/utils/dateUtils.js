/**
 * Hilfsfunktionen für Datums-, Kalenderwochen- und Zeitformatierung
 * in der lokalen Zeitzone mit UTC-gestützter Tagesdifferenz (sommerzeit-sicher).
 * Steuert außerdem den dynamischen 6-Monats-Planungshorizont.
 */
import { LIMITS } from '../config.js';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONTHS_FULL = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];
const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export const DateUtils = {
  /**
   * Liefert das heutige Datum im ISO-Format 'JJJJ-MM-TT'.
   * @returns {string}
   */
  getTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  /**
   * Liefert den aktuellen Monat im Format 'JJJJ-MM'.
   * @returns {string}
   */
  getCurrentMonthKey() {
    return this.getTodayISO().slice(0, 7);
  },

  /**
   * Prüft streng, ob ein String ein gültiges ISO-Kalenderdatum ('JJJJ-MM-TT') ist.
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
   * Wandelt einen Zeitstempel (z. B. TIMESTAMPTZ aus Supabase) in das lokale
   * Kalenderdatum 'JJJJ-MM-TT' um; reine Kalenderdaten bleiben unverändert.
   * @param {unknown} value
   * @returns {string|null}
   */
  toLocalDateISO(value) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (this.isValidISO(trimmed)) return trimmed;
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) return null;
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const day = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const y = value.getFullYear();
      const m = String(value.getMonth() + 1).padStart(2, '0');
      const day = String(value.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return null;
  },

  /**
   * Prüft, ob ein String ein gültiger Monatsschlüssel ('JJJJ-MM') ist.
   * @param {unknown} monthKey
   * @returns {boolean}
   */
  isValidMonthKey(monthKey) {
    if (typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) return false;
    const [, m] = monthKey.split('-').map(Number);
    return m >= 1 && m <= 12;
  },

  /**
   * Verschiebt einen Monatsschlüssel ('JJJJ-MM') um eine angegebene Anzahl Monate.
   * @param {string} baseMonthKey
   * @param {number} offsetMonths
   * @returns {string}
   */
  addMonthsKey(baseMonthKey, offsetMonths) {
    const safeBase = this.isValidMonthKey(baseMonthKey) ? baseMonthKey : this.getCurrentMonthKey();
    const [y, m] = safeBase.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m - 1) + Number(offsetMonths || 0), 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  },

  /**
   * Erzeugt den dynamischen 6-Monats-Planungshorizont ab dem Startmonat.
   * @param {string} [startMonthKey]
   * @param {number} [count=LIMITS.HORIZON_MONTHS]
   * @returns {Array<{ key: string, label: string, fullLabel: string }>}
   */
  generatePlanningMonths(startMonthKey, count = LIMITS.HORIZON_MONTHS) {
    const base = this.isValidMonthKey(startMonthKey) ? startMonthKey : this.getCurrentMonthKey();
    const result = [];
    for (let i = 0; i < count; i++) {
      const key = this.addMonthsKey(base, i);
      result.push({
        key,
        label: this.formatMonthShort(key),
        fullLabel: this.formatMonthFull(key),
      });
    }
    return result;
  },

  /**
   * Formatiert einen Monatsschlüssel '2026-12' kompakt für Tabellenköpfe als 'Dez 26'.
   * @param {string} monthKey
   * @returns {string}
   */
  formatMonthShort(monthKey) {
    if (!this.isValidMonthKey(monthKey)) return '–';
    const [y, m] = monthKey.split('-').map(Number);
    return `${MONTHS_SHORT[m - 1]} ${String(y).slice(-2)}`;
  },

  /**
   * Formatiert einen Monatsschlüssel '2026-12' als 'Dezember 2026'.
   * @param {string} monthKey
   * @returns {string}
   */
  formatMonthFull(monthKey) {
    if (!this.isValidMonthKey(monthKey)) return '–';
    const [y, m] = monthKey.split('-').map(Number);
    return `${MONTHS_FULL[m - 1]} ${y}`;
  },

  /**
   * Formatiert den 6-Monats-Zeitraum eindeutig mit vierstelliger Jahreszahl
   * (z. B. 'Dez. 2026 – Mai 2027') für die Sidebar-Anzeige.
   * @param {string} [startMonthKey]
   * @returns {string}
   */
  formatHorizonRange(startMonthKey) {
    const months = this.generatePlanningMonths(startMonthKey);
    const first = months[0]?.key;
    const last = months[months.length - 1]?.key;
    if (!first || !last) return 'Planungszeitraum 6 Mon.';

    const formatPart = (key) => {
      const [y, m] = key.split('-').map(Number);
      const shortName = MONTHS_SHORT[m - 1];
      const label = shortName === 'Mai' ? 'Mai' : `${shortName}.`;
      return `${label} ${y}`;
    };
    return `${formatPart(first)} – ${formatPart(last)}`;
  },

  /**
   * Liefert ein gültiges Datum innerhalb eines Monats (Standard: 25. des Monats).
   * @param {string} monthKey
   * @param {number} [day=25]
   * @returns {string}
   */
  dateInMonth(monthKey, day = 25) {
    const safe = this.isValidMonthKey(monthKey) ? monthKey : this.getCurrentMonthKey();
    const [y, m] = safe.split('-').map(Number);
    const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const clamped = Math.min(Math.max(1, day), maxDay);
    return `${safe}-${String(clamped).padStart(2, '0')}`;
  },

  /**
   * Berechnet die Tagesdifferenz zwischen zwei ISO-Daten über UTC (sommerzeit-sicher).
   * @param {string} fromISO
   * @param {string} toISO
   * @returns {number}
   */
  diffDays(fromISO, toISO) {
    if (!this.isValidISO(fromISO) || !this.isValidISO(toISO)) return 0;
    const [y1, m1, d1] = fromISO.split('-').map(Number);
    const [y2, m2, d2] = toISO.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  },

  /**
   * Formatiert '2026-12-04' ins deutsche Format '04.12.2026'.
   * @param {string} isoDate
   * @returns {string}
   */
  formatDE(isoDate) {
    if (!this.isValidISO(isoDate)) return '–';
    const [y, m, d] = isoDate.split('-');
    return `${d}.${m}.${y}`;
  },

  /**
   * Liefert das deutsche Wochentagskürzel ('Mo'–'So') zu einem ISO-Datum.
   * @param {string} isoDate
   * @returns {string}
   */
  formatWeekdayShort(isoDate) {
    if (!this.isValidISO(isoDate)) return '–';
    const [y, m, d] = isoDate.split('-').map(Number);
    return WEEKDAYS_SHORT[new Date(y, m - 1, d).getDay()] || '–';
  },

  /**
   * Berechnet die europäische Kalenderwoche nach ISO 8601.
   * @param {string} isoDate
   * @returns {number}
   */
  getISOWeek(isoDate) {
    if (!this.isValidISO(isoDate)) return 0;
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    return Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  },

  /**
   * Wandelt Minuten in Dezimalstunden mit deutschem Komma um (z. B. 90 -> '1,5 Std.').
   * @param {number} minutes
   * @returns {string}
   */
  formatHours(minutes) {
    const hrs = Number(minutes || 0) / 60;
    return `${hrs.toFixed(1).replace('.', ',')} Std.`;
  },

  /**
   * Wandelt Minuten lesbar in Stunden und Minuten um (z. B. 135 -> '2 Std. 15 Min.').
   * @param {number} minutes
   * @returns {string}
   */
  formatDurationHM(minutes) {
    const m = Math.max(0, Math.round(Number(minutes || 0)));
    const h = Math.floor(m / 60);
    const rest = m % 60;
    if (h === 0) return `${rest} Min.`;
    if (rest === 0) return `${h} Std.`;
    return `${h} Std. ${rest} Min.`;
  },

  /**
   * Wandelt Millisekunden in das digitale Stoppuhr-Format 'HH:MM:SS' um.
   * @param {number} ms
   * @returns {string}
   */
  formatStopwatch(ms) {
    const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  },
};