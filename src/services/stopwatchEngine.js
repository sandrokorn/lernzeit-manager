/**
 * Reload- und Re-Login-feste Live-Stoppuhr (FA-04 & QA-03).
 * Berechnet die verstrichene Zeit über einen Zeitstempel (Date.now()) und
 * synchronisiert Start, Pause, Notizen und Reset serialisiert mit
 * public.active_timers in Supabase, sodass weder Race Conditions beim Verwerfen
 * noch Datenverluste nach Browser-Reload oder Neuanmeldung entstehen.
 */
import { DataService } from './dataService.js';

/**
 * Erzeugt einen sauberen Ausgangszustand für die Stoppuhr.
 * @returns {{
 *   isRunning: boolean,
 *   startTime: number|null,
 *   accumulatedMs: number,
 *   moduleId: string,
 *   planItemId: string,
 *   note: string,
 * }}
 */
function createDefaultState() {
  return {
    isRunning: false,
    startTime: null,
    accumulatedMs: 0,
    moduleId: '',
    planItemId: '',
    note: '',
  };
}

export const StopwatchEngine = {
  /** @type {string|null} */
  userId: null,

  /** Generation-Zähler gegen verspätete active_timers-Antworten nach Kontowechsel/Verwerfen. */
  loadEpoch: 0,

  /** Monoton steigende Schreibversion zur Verwerfung überholter Speicheraufträge. */
  syncVersion: 0,

  /** Serialisierte Warteschlange für saveActiveTimer- und clearActiveTimer-Aufträge. */
  _syncQueue: Promise.resolve(),

  /** @type {ReturnType<typeof createDefaultState>} */
  state: createDefaultState(),

  /** @type {number|null} */
  intervalId: null,

  /** @type {number|null} */
  persistTimeoutId: null,

  /** @type {Set<(state: object, elapsedMs: number) => void>} */
  listeners: new Set(),

  /**
   * Reiht eine asynchrone Server-Synchronisation streng sequenziell ein,
   * damit ältere Speicheraufträge ein nachfolgendes Verwerfen nie überholen können.
   * @private
   * @param {() => Promise<void>} task
   * @returns {Promise<void>}
   */
  _enqueueSync(task) {
    const run = this._syncQueue.then(task, task);
    this._syncQueue = run.catch(() => {});
    return run;
  },

  /**
   * Lädt beim Login oder nach einem Demo-Reset einen ggf. aktiven Timer aus Supabase.
   * Verspätete Antworten vorheriger Konten werden über loadEpoch verworfen (PR2-T02).
   * @param {string} userId
   * @returns {Promise<void>}
   */
  async load(userId) {
    this.loadEpoch += 1;
    this.syncVersion += 1;
    const epoch = this.loadEpoch;
    this.userId = userId;
    this.stopTick();
    this._clearPendingPersist();

    try {
      const saved = await DataService.getActiveTimer(userId);
      if (epoch !== this.loadEpoch || this.userId !== userId) return;
      this.state = saved ? { ...createDefaultState(), ...saved } : createDefaultState();
    } catch (err) {
      if (epoch !== this.loadEpoch || this.userId !== userId) return;
      console.warn('Aktiver Timer konnte nicht geladen werden – Start mit leerem Zustand:', err);
      this.state = createDefaultState();
    }

    if (this.state.isRunning && this.state.startTime) {
      this.startTick();
    }
    this.notify();
  },

  /** Stoppt das UI-Intervall beim Abmelden und invalidiert laufende Aufträge. */
  detach() {
    this.loadEpoch += 1;
    this.syncVersion += 1;
    this.stopTick();
    this._clearPendingPersist();
    this.userId = null;
    this.state = createDefaultState();
    this.notify();
  },

  /**
   * Berechnet die insgesamt verstrichene Lernzeit in Millisekunden (max. 24 Std.).
   * @returns {number}
   */
  getElapsedMs() {
    let total = this.state.accumulatedMs;
    if (this.state.isRunning && this.state.startTime) {
      total += Math.max(0, Date.now() - this.state.startTime);
    }
    return Math.min(86400000, total);
  },

  /**
   * Prüft, ob aktuell eine Messung läuft oder pausiert wurde.
   * @returns {boolean}
   */
  hasActiveSession() {
    return this.state.isRunning || this.state.accumulatedMs > 0;
  },

  /**
   * Aktualisiert Modul-, Zwischenziel-Zuordnung oder Fokus-Notiz.
   * Bei laufender oder pausierter Sitzung wird die Änderung direkt (bzw. debounced) gesichert.
   * @param {{ moduleId?: string, planItemId?: string, note?: string }} meta
   * @param {{ debounce?: boolean }} [options]
   */
  setMeta({ moduleId, planItemId, note }, options = {}) {
    if (moduleId !== undefined) this.state.moduleId = moduleId;
    if (planItemId !== undefined) this.state.planItemId = planItemId;
    if (note !== undefined) this.state.note = String(note).slice(0, 200);

    if (this.hasActiveSession()) {
      if (options.debounce) {
        this._schedulePersist();
      } else {
        this.persist();
      }
    }
    this.notify();
  },

  /**
   * Startet die Stoppuhr oder setzt eine pausierte Messung fort.
   * @param {string|null} [moduleId=null]
   * @param {string|null} [planItemId=null]
   */
  start(moduleId = null, planItemId = null) {
    if (moduleId !== null) this.state.moduleId = moduleId;
    if (planItemId !== null) this.state.planItemId = planItemId;

    if (!this.state.isRunning) {
      this.state.startTime = Date.now();
      this.state.isRunning = true;
      this.startTick();
    }
    this.notify();
    this.persist();
  },

  /** Pausiert die laufende Messung verlustfrei und sichert den Zwischenstand in Supabase. */
  pause() {
    if (!this.state.isRunning) return;
    this.state.accumulatedMs = this.getElapsedMs();
    this.state.startTime = null;
    this.state.isRunning = false;
    this.stopTick();
    this.notify();
    this.persist();
  },

  /**
   * Verwirft die aktuelle Messung, setzt die Anzeige auf 00:00:00 zurück und
   * entfernt den Eintrag serialisiert aus public.active_timers (nach Abschluss
   * ggf. bereits laufender Speicheraufträge).
   * @returns {Promise<void>}
   */
  discard() {
    this.loadEpoch += 1;
    this.syncVersion += 1;
    this.stopTick();
    this._clearPendingPersist();
    const uid = this.userId;
    const epoch = this.loadEpoch;
    this.state = createDefaultState();
    this.notify();

    if (!uid) return Promise.resolve();

    return this._enqueueSync(async () => {
      if (this.userId !== uid || epoch !== this.loadEpoch || this.hasActiveSession()) {
        return;
      }
      try {
        await DataService.clearActiveTimer(uid);
      } catch (err) {
        console.warn('Aktiver Timer konnte serverseitig nicht entfernt werden:', err);
      }
    });
  },

  /**
   * Prüft nach Änderungen an Modulen oder Lerneinheiten, ob das im Timer gewählte
   * Modul (und ein optionales Zwischenziel) noch existieren.
   * @param {Array<{ id: string }>} currentModules
   * @param {Array<{ id: string, moduleId: string }>|null} [currentPlanItems=null]
   * @returns {boolean} true, falls eine aktive Messung wegen eines gelöschten Moduls beendet wurde.
   */
  syncWithModules(currentModules, currentPlanItems = null) {
    const modules = currentModules || [];
    const hasModule = Boolean(this.state.moduleId) && modules.some((m) => m.id === this.state.moduleId);

    if ((this.state.moduleId || this.hasActiveSession()) && !hasModule) {
      const wasActive = this.hasActiveSession();
      this.discard();
      return wasActive;
    }

    if (
      this.state.planItemId &&
      Array.isArray(currentPlanItems) &&
      !currentPlanItems.some(
        (p) => p.id === this.state.planItemId && p.moduleId === this.state.moduleId
      )
    ) {
      this.state.planItemId = '';
      if (this.hasActiveSession()) {
        this.persist();
      }
      this.notify();
    }

    return false;
  },

  /**
   * Schreibt den aktuellen Timer-Zustand serialisiert in Supabase (public.active_timers).
   * Wurde der Auftrag vor dem Versand durch einen neueren Zustand oder discard() überholt,
   * wird er verworfen.
   * @returns {Promise<void>}
   */
  persist() {
    this._clearPendingPersist();
    const uid = this.userId;
    if (!uid) return Promise.resolve();

    const epoch = this.loadEpoch;
    const version = ++this.syncVersion;
    const snapshot = { ...this.state };

    return this._enqueueSync(async () => {
      if (epoch !== this.loadEpoch || version !== this.syncVersion || this.userId !== uid) {
        return;
      }
      try {
        await DataService.saveActiveTimer(uid, snapshot);
      } catch (err) {
        if (epoch !== this.loadEpoch || this.userId !== uid) return;
        console.warn('Stoppuhr-Zustand konnte nicht in Supabase gespeichert werden:', err);
      }
    });
  },

  /** @private Verzögert das Speichern beim Tippen der Fokus-Notiz um 500 ms. */
  _schedulePersist() {
    this._clearPendingPersist();
    this.persistTimeoutId = window.setTimeout(() => {
      this.persist();
    }, 500);
  },

  /** @private */
  _clearPendingPersist() {
    if (this.persistTimeoutId !== null) {
      window.clearTimeout(this.persistTimeoutId);
      this.persistTimeoutId = null;
    }
  },

  /** Startet den 250-ms-UI-Takt für eine flüssige Sekundenanzeige. */
  startTick() {
    this.stopTick();
    this.intervalId = window.setInterval(() => this.notify(), 250);
  },

  /** Stoppt das UI-Taktintervall. */
  stopTick() {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  },

  /**
   * Abonniert laufende Status- und Zeit-Updates (z. B. Topbar-Mini-Timer & View 4).
   * @param {(state: object, elapsedMs: number) => void} fn
   * @returns {() => void} Funktion zum Abmelden des Listeners.
   */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },

  /** Informiert alle registrierten UI-Komponenten über den aktuellen Timer-Stand. */
  notify() {
    const elapsedMs = this.getElapsedMs();
    this.listeners.forEach((fn) => fn(this.state, elapsedMs));
  },
};
