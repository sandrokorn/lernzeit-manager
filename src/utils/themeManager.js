/**
 * Steuert den Hell- und Dunkelmodus ("Ozean") über das Observer-Pattern.
 * Speichert die Nutzerpräferenz lokal im Browser und benachrichtigt
 * abonnierte Komponenten (z. B. Diagramme) automatisch bei einem Wechsel.
 */

import { APP_CONFIG } from '../config.js';

const themeListeners = new Set();

function readThemeStorage() {
  try {
    return window.localStorage.getItem(APP_CONFIG.THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeThemeStorage(mode) {
  try {
    window.localStorage.setItem(APP_CONFIG.THEME_STORAGE_KEY, mode);
  } catch {
    // Zugriff auf localStorage kann im privaten Modus blockiert sein.
  }
}

export const ThemeManager = {
  /**
   * Liefert den aktuell aktiven Modus ('dark' oder 'light').
   * @returns {'light'|'dark'}
   */
  getMode() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  },

  /**
   * Liest den berechneten Wert einer CSS-Variable (z. B. '--primary') aus dem Dokument.
   * @param {string} varName
   * @returns {string}
   */
  getToken(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  },

  /** Initialisiert das gespeicherte Theme und synchronisiert die Toggle-Icons. */
  init() {
    const saved = readThemeStorage();
    this.apply(saved === 'dark' ? 'dark' : 'light', false);
  },

  /**
   * Wendet 'light' oder 'dark' auf <html> an und benachrichtigt alle Subscriber.
   * @param {'light'|'dark'} mode
   * @param {boolean} [persist=true]
   */
  apply(mode, persist = true) {
    if (mode === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (persist) {
      writeThemeStorage(mode);
    }
    this.syncIcons();
    themeListeners.forEach((fn) => fn(mode));
  },

  /**
   * Schaltet zwischen Light und Dark Mode um.
   * @returns {'light'|'dark'}
   */
  toggle() {
    const next = this.getMode() === 'dark' ? 'light' : 'dark';
    this.apply(next, true);
    return next;
  },

  /** Synchronisiert alle Mond-/Sonnen-Icons in Login-View und Topbar. */
  syncIcons() {
    const isDark = this.getMode() === 'dark';
    document.querySelectorAll('.theme-toggle-icon').forEach((icon) => {
      icon.className = isDark
        ? 'theme-toggle-icon fa-solid fa-sun text-accent'
        : 'theme-toggle-icon fa-solid fa-moon text-accent';
    });
  },

  /**
   * Registriert einen Listener für Theme-Wechsel.
   * @param {(mode: 'light'|'dark') => void} fn
   * @returns {() => void}
   */
  subscribe(fn) {
    themeListeners.add(fn);
    return () => themeListeners.delete(fn);
  },
};