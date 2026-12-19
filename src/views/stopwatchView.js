/**
 * Ansicht 4: Reload-feste Live-Stoppuhr, manuelle Nachbuchung & Lern-Log (FA-04).
 * Bindet die Live-Anzeige an den Observer der StopwatchEngine, filtert offene
 * Zwischenziele im Nachbuchungsformular passend zum gewählten Modul und speichert
 * alle Buchungen direkt in Supabase (public.study_sessions).
 */
import { LIMITS } from '../config.js';
import { DataService } from '../services/dataService.js';
import { StopwatchEngine } from '../services/stopwatchEngine.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';
import { Modals } from '../components/modals.js';

/**
 * Befüllt das Zwischenziel-Dropdown im Nachbuchungsformular mit offenen
 * Lerneinheiten des ausgewählten Moduls (ohne innerHTML).
 * @param {HTMLSelectElement|null} selectEl
 * @param {Array<object>} planItems
 * @param {string} moduleId
 */
function populateManualPlanSelect(selectEl, planItems, moduleId) {
  if (!selectEl) return;
  selectEl.replaceChildren();

  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '– Ohne Zuordnung –';
  selectEl.appendChild(noneOpt);

  (planItems || [])
    .filter((p) => p.moduleId === moduleId && p.status !== 'done')
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = `${item.title} (${DateUtils.formatDE(item.date)})`;
      selectEl.appendChild(opt);
    });
}

/**
 * Synchronisiert die große Stoppuhr-Anzeige und die Steuerbuttons im Live-Tab,
 * sofern Ansicht 4 aktuell geöffnet ist.
 * @param {object} swState
 * @param {number} elapsedMs
 */
export function syncStopwatchDisplay(swState, elapsedMs) {
  const displayEl = document.getElementById('sw-main-display');
  if (!displayEl) return;

  displayEl.textContent = DateUtils.formatStopwatch(elapsedMs);
  const startBtn = document.getElementById('sw-btn-start');
  const startLabel = document.getElementById('sw-btn-start-label');
  const pauseBtn = document.getElementById('sw-btn-pause');
  const bookBtn = document.getElementById('sw-btn-book');
  const discardBtn = document.getElementById('sw-btn-discard');
  const statusPill = document.getElementById('sw-status-pill');
  const statusDot = document.getElementById('sw-status-dot');
  const statusText = document.getElementById('sw-status-text');

  if (swState.isRunning) {
    startBtn?.classList.add('hidden');
    pauseBtn?.classList.remove('hidden');
    bookBtn?.classList.remove('hidden');
    discardBtn?.classList.remove('hidden');
    displayEl.classList.add('is-active');
    statusPill?.classList.add('is-active');
    if (statusDot) {
      statusDot.className = 'dot dot-sm dot-pulse';
      statusDot.style.background = 'var(--accent)';
    }
    if (statusText) statusText.textContent = 'Messung läuft – Fokusmodus aktiv';
  } else if (swState.accumulatedMs > 0) {
    startBtn?.classList.remove('hidden');
    if (startLabel) startLabel.textContent = 'Fortsetzen';
    pauseBtn?.classList.add('hidden');
    bookBtn?.classList.remove('hidden');
    discardBtn?.classList.remove('hidden');
    displayEl.classList.add('is-active');
    statusPill?.classList.add('is-active');
    if (statusDot) {
      statusDot.className = 'dot dot-sm';
      statusDot.style.background = 'var(--accent)';
    }
    if (statusText) statusText.textContent = 'Pausiert – jederzeit fortsetzbar oder buchbar';
  } else {
    startBtn?.classList.remove('hidden');
    if (startLabel) startLabel.textContent = 'Starten';
    pauseBtn?.classList.add('hidden');
    bookBtn?.classList.add('hidden');
    discardBtn?.classList.add('hidden');
    displayEl.classList.remove('is-active');
    statusPill?.classList.remove('is-active');
    if (statusDot) {
      statusDot.className = 'dot dot-sm';
      statusDot.style.background = 'var(--text-muted)';
    }
    if (statusText) statusText.textContent = 'Bereit für Fokus-Sitzung';
  }
}

