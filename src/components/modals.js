/**
 * Zentrale Verwaltung der barrierefreien Dialoge (Modale) des Lernzeit-Managers.
 * Steuert das Modul-Modal (FA-01), das Lerneinheit-Modal (FA-03), das
 * Buchungs-Bearbeitungsmodal (FA-04), das Einstellungs-Modal (FA-02 / FA-07)
 * sowie den Promise-Bestätigungsdialog.
 */
import { LIMITS, MODULE_COLORS } from '../config.js';
import { DataService } from '../services/dataService.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';

const FORM_MODAL_IDS = ['module-modal', 'plan-item-modal', 'log-edit-modal', 'settings-modal'];

/** @type {((accepted: boolean) => void)|null} */
let activeConfirmResolve = null;

/** @type {HTMLElement|null} */
let lastFocusedElement = null;

/**
 * Kontext-Callbacks zur Entkopplung von main.js (vermeidet zirkuläre Imports).
 * @type {{
 *   getUserId: () => string|null,
 *   getUserData: () => object|null,
 *   setUserData: (data: object) => void,
 *   onPlanItemSaved: (dateISO: string) => void,
 *   onDataMutated: (opts?: { resetReadAlerts?: boolean }) => void,
 * }}
 */
let modalContext = {
  getUserId: () => null,
  getSessionEpoch: () => 0,
  isSessionActive: () => true,
  getUserData: () => null,
  setUserData: () => {},
  onPlanItemSaved: () => {},
  onDataMutated: () => {},
};


/**
 * Zeigt eine Inline-Fehlermeldung innerhalb eines Modal-Formulars an.
 * @param {HTMLElement|null} el
 * @param {string} msg
 */