/**
 * Rendert die Stoppuhr-, Nachbuchungs- und Lern-Log-Ansicht in den Hauptcontainer.
 * @param {HTMLElement} container
 * @param {{ session: object, userData: object, stopwatchTab: string, historyModuleFilter: string }} appState
 * @param {{ rerender: () => void, onDataChanged: () => void }} actions
 */
export function renderStopwatchView(container, appState, actions) {
  const userId = appState.session?.user?.id;
  const { modules, planItems, studyLogs } = appState.userData;
  const sw = StopwatchEngine.state;
  const selectedModId = modules.some((m) => m.id === sw.moduleId) ? sw.moduleId : (modules[0]?.id || '');
  const modPlanItems = planItems.filter((p) => p.moduleId === selectedModId && (p.status !== 'done' || p.id === sw.planItemId));
  const today = DateUtils.getTodayISO();

  const filteredLogs = studyLogs
    .filter((l) => appState.historyModuleFilter === 'all' || l.moduleId === appState.historyModuleFilter)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));

  const historyTotalMins = filteredLogs.reduce((sum, l) => sum + Number(l.minutes || 0), 0);

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="segmented segmented-surface" style="align-self:flex-start;">
      <button type="button" data-sw-tab="live" class="sw-tab-btn segmented-btn ${appState.stopwatchTab === 'live' ? 'is-active-primary' : ''}">
        <i class="fa-solid fa-stopwatch" aria-hidden="true"></i> Live-Stoppuhr
      </button>
      <button type="button" data-sw-tab="manual" class="sw-tab-btn segmented-btn ${appState.stopwatchTab === 'manual' ? 'is-active-primary' : ''}">
        <i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Nachträgliche Buchung
      </button>
      <button type="button" data-sw-tab="history" class="sw-tab-btn segmented-btn ${appState.stopwatchTab === 'history' ? 'is-active-primary' : ''}">
        <i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Lern-Log (${studyLogs.length})
      </button>
    </div>

    <!-- TAB A: LIVE-STOPPUHR -->
    <div class="${appState.stopwatchTab === 'live' ? '' : 'hidden'} grid-stopwatch">
      <div class="card sw-stage">
        <div id="sw-status-pill" class="sw-status-pill">
          <span id="sw-status-dot" class="dot dot-sm" style="background:var(--text-muted);"></span>
          <span id="sw-status-text">Bereit für Fokus-Sitzung</span>
        </div>

        <div id="sw-main-display" class="sw-display tabular-nums">
          ${DateUtils.formatStopwatch(StopwatchEngine.getElapsedMs())}
        </div>
        <p class="section-subtitle" style="margin-top:0.75rem;">
          <i class="fa-solid fa-shield-halved text-accent" aria-hidden="true"></i>
          Cloud-synchronisiert: Die Messung läuft auch nach F5 und Neuanmeldung exakt weiter.
        </p>

        <div class="sw-controls">
          <button type="button" id="sw-btn-start" class="btn btn-primary">
            <i class="fa-solid fa-play" style="color:var(--accent-light);" aria-hidden="true"></i>
            <span id="sw-btn-start-label">Starten</span>
          </button>
          <button type="button" id="sw-btn-pause" class="btn btn-accent hidden">
            <i class="fa-solid fa-pause" aria-hidden="true"></i>
            <span>Pausieren</span>
          </button>
          <button type="button" id="sw-btn-book" class="btn btn-primary hidden">
            <i class="fa-solid fa-floppy-disk" style="color:var(--accent-light);" aria-hidden="true"></i>
            <span>Stoppen &amp; Buchen</span>
          </button>
          <button type="button" id="sw-btn-discard" class="btn btn-secondary hidden">
            Verwerfen
          </button>
        </div>
      </div>

      <div class="card card-lg form-stack">
        <h3 class="section-title">Zuordnung der Lerneinheit</h3>
        <div>
          <label for="sw-module-select" class="form-label">Studienmodul *</label>
          <select id="sw-module-select" class="form-input">
            ${
              modules.length === 0
                ? '<option value="">Bitte zuerst ein Modul anlegen</option>'
                : modules
                    .map(
                      (m) =>
                        `<option value="${SecurityUtils.sanitizeId(m.id)}" ${m.id === selectedModId ? 'selected' : ''}>${SecurityUtils.escapeHtml(m.title)}</option>`
                    )
                    .join('')
            }
          </select>
        </div>
        <div>
          <label for="sw-plan-select" class="form-label">Zwischenziel / Lernblock (optional)</label>
          <select id="sw-plan-select" class="form-input">
            <option value="">– Ohne direkte Zuordnung –</option>
            ${modPlanItems
              .map(
                (p) =>
                  `<option value="${SecurityUtils.sanitizeId(p.id)}" ${p.id === sw.planItemId ? 'selected' : ''}>${SecurityUtils.escapeHtml(p.title)} (${DateUtils.formatDE(p.date)})${p.status === 'done' ? ' · erledigt' : ''}</option>`
              )
              .join('')}

          </select>
        </div>
        <div>
          <label for="sw-note-input" class="form-label">Fokus-Notiz (optional)</label>
          <textarea id="sw-note-input" rows="3" maxlength="200" class="form-input" placeholder="z. B. Kapitel 4 zusammengefasst, Übungsaufgaben gelöst...">${SecurityUtils.escapeHtml(sw.note || '')}</textarea>
        </div>
        <label class="form-check-box" for="sw-mark-plan-done">
          <input type="checkbox" id="sw-mark-plan-done">
          <span>Zugeordnetes Zwischenziel beim Buchen direkt abhaken</span>
        </label>
      </div>
    </div>

    <!-- TAB B: NACHTRÄGLICHE BUCHUNG -->
    <div class="${appState.stopwatchTab === 'manual' ? '' : 'hidden'} card card-lg" style="max-width:42rem;">
      <h3 class="section-title">Lerneinheit nachträglich erfassen</h3>
      <p class="section-subtitle" style="margin-bottom:1.25rem;">Haben Sie offline oder ohne laufende Stoppuhr gelernt? Buchen Sie Ihre Lernzeit hier nach.</p>
      <form id="manual-log-form" class="form-stack" novalidate>
        <div class="form-grid-2">
          <div>
            <label for="man-module" class="form-label">Studienmodul *</label>
            <select id="man-module" class="form-input" required>
              ${
                modules.length === 0
                  ? '<option value="">Bitte zuerst ein Modul anlegen</option>'
                  : modules
                      .map((m) => `<option value="${SecurityUtils.sanitizeId(m.id)}">${SecurityUtils.escapeHtml(m.title)}</option>`)
                      .join('')
              }
            </select>
          </div>
          <div>
            <label for="man-plan" class="form-label">Offenes Zwischenziel (optional)</label>
            <select id="man-plan" class="form-input"></select>
          </div>
        </div>
        <div class="form-grid-2">
          <div>
            <label for="man-date" class="form-label">Datum (max. heute) *</label>
            <input type="date" id="man-date" value="${today}" max="${today}" class="form-input" required>
          </div>
          <div>
            <label for="man-minutes" class="form-label">Gelernte Dauer (Minuten) *</label>
            <input type="number" id="man-minutes" min="${LIMITS.MIN_LOG_MINUTES}" max="${LIMITS.MAX_LOG_MINUTES}" value="60" class="form-input tabular-nums" required>
          </div>
        </div>
        <div>
          <label for="man-note" class="form-label">Notiz / Lerninhalt</label>
          <input type="text" id="man-note" maxlength="200" class="form-input" placeholder="z. B. Skript Lektion 3 gelesen">
        </div>
        <p id="manual-log-error" class="form-error hidden" role="alert"></p>
        <div>
          <button type="submit" id="man-submit-btn" class="btn btn-primary btn-sm">
            <i class="fa-solid fa-check" style="color:var(--accent-light);" aria-hidden="true"></i>Lernzeit buchen
          </button>
        </div>
      </form>
    </div>

    <!-- TAB C: BUCHUNGSHISTORIE -->
    <div class="${appState.stopwatchTab === 'history' ? '' : 'hidden'} card card-flush">
      <div class="section-header" style="padding:1.25rem;border-bottom:1px solid var(--border-hairline);">
        <div>
          <h3 class="section-title">Buchungshistorie (Lern-Log)</h3>
          <p class="section-subtitle">Gesamt in Auswahl: <strong class="text-accent tabular-nums">${DateUtils.formatHours(historyTotalMins)}</strong> (${filteredLogs.length} Einträge)</p>
        </div>
        <select id="history-mod-filter" class="form-input form-input-sm">
          <option value="all">Alle Module</option>
          ${modules
            .map(
              (m) =>
                `<option value="${SecurityUtils.sanitizeId(m.id)}" ${appState.historyModuleFilter === m.id ? 'selected' : ''}>${SecurityUtils.escapeHtml(m.title)}</option>`
            )
            .join('')}
        </select>
      </div>
      <div>
        ${
          filteredLogs.length === 0
            ? '<p class="section-subtitle" style="padding:2rem;text-align:center;">Noch keine Lernzeiten gebucht.</p>'
            : filteredLogs
                .map((log) => {
                  const mod = modules.find((m) => m.id === log.moduleId);
                  const safeId = SecurityUtils.sanitizeId(log.id);
                  return `
              <div class="log-row">
                <div class="list-item-body" style="flex:1 1 16rem;">
                  <div class="filter-group">
                    <span class="dot dot-sm" style="background:${SecurityUtils.sanitizeColor(mod?.color)};"></span>
                    <strong class="list-item-title">${SecurityUtils.escapeHtml(mod?.title || 'Modul')}</strong>
                    <span class="badge ${log.source === 'stopwatch' ? 'badge-primary' : 'badge-accent'}" style="font-size:0.625rem;text-transform:uppercase;">
                      ${log.source === 'stopwatch' ? 'Stoppuhr' : 'Manuell'}
                    </span>
                  </div>
                  <p class="section-subtitle" style="margin-top:0.25rem;overflow-wrap:anywhere;word-break:break-word;">${SecurityUtils.escapeHtml(log.note || 'Ohne Notiz')}</p>
                </div>

                <div class="filter-group shrink-0">
                  <div style="text-align:right;" class="tabular-nums">
                    <p class="text-heading" style="font-weight:700;font-size:0.875rem;">${DateUtils.formatDurationHM(log.minutes)}</p>
                    <p class="section-subtitle">${DateUtils.formatDE(log.date)}</p>
                  </div>
                  <button type="button" data-edit-log="${safeId}" class="edit-log-btn btn-icon-plain" title="Bearbeiten" aria-label="Buchung bearbeiten">
                    <i class="fa-solid fa-pen" style="font-size:0.75rem;" aria-hidden="true"></i>
                  </button>
                  <button type="button" data-del-log="${safeId}" class="del-log-btn btn-icon-plain btn-icon-danger" title="Löschen" aria-label="Buchung löschen">
                    <i class="fa-solid fa-trash" style="font-size:0.75rem;" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            `;
                })
                .join('')
        }
      </div>
    </div>
  `
  );

  // Tab-Wechsel zwischen Stoppuhr, Nachbuchung und Lern-Log
  container.querySelectorAll('.sw-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.stopwatchTab = btn.dataset.swTab;
      actions.rerender();
    });
  });

  // Live-Stoppuhr: Zuordnung und Steuerung
  const modSel = document.getElementById('sw-module-select');
  const planSel = document.getElementById('sw-plan-select');
  const noteIn = document.getElementById('sw-note-input');

  if (modSel && !StopwatchEngine.state.moduleId && modSel.value) {
    StopwatchEngine.setMeta({ moduleId: modSel.value });
  }

  modSel?.addEventListener('change', () => {
    StopwatchEngine.setMeta({ moduleId: modSel.value, planItemId: '' });
    actions.rerender();
  });

  planSel?.addEventListener('change', () => {
    StopwatchEngine.setMeta({ planItemId: planSel.value });
  });

  noteIn?.addEventListener('input', () => {
    StopwatchEngine.setMeta({ note: noteIn.value }, { debounce: true });
  });

  document.getElementById('sw-btn-start')?.addEventListener('click', () => {
    if (!appState.userData.modules.length) {
      showToast('Bitte legen Sie zuerst mindestens ein Studienmodul an.', 'warning');
      return;
    }
    const mId = modSel?.value || appState.userData.modules[0].id;
    StopwatchEngine.start(mId, planSel?.value || '');
  });

  document.getElementById('sw-btn-pause')?.addEventListener('click', () => {
    StopwatchEngine.pause();
  });

    const isCurrent = (epoch) =>
    typeof actions.isSessionActive === 'function'
      ? actions.isSessionActive(epoch, userId)
      : appState.session?.user?.id === userId;

  document.getElementById('sw-btn-discard')?.addEventListener('click', async () => {
    const epoch = appState.sessionEpoch;
    const ok = await Modals.confirm(
      'Laufende Messung verwerfen?',
      'Die aktuell gemessene Zeit geht verloren und wird nicht gebucht.',
      'Verwerfen'
    );
    if (!ok || !isCurrent(epoch)) return;
    await StopwatchEngine.discard();
    if (!isCurrent(epoch)) return;
    actions.rerender();
    showToast('Zeitmessung verworfen.', 'info');
  });

  document.getElementById('sw-btn-book')?.addEventListener('click', async (e) => {
    if (!userId) return;
    const epoch = appState.sessionEpoch;
    const bookBtn = e.currentTarget;
    const elapsedMs = StopwatchEngine.getElapsedMs();
    const wasRoundedUp = elapsedMs < 60000;
    const minutes = Math.max(1, Math.round(elapsedMs / 60000));
    const mId = StopwatchEngine.state.moduleId || modSel?.value || appState.userData?.modules[0]?.id;
    const moduleExists = (appState.userData?.modules || []).some((m) => m.id === mId);

    if (!mId || !moduleExists) {
      await StopwatchEngine.discard();
      actions.onDataChanged();
      showToast('Das zugehörige Studienmodul existiert nicht mehr. Die Stoppuhr wurde beendet.', 'warning');
      return;
    }

    const rawPlanId = StopwatchEngine.state.planItemId || planSel?.value || null;
    const planExists = Boolean(
      rawPlanId &&
        (appState.userData?.planItems || []).some((p) => p.id === rawPlanId && p.moduleId === mId)
    );
    const planItemId = planExists ? rawPlanId : null;
    const note = (StopwatchEngine.state.note || noteIn?.value || '').trim();
    const markDone = Boolean(planItemId && document.getElementById('sw-mark-plan-done')?.checked);

    try {
      bookBtn.disabled = true;
      const updated = await DataService.addStudyLog(
        userId,
        {
          moduleId: mId,
          planItemId,
          date: DateUtils.getTodayISO(),
          minutes,
          note: note || 'Fokus-Sitzung per Stoppuhr',
          source: 'stopwatch',
        },
        markDone
      );
      if (!isCurrent(epoch)) return;
      appState.userData = updated;
      await StopwatchEngine.discard();
      if (!isCurrent(epoch)) return;
      appState.stopwatchTab = 'history';
      actions.onDataChanged();
      showToast(
        wasRoundedUp
          ? '1 Min. verbucht (kurze Messung < 60 Sek. wurde auf 1 Min. gerundet).'
          : `${DateUtils.formatDurationHM(minutes)} erfolgreich verbucht!`,
        'success'
      );
    } catch (err) {
      if (!isCurrent(epoch)) return;
      showToast(err.message || 'Lernzeit konnte nicht verbucht werden.', 'error');
    } finally {
      bookBtn.disabled = false;
    }
  });

  // Manuelle Nachbuchung: dynamisches Zwischenziel-Dropdown nach Modul filtern
  const manModSel = document.getElementById('man-module');
  const manPlanSel = document.getElementById('man-plan');
  populateManualPlanSelect(manPlanSel, planItems, manModSel?.value || '');
  manModSel?.addEventListener('change', () => {
    populateManualPlanSelect(manPlanSel, appState.userData.planItems, manModSel.value);
  });

  document.getElementById('manual-log-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!userId) return;

    const errEl = document.getElementById('manual-log-error');
    errEl.classList.add('hidden');

    const moduleId = manModSel.value;
    const planItemId = manPlanSel.value || null;
    const date = document.getElementById('man-date').value;
    const minInput = document.getElementById('man-minutes');
    const rawMin = minInput.value.trim();
    const parsedMin = rawMin === '' ? Number.NaN : Number(rawMin.replace(',', '.'));
    const minutes = Number.isFinite(parsedMin) ? Math.trunc(parsedMin) : Number.NaN;
    const note = document.getElementById('man-note').value.trim();

    if (!moduleId) {
      errEl.textContent = 'Bitte wählen Sie ein Studienmodul aus.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!DateUtils.isValidISO(date)) {
      errEl.textContent = 'Bitte geben Sie ein gültiges Datum an.';
      errEl.classList.remove('hidden');
      return;
    }
    if (date > DateUtils.getTodayISO()) {
      errEl.textContent = 'Lernzeiten können nicht für zukünftige Tage gebucht werden.';
      errEl.classList.remove('hidden');
      return;
    }
    if (Number.isNaN(minutes) || minutes < LIMITS.MIN_LOG_MINUTES || minutes > LIMITS.MAX_LOG_MINUTES) {
      errEl.textContent = `Die Dauer muss zwischen ${LIMITS.MIN_LOG_MINUTES} und ${LIMITS.MAX_LOG_MINUTES} Minuten liegen.`;
      errEl.classList.remove('hidden');
      return;
    }
    minInput.value = String(minutes);

    const epoch = appState.sessionEpoch;
    const submitBtn = document.getElementById('man-submit-btn');
    try {
      if (submitBtn) submitBtn.disabled = true;
      const updated = await DataService.addStudyLog(userId, {
        moduleId,
        planItemId,
        date,
        minutes,
        note: note || 'Nachträglich gebuchte Lerneinheit',
        source: 'manual',
      });
      if (!isCurrent(epoch)) return;
      appState.userData = updated;
      appState.stopwatchTab = 'history';
      actions.onDataChanged();
      showToast(`${DateUtils.formatDurationHM(minutes)} nachträglich gebucht.`, 'success');
    } catch (err) {
      if (!isCurrent(epoch)) return;
      errEl.textContent = err.message || 'Buchung konnte nicht gespeichert werden.';
      errEl.classList.remove('hidden');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Buchungshistorie: Filter, Bearbeiten und Löschen
  document.getElementById('history-mod-filter')?.addEventListener('change', (e) => {
    appState.historyModuleFilter = e.target.value;
    actions.rerender();
  });

  container.querySelectorAll('.edit-log-btn').forEach((btn) => {
    btn.addEventListener('click', () => Modals.openLogEditModal(btn.dataset.editLog));
  });

  container.querySelectorAll('.del-log-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!userId) return;
      const epoch = appState.sessionEpoch;
      const ok = await Modals.confirm(
        'Lernzeit-Eintrag löschen?',
        'Dieser Eintrag wird aus Ihrem Lern-Log und den Soll-Ist-Diagrammen entfernt.',
        'Löschen'
      );
      if (!ok || !isCurrent(epoch)) return;

      try {
        const updated = await DataService.deleteStudyLog(userId, btn.dataset.delLog);
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        actions.onDataChanged();
        showToast('Buchung gelöscht.', 'info');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Buchung konnte nicht gelöscht werden.', 'error');
      }
    });
  });

  syncStopwatchDisplay(StopwatchEngine.state, StopwatchEngine.getElapsedMs());
}