function showInlineError(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

/**
 * Befüllt ein <select>-Element sicher per DOM-API ohne innerHTML.
 * @param {HTMLSelectElement} selectEl
 * @param {Array<{ id: string, title: string }>} modules
 */
function populateModuleSelect(selectEl, modules) {
  selectEl.replaceChildren();
  modules.forEach((mod) => {
    const opt = document.createElement('option');
    opt.value = mod.id;
    opt.textContent = mod.title;
    selectEl.appendChild(opt);
  });
}

/**
 * Öffnet ein Modal und merkt sich das zuvor fokussierte Element für barrierefreie Rückgabe.
 * @param {string} modalId
 */
function showModal(modalId) {
  lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.remove('hidden');
  const firstInput = modal.querySelector('input:not([type="hidden"]), select, button');
  if (firstInput instanceof HTMLElement) firstInput.focus();
}

/**
 * Schließt ein Modal und stellt den vorherigen Tastaturfokus wieder her.
 * @param {string} modalId
 */
function hideModal(modalId) {
  document.getElementById(modalId)?.classList.add('hidden');
  if (lastFocusedElement && document.contains(lastFocusedElement)) {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

/**
 * Beendet den aktiven Bestätigungsdialog sauber mit true oder false.
 * @param {boolean} accepted
 */
function settleConfirm(accepted) {
  hideModal('confirm-modal');
  const resolver = activeConfirmResolve;
  activeConfirmResolve = null;
  if (resolver) resolver(accepted);
}

/**
 * Markiert die gewählte Modulfarbe visuell und speichert sie im Hidden-Feld.
 * @param {string} hex
 */
function selectModuleColor(hex) {
  const safeHex = SecurityUtils.sanitizeColor(hex);
  const input = document.getElementById('mod-color');
  if (input) input.value = safeHex;

  document.querySelectorAll('.color-swatch').forEach((btn) => {
    const active = btn.dataset.color === safeHex;
    btn.classList.toggle('is-selected', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

/** Erzeugt die Farbauswahl im Modul-Modal sicher ohne innerHTML. */
function renderColorPicker() {
  const wrap = document.getElementById('mod-color-picker');
  if (!wrap) return;
  wrap.replaceChildren();

  MODULE_COLORS.forEach((hex) => {
    const safeHex = SecurityUtils.sanitizeColor(hex);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.color = safeHex;
    btn.className = 'color-swatch';
    btn.style.backgroundColor = safeHex;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');
    btn.setAttribute('aria-label', `Farbe ${safeHex}`);
    btn.addEventListener('click', () => selectModuleColor(safeHex));
    wrap.appendChild(btn);
  });
}

export const Modals = {
  /**
   * Bindet alle Modal-, Tastatur- und Formular-Events einmalig beim Anwendungsstart.
   * @param {typeof modalContext} context
   */
  init(context) {
    modalContext = { ...modalContext, ...context };
    renderColorPicker();

    // Schließen über X- und Abbrechen-Buttons
    document.querySelectorAll('.close-modal').forEach((btn) => {
      btn.addEventListener('click', () => hideModal(btn.dataset.close));
    });

    // Klick auf den abgedunkelten Hintergrund schließt das geöffnete Formular-Modal
    document.querySelectorAll('[data-modal-backdrop]').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) hideModal(overlay.dataset.modalBackdrop);
      });
    });

    // Bestätigungsdialog über Buttons oder Hintergrundklick schließen
    document.getElementById('confirm-ok-btn')?.addEventListener('click', () => settleConfirm(true));
    document.getElementById('confirm-cancel-btn')?.addEventListener('click', () => settleConfirm(false));
    document.getElementById('confirm-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) settleConfirm(false);
    });

    // Globaler ESC-Handler für alle Modale inkl. Bestätigungsdialog
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (activeConfirmResolve) {
        settleConfirm(false);
        return;
      }
      FORM_MODAL_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('hidden')) hideModal(id);
      });
    });

    // Komfort-Automatik: ECTS × 30 Std. bei Neuanlage eines Moduls vorschlagen
    document.getElementById('mod-ects')?.addEventListener('input', (e) => {
      const ects = parseInt(e.target.value, 10);
      if (!Number.isNaN(ects) && ects > 0 && !document.getElementById('mod-id').value) {
        document.getElementById('mod-workload').value = String(ects * 30);
      }
    });

    // Schnellwahl-Chips für den Inaktivitäts-Schwellwert im Einstellungsmodal
    document.querySelectorAll('.thresh-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById('set-threshold');
        if (input) input.value = btn.dataset.thresh;
      });
    });

    this._bindFormSubmits();
  },

  /**
   * Öffnet das Modul-Modal (FA-01) leer für ein neues Ziel oder vorbefüllt zum Bearbeiten.
   * @param {string|null} [modId=null]
   */
  openModuleModal(modId = null) {
    const userData = modalContext.getUserData();
    if (!userData) return;

    document.getElementById('module-form-error')?.classList.add('hidden');
    const mod = modId ? userData.modules.find((m) => m.id === modId) : null;
    const months = DateUtils.generatePlanningMonths(userData.settings.planningStartMonth);
    const defaultDue = DateUtils.dateInMonth(months[Math.min(2, months.length - 1)].key, 25);

    document.getElementById('module-modal-title').textContent = mod
      ? 'Lernziel bearbeiten'
      : 'Neues 6-Monats-Lernziel anlegen';
    document.getElementById('mod-id').value = mod ? mod.id : '';
    document.getElementById('mod-title').value = mod ? mod.title : '';
    document.getElementById('mod-code').value = mod ? mod.code : '';
    document.getElementById('mod-exam-type').value = mod ? mod.examType : 'Klausur';
    document.getElementById('mod-due-date').value = mod ? mod.dueDate : defaultDue;
    document.getElementById('mod-ects').value = String(mod ? mod.ects : 5);
    document.getElementById('mod-workload').value = String(mod ? mod.targetHours : 150);
    document.getElementById('mod-status').value = mod ? mod.status : 'open';
    selectModuleColor(mod ? mod.color : MODULE_COLORS[userData.modules.length % MODULE_COLORS.length]);

    showModal('module-modal');
  },

  /**
   * Öffnet das Lerneinheit-/Zwischenziel-Modal (FA-03 / FA-05).
   * Leitet automatisch zur Modulanlage weiter, falls noch kein Modul existiert.
   * @param {string|null} [itemId=null]
   * @param {boolean} [forceMilestone=false]
   */
  openPlanItemModal(itemId = null, forceMilestone = false) {
    const userData = modalContext.getUserData();
    if (!userData) return;

    if (!userData.modules.length) {
      showToast('Bitte legen Sie zuerst mindestens ein Studienmodul an.', 'warning');
      this.openModuleModal();
      return;
    }

    document.getElementById('plan-form-error')?.classList.add('hidden');
    const item = itemId ? userData.planItems.find((p) => p.id === itemId) : null;
    const modSel = document.getElementById('plan-module-id');
    populateModuleSelect(modSel, userData.modules);

    document.getElementById('plan-modal-title').textContent = item
      ? 'Lerneinheit bearbeiten / umplanen'
      : 'Neue Lerneinheit planen';
    document.getElementById('plan-id').value = item ? item.id : '';
    modSel.value = item ? item.moduleId : userData.modules[0].id;
    document.getElementById('plan-title').value = item ? item.title : '';
    document.getElementById('plan-date').value = item ? item.date : DateUtils.getTodayISO();
    document.getElementById('plan-minutes').value = String(item ? item.plannedMinutes : 90);
    document.getElementById('plan-is-milestone').checked = item ? Boolean(item.isMilestone) : forceMilestone;

    showModal('plan-item-modal');
  },

  /**
   * Öffnet das Bearbeitungsmodal für einen bestehenden Lern-Log-Eintrag (FA-04).
   * Sperrt zukünftige Buchungstage direkt im Datumsfeld.
   * @param {string} logId
   */
  openLogEditModal(logId) {
    const userData = modalContext.getUserData();
    if (!userData) return;

    const log = userData.studyLogs.find((l) => l.id === logId);
    if (!log) return;

    document.getElementById('edit-log-error')?.classList.add('hidden');
    const modSel = document.getElementById('edit-log-module');
    populateModuleSelect(modSel, userData.modules);

    const dateInput = document.getElementById('edit-log-date');
    dateInput.max = DateUtils.getTodayISO();

    document.getElementById('edit-log-id').value = log.id;
    modSel.value = log.moduleId;
    dateInput.value = log.date;
    document.getElementById('edit-log-minutes').value = String(log.minutes);
    document.getElementById('edit-log-note').value = log.note || '';

    showModal('log-edit-modal');
  },

  /** Öffnet das Einstellungsmodal für Monatskapazität und Inaktivitäts-Schwellwert. */
  openSettingsModal() {
    const userData = modalContext.getUserData();
    if (!userData) return;

    document.getElementById('settings-error')?.classList.add('hidden');
    document.getElementById('set-capacity').value = String(userData.settings.monthlyCapacityHours);
    document.getElementById('set-threshold').value = String(userData.settings.inactivityThresholdDays);
    showModal('settings-modal');
  },

  /**
   * Promise-basierter Bestätigungsdialog als barrierefreier Ersatz für window.confirm().
   * @param {string} title
   * @param {string} message
   * @param {string} [confirmLabel='Bestätigen']
   * @returns {Promise<boolean>}
   */
  confirm(title, message, confirmLabel = 'Bestätigen') {
    if (activeConfirmResolve) settleConfirm(false);
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    document.getElementById('confirm-ok-btn').textContent = confirmLabel;
    showModal('confirm-modal');
    return new Promise((resolve) => {
      activeConfirmResolve = resolve;
    });
  },

  /**
   * Registriert die Submit-Handler aller vier Formular-Modale gegen den Supabase-DataService.
   * @private
   */
    _bindFormSubmits() {
    // 1. Studienmodul anlegen oder bearbeiten (FA-01)
    document.getElementById('module-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = modalContext.getUserId();
      const userData = modalContext.getUserData();
      if (!userId || !userData) return;

      const errEl = document.getElementById('module-form-error');
      errEl.classList.add('hidden');

      const id = document.getElementById('mod-id').value;
      const title = document.getElementById('mod-title').value.trim();
      const code = document.getElementById('mod-code').value.trim().toUpperCase();
      const examType = document.getElementById('mod-exam-type').value;
      const dueDate = document.getElementById('mod-due-date').value;
      const ects = parseInt(document.getElementById('mod-ects').value, 10);
      const targetHours = parseInt(document.getElementById('mod-workload').value, 10);
      const status = document.getElementById('mod-status').value;
      const color = SecurityUtils.sanitizeColor(document.getElementById('mod-color').value);

      if (title.length < 2) {
        return showInlineError(errEl, 'Bitte geben Sie eine Modulbezeichnung (mind. 2 Zeichen) an.');
      }
      if (!DateUtils.isValidISO(dueDate)) {
        return showInlineError(errEl, 'Bitte wählen Sie einen gültigen Zieltermin.');
      }
      if (Number.isNaN(ects) || ects < LIMITS.MIN_ECTS || ects > LIMITS.MAX_ECTS) {
        return showInlineError(errEl, `ECTS muss zwischen ${LIMITS.MIN_ECTS} und ${LIMITS.MAX_ECTS} liegen.`);
      }
      if (Number.isNaN(targetHours) || targetHours < LIMITS.MIN_WORKLOAD || targetHours > LIMITS.MAX_WORKLOAD) {
        return showInlineError(
          errEl,
          `Der Ziel-Workload muss zwischen ${LIMITS.MIN_WORKLOAD} und ${LIMITS.MAX_WORKLOAD} Stunden liegen.`
        );
      }

      const epoch = modalContext.getSessionEpoch();
      const existingMod = id ? userData.modules.find((m) => m.id === id) : null;
      const submitBtn = e.target.querySelector('button[type="submit"]');

      try {
        if (submitBtn) submitBtn.disabled = true;
        const updated = await DataService.saveModule(userId, {
          id,
          title,
          code,
          examType,
          dueDate,
          ects,
          targetHours,
          status,
          color,
          existingCompletedAt: existingMod?.completedAt || null,
        });
        if (!modalContext.isSessionActive(epoch, userId)) return;
        modalContext.setUserData(updated);
        hideModal('module-modal');
        modalContext.onDataMutated();
        showToast(id ? 'Studienmodul aktualisiert.' : 'Neues 6-Monats-Lernziel angelegt!', 'success');
      } catch (err) {
        if (!modalContext.isSessionActive(epoch, userId)) return;
        showInlineError(errEl, err.message || 'Studienmodul konnte nicht gespeichert werden.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // 2. Geplante Lerneinheit / Zwischenziel speichern (FA-03 / FA-05)
    document.getElementById('plan-item-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = modalContext.getUserId();
      if (!userId) return;

      const errEl = document.getElementById('plan-form-error');
      errEl.classList.add('hidden');

      const id = document.getElementById('plan-id').value;
      const moduleId = document.getElementById('plan-module-id').value;
      const title = document.getElementById('plan-title').value.trim();
      const date = document.getElementById('plan-date').value;
      const plannedMinutes = parseInt(document.getElementById('plan-minutes').value, 10);
      const isMilestone = document.getElementById('plan-is-milestone').checked;

      if (!moduleId) return showInlineError(errEl, 'Bitte wählen Sie ein Studienmodul.');
      if (title.length < 2) {
        return showInlineError(errEl, 'Bitte geben Sie eine Bezeichnung (mind. 2 Zeichen) an.');
      }
      if (!DateUtils.isValidISO(date)) return showInlineError(errEl, 'Bitte wählen Sie ein gültiges Datum.');
      if (
        Number.isNaN(plannedMinutes) ||
        plannedMinutes < LIMITS.MIN_PLAN_MINUTES ||
        plannedMinutes > LIMITS.MAX_PLAN_MINUTES
      ) {
        return showInlineError(
          errEl,
          `Die geplante Dauer muss zwischen ${LIMITS.MIN_PLAN_MINUTES} und ${LIMITS.MAX_PLAN_MINUTES} Minuten liegen.`
        );
      }

      const epoch = modalContext.getSessionEpoch();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      try {
        if (submitBtn) submitBtn.disabled = true;
        const updated = await DataService.savePlanItem(userId, {
          id,
          moduleId,
          title,
          date,
          plannedMinutes,
          isMilestone,
        });
        if (!modalContext.isSessionActive(epoch, userId)) return;
        modalContext.setUserData(updated);
        modalContext.onPlanItemSaved(date);
        hideModal('plan-item-modal');
        modalContext.onDataMutated();
        showToast(id ? 'Lerneinheit aktualisiert.' : 'Lerneinheit geplant!', 'success');
      } catch (err) {
        if (!modalContext.isSessionActive(epoch, userId)) return;
        showInlineError(errEl, err.message || 'Lerneinheit konnte nicht gespeichert werden.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // 3. Gebuchte Lernzeit bearbeiten (FA-04) inkl. Zukunftsdaten-Sperre
    document.getElementById('log-edit-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = modalContext.getUserId();
      if (!userId) return;

      const errEl = document.getElementById('edit-log-error');
      errEl.classList.add('hidden');

      const id = document.getElementById('edit-log-id').value;
      const moduleId = document.getElementById('edit-log-module').value;
      const date = document.getElementById('edit-log-date').value;
      const minutesInput = document.getElementById('edit-log-minutes');
      const rawMin = minutesInput.value.trim();
      const parsedMin = rawMin === '' ? Number.NaN : Number(rawMin.replace(',', '.'));
      const minutes = Number.isFinite(parsedMin) ? Math.trunc(parsedMin) : Number.NaN;
      const note = document.getElementById('edit-log-note').value.trim();
      const today = DateUtils.getTodayISO();

      if (!DateUtils.isValidISO(date)) {
        return showInlineError(errEl, 'Bitte geben Sie ein gültiges Datum an.');
      }
      if (date > today) {
        return showInlineError(errEl, 'Lernzeiten können nicht für zukünftige Tage gebucht werden.');
      }
      if (Number.isNaN(minutes) || minutes < LIMITS.MIN_LOG_MINUTES || minutes > LIMITS.MAX_LOG_MINUTES) {
        return showInlineError(
          errEl,
          `Die Dauer muss zwischen ${LIMITS.MIN_LOG_MINUTES} und ${LIMITS.MAX_LOG_MINUTES} Minuten liegen.`
        );
      }
      minutesInput.value = String(minutes);

      const epoch = modalContext.getSessionEpoch();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      try {
        if (submitBtn) submitBtn.disabled = true;
        const updated = await DataService.updateStudyLog(userId, id, {
          moduleId,
          date,
          minutes,
          note,
        });
        if (!modalContext.isSessionActive(epoch, userId)) return;
        modalContext.setUserData(updated);
        hideModal('log-edit-modal');
        modalContext.onDataMutated();
        showToast('Lernzeit-Buchung aktualisiert.', 'success');
      } catch (err) {
        if (!modalContext.isSessionActive(epoch, userId)) return;
        showInlineError(errEl, err.message || 'Lernzeit-Buchung konnte nicht aktualisiert werden.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // 4. Monatskapazität & Inaktivitäts-Schwellwert speichern (FA-02 & FA-07)
    document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = modalContext.getUserId();
      if (!userId) return;

      const errEl = document.getElementById('settings-error');
      errEl.classList.add('hidden');

      const cap = parseInt(document.getElementById('set-capacity').value, 10);
      const thresh = parseInt(document.getElementById('set-threshold').value, 10);

      if (Number.isNaN(cap) || cap < LIMITS.MIN_CAPACITY || cap > LIMITS.MAX_CAPACITY) {
        return showInlineError(
          errEl,
          `Monatskapazität muss zwischen ${LIMITS.MIN_CAPACITY} und ${LIMITS.MAX_CAPACITY} Std. liegen.`
        );
      }
      if (Number.isNaN(thresh) || thresh < LIMITS.MIN_THRESHOLD || thresh > LIMITS.MAX_THRESHOLD) {
        return showInlineError(
          errEl,
          `Schwellwert muss zwischen ${LIMITS.MIN_THRESHOLD} und ${LIMITS.MAX_THRESHOLD} Tagen liegen.`
        );
      }

      const epoch = modalContext.getSessionEpoch();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      try {
        if (submitBtn) submitBtn.disabled = true;
        const updated = await DataService.updateSettings(userId, {
          monthlyCapacityHours: cap,
          inactivityThresholdDays: thresh,
        });
        if (!modalContext.isSessionActive(epoch, userId)) return;
        modalContext.setUserData(updated);
        hideModal('settings-modal');
        modalContext.onDataMutated({ resetReadAlerts: true });
        showToast('Einstellungen gespeichert.', 'success');
      } catch (err) {
        if (!modalContext.isSessionActive(epoch, userId)) return;
        showInlineError(errEl, err.message || 'Einstellungen konnten nicht gespeichert werden.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  },
};
