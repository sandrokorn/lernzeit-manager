/**
 * Ansicht 2: 6-Monats-Lernziele & Grobplanungsmatrix (FA-01 & FA-02).
 * Verwaltet Studienmodule (Anlegen, Bearbeiten, Löschen, Auto-Verteilen) und
 * aktualisiert bei Eingaben in der Stundenmatrix gezielt nur Summen und
 * Auslastungsampeln, damit beim Durchtabben kein Tastaturfokus verloren geht.
 */
import { LIMITS } from '../config.js';
import { DataService } from '../services/dataService.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';
import { Modals } from '../components/modals.js';

/**
 * Erzeugt die Abgleich-Badges zwischen Ziel-Workload und verplanten Stunden eines Moduls.
 * @param {number} targetHours
 * @param {number} rowSum
 * @returns {{ cardHint: string, restBadge: string }}
 */
function buildDiffBadges(targetHours, rowSum) {
  const diff = targetHours - rowSum;
  if (diff === 0) {
    return {
      cardHint:
        '<span class="text-primary" style="font-weight:600;"><i class="fa-solid fa-check" aria-hidden="true"></i> Vollständig verplant</span>',
      restBadge: '<span class="badge badge-primary">Passt</span>',
    };
  }
  if (diff > 0) {
    return {
      cardHint: `<span class="text-accent" style="font-weight:600;">Noch ${diff} Std. offen</span>`,
      restBadge: `<span class="badge badge-accent">-${diff} h</span>`,
    };
  }
  return {
    cardHint: `<span class="text-critred" style="font-weight:600;">${Math.abs(diff)} Std. über Ziel</span>`,
    restBadge: `<span class="badge badge-danger">+${Math.abs(diff)} h</span>`,
  };
}

/**
 * Aktualisiert Zeilensummen, Monatsauslastungen, Überlast-Warnung und Karten-Hinweise
 * direkt im bestehenden DOM, ohne die Eingabefelder neu aufzubauen.
 * @param {HTMLElement} container
 * @param {object} userData
 * @param {Array<{ key: string, label: string, fullLabel: string }>} planningMonths
 */
function updateMatrixSummaries(container, userData, planningMonths) {
  const { modules, coarsePlan, settings } = userData;
  const capacity = Number(settings.monthlyCapacityHours || 40);
  const monthTotals = {};

  planningMonths.forEach((pm) => {
    monthTotals[pm.key] = modules.reduce(
      (sum, mod) => sum + Number(coarsePlan?.[mod.id]?.[pm.key] || 0),
      0
    );
  });

  // 1. Modulsummen in der rechten Spalte und auf den Modulkarten nachziehen
  modules.forEach((mod) => {
    const rowSum = planningMonths.reduce(
      (sum, pm) => sum + Number(coarsePlan?.[mod.id]?.[pm.key] || 0),
      0
    );
    const { cardHint, restBadge } = buildDiffBadges(Number(mod.targetHours), rowSum);
    const safeId = SecurityUtils.sanitizeId(mod.id);

    const rowSumEl = container.querySelector(`[data-row-sum="${safeId}"]`);
    if (rowSumEl) {
      SecurityUtils.setSafeHtml(
        rowSumEl,
        `
        <p style="font-weight:700;font-size:0.875rem;">${rowSum} / ${Number(mod.targetHours)} h</p>
        <div style="margin-top:0.2rem;">${restBadge}</div>
      `
      );
    }

    const cardHintEl = container.querySelector(`[data-card-hint="${safeId}"]`);
    if (cardHintEl) {
      SecurityUtils.setSafeHtml(cardHintEl, cardHint);
    }
  });

  // 2. Monatsauslastung und Ampelbalken in der Tabellen-Fußzeile aktualisieren
  planningMonths.forEach((pm) => {
    const cell = container.querySelector(`[data-month-total="${pm.key}"]`);
    if (!cell) return;
    const total = monthTotals[pm.key];
    const pct = capacity > 0 ? Math.round((total / capacity) * 100) : 0;
    const stateCls = total > capacity ? 'is-over' : pct >= 85 ? 'is-warn' : '';
    const barColor =
      total > capacity ? 'var(--accent)' : pct >= 85 ? 'var(--accent-light)' : 'var(--primary)';

    SecurityUtils.setSafeHtml(
      cell,
      `
      <div class="matrix-load-pill ${stateCls}">
        <span class="tabular-nums" style="font-weight:700;font-size:0.875rem;">${total} h</span>
        <span style="font-size:0.65rem;font-weight:700;">${total > capacity ? 'Überlast!' : `${pct} %`}</span>
        <div class="matrix-mini-bar">
          <div style="height:100%;border-radius:999px;width:${Math.min(100, pct)}%;background:${barColor};"></div>
        </div>
      </div>
    `
    );
  });

  const grandTotalEl = container.querySelector('#matrix-grand-total');
  if (grandTotalEl) {
    grandTotalEl.textContent = `${Object.values(monthTotals).reduce((a, b) => a + b, 0)} Std.`;
  }

  const capLimitLabel = container.querySelector('#matrix-cap-limit-label');
  if (capLimitLabel) {
    capLimitLabel.textContent = `Limit: ${capacity} Std. / Monat`;
  }

  // 3. Überlast-Hinweisbanner oberhalb der Matrix ein- oder ausblenden
  const warnBox = container.querySelector('#matrix-overload-warning');
  const overloaded = planningMonths.filter((pm) => monthTotals[pm.key] > capacity);
  if (warnBox) {
    if (overloaded.length > 0) {
      warnBox.classList.remove('hidden');
      const details = overloaded.map((m) => `${m.fullLabel} (${monthTotals[m.key]} Std.)`).join(', ');
      SecurityUtils.setSafeHtml(
        warnBox,
        `
        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
        <span><strong>Kapazitätsüberschreitung erkannt:</strong> In ${SecurityUtils.escapeHtml(details)} überschreitet Ihre Grobplanung das Monatslimit von ${capacity} Std.</span>
      `
      );
    } else {
      warnBox.classList.add('hidden');
      warnBox.replaceChildren();
    }
  }
}

/**
 * Rendert die 6-Monats-Ansicht (Modulkarten & Grobplanungsmatrix) in den Hauptcontainer.
 * @param {HTMLElement} container
 * @param {{ session: object, userData: object }} appState
 * @param {{ onDataChanged: () => void }} actions
 */
export function renderSixMonthPlanningView(container, appState, actions) {
  const userId = appState.session?.user?.id;
  const { modules, coarsePlan, settings } = appState.userData;
  const planningMonths = DateUtils.generatePlanningMonths(settings.planningStartMonth);
  const capacity = Number(settings.monthlyCapacityHours || 40);
  const horizonLabel = `${planningMonths[0].fullLabel} bis ${planningMonths[planningMonths.length - 1].fullLabel}`;

  const moduleCardsHtml =
    modules.length === 0
      ? `
      <div class="card card-dashed" style="grid-column:1 / -1;">
        <i class="fa-solid fa-book-open text-muted" style="font-size:2rem;margin-bottom:0.75rem;" aria-hidden="true"></i>
        <p style="font-weight:600;">Noch keine 6-Monats-Lernziele definiert</p>
        <p class="section-subtitle">Legen Sie Ihre Studienmodule mit Prüfungsform, Zieltermin und ECTS-Workload an.</p>
        <button type="button" id="p6-empty-add" class="btn btn-primary btn-sm" style="margin-top:1rem;">+ Erstes Modul anlegen</button>
      </div>
    `
      : modules
          .map((mod) => {
            const plannedSum = planningMonths.reduce(
              (sum, pm) => sum + Number(coarsePlan?.[mod.id]?.[pm.key] || 0),
              0
            );
            const { cardHint } = buildDiffBadges(Number(mod.targetHours), plannedSum);
            const safeId = SecurityUtils.sanitizeId(mod.id);

            return `
        <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;">
              <div style="display:flex;align-items:center;gap:0.6rem;min-width:0;">
                <span class="dot" style="width:0.85rem;height:0.85rem;background:${SecurityUtils.sanitizeColor(mod.color)};"></span>
                <div class="min-w-0">
                  <p class="kpi-label truncate">${SecurityUtils.escapeHtml(mod.code || 'MODUL')} · ${SecurityUtils.escapeHtml(mod.examType)}</p>
                  <h4 class="section-title truncate" style="font-size:0.9rem;">${SecurityUtils.escapeHtml(mod.title)}</h4>
                </div>
              </div>
              <div style="display:flex;gap:0.15rem;" class="shrink-0">
                <button type="button" data-edit-mod="${safeId}" class="edit-mod-btn btn-icon-plain" title="Bearbeiten" aria-label="Modul bearbeiten">
                  <i class="fa-solid fa-pen" style="font-size:0.75rem;" aria-hidden="true"></i>
                </button>
                <button type="button" data-del-mod="${safeId}" class="del-mod-btn btn-icon-plain btn-icon-danger" title="Löschen" aria-label="Modul löschen">
                  <i class="fa-solid fa-trash" style="font-size:0.75rem;" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <div class="mod-stats">
              <div>
                <p class="kpi-label" style="font-size:0.625rem;">ECTS</p>
                <p class="tabular-nums" style="font-weight:700;font-size:0.875rem;">${Number(mod.ects)}</p>
              </div>
              <div>
                <p class="kpi-label" style="font-size:0.625rem;">Ziel-Std.</p>
                <p class="tabular-nums" style="font-weight:700;font-size:0.875rem;">${Number(mod.targetHours)} h</p>
              </div>
              <div>
                <p class="kpi-label" style="font-size:0.625rem;">Zieltermin</p>
                <p class="tabular-nums" style="font-weight:700;font-size:0.75rem;margin-top:0.15rem;">${DateUtils.formatDE(mod.dueDate)}</p>
              </div>
            </div>
          </div>

          <div class="section-header" style="margin-top:0.85rem;padding-top:0.75rem;border-top:1px solid var(--border-hairline);font-size:0.75rem;">
            <span data-card-hint="${safeId}">${cardHint}</span>
            <button type="button" data-auto-dist="${safeId}" class="auto-dist-btn link-btn" title="Ziel-Workload automatisch bis zum Zieltermin verteilen">
              Auto-Verteilen
            </button>
          </div>
        </div>
      `;
          })
          .join('');

  const matrixRowsHtml = modules
    .map((mod) => {
      const safeId = SecurityUtils.sanitizeId(mod.id);
      const inputsHtml = planningMonths
        .map((pm) => {
          const val = Number(coarsePlan?.[mod.id]?.[pm.key] || 0);
          const isPastDue = mod.dueDate && pm.key > mod.dueDate.slice(0, 7);
          return `
          <td style="text-align:center;" class="${isPastDue ? 'matrix-cell-past' : ''}">
            <input type="number" min="0" max="${LIMITS.MAX_MATRIX_HOURS}" step="1" value="${val}"
              data-matrix-mod="${safeId}" data-matrix-month="${pm.key}"
              class="matrix-input tabular-nums"
              aria-label="${SecurityUtils.escapeHtml(mod.title)} ${pm.label}">
          </td>
        `;
        })
        .join('');

      return `
        <tr>
          <td style="padding-left:1.25rem;">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <span class="dot dot-sm" style="background:${SecurityUtils.sanitizeColor(mod.color)};"></span>
              <div class="min-w-0">
                <p class="truncate" style="font-weight:600;font-size:0.875rem;max-width:210px;">${SecurityUtils.escapeHtml(mod.title)}</p>
                <p class="section-subtitle">Ziel: ${Number(mod.targetHours)} Std. · bis ${DateUtils.formatDE(mod.dueDate)}</p>
              </div>
            </div>
          </td>
          ${inputsHtml}
          <td data-row-sum="${safeId}" style="text-align:right;padding-right:1.25rem;" class="tabular-nums"></td>
        </tr>
      `;
    })
    .join('');

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="section-header">
      <div>
        <h3 class="section-title">Studienmodule &amp; 6-Monats-Lernziele (FA-01)</h3>
        <p class="section-subtitle">Verwalten Sie Ihre Module, Prüfungsformen, Zieltermine und Ziel-Workloads.</p>
      </div>
      <button type="button" id="p6-add-module-btn" class="btn btn-primary btn-sm">
        <i class="fa-solid fa-plus" style="color:var(--accent-light);" aria-hidden="true"></i>
        <span>Neues Lernziel anlegen</span>
      </button>
    </div>

    <div class="grid-4">${moduleCardsHtml}</div>

    <div class="card card-flush">
      <div class="section-header" style="padding:1.25rem 1.5rem;border-bottom:1px solid var(--border-hairline);">
        <div>
          <h3 class="section-title">6-Monats-Grobplanung &amp; Machbarkeitsprüfung (FA-02)</h3>
          <p class="section-subtitle">Verteilen Sie die geplanten Stunden pro Modul auf den Zeitraum ${SecurityUtils.escapeHtml(horizonLabel)}.</p>
        </div>
        <div class="filter-group" style="background:var(--bg-canvasalt);padding:0.5rem 0.85rem;border-radius:var(--radius-md);border:1px solid var(--border-hairline);">
          <label for="inline-capacity-input" style="font-size:0.75rem;font-weight:600;">Monatskapazität:</label>
          <input type="number" id="inline-capacity-input" min="${LIMITS.MIN_CAPACITY}" max="${LIMITS.MAX_CAPACITY}" value="${capacity}"
            class="matrix-input tabular-nums text-accent" style="width:4.5rem;">
          <span class="section-subtitle">Std./Monat</span>
        </div>
      </div>

      <div id="matrix-overload-warning" class="inline-warning hidden" role="status"></div>

      <div class="table-scroll">
        <table class="matrix-table">
          <thead>
            <tr>
              <th style="padding-left:1.25rem;">Studienmodul</th>
              ${planningMonths.map((pm) => `<th style="text-align:center;">${pm.label}</th>`).join('')}
              <th style="text-align:right;padding-right:1.25rem;">Summe / Ziel</th>
            </tr>
          </thead>
          <tbody>
            ${
              modules.length > 0
                ? matrixRowsHtml
                : '<tr><td colspan="8" style="padding:2rem;text-align:center;" class="text-muted">Bitte legen Sie zuerst mindestens ein Studienmodul an.</td></tr>'
            }
          </tbody>
          ${
            modules.length > 0
              ? `
          <tfoot>
            <tr>
              <td style="padding-left:1.25rem;">
                <p class="text-heading" style="font-weight:700;font-size:0.875rem;">Monatsauslastung</p>
                <p id="matrix-cap-limit-label" class="section-subtitle">Limit: ${capacity} Std. / Monat</p>
              </td>
              ${planningMonths.map((pm) => `<td data-month-total="${pm.key}" style="text-align:center;"></td>`).join('')}
              <td style="text-align:right;padding-right:1.25rem;" class="tabular-nums">
                <p id="matrix-grand-total" class="text-heading" style="font-weight:800;font-size:0.875rem;">0 Std.</p>
                <p class="section-subtitle">Gesamt verplant</p>
              </td>
            </tr>
          </tfoot>`
              : ''
          }
        </table>
      </div>
    </div>
  `
  );

  if (modules.length > 0) {
    updateMatrixSummaries(container, appState.userData, planningMonths);
  }

  // Event-Binding für Modulanlage und Bearbeitung
  document.getElementById('p6-add-module-btn')?.addEventListener('click', () => Modals.openModuleModal());
  document.getElementById('p6-empty-add')?.addEventListener('click', () => Modals.openModuleModal());

  container.querySelectorAll('.edit-mod-btn').forEach((btn) => {
    btn.addEventListener('click', () => Modals.openModuleModal(btn.dataset.editMod));
  });

  const isCurrent = (epoch) =>
    typeof actions.isSessionActive === 'function'
      ? actions.isSessionActive(epoch, userId)
      : appState.session?.user?.id === userId;

  // Modul löschen inkl. Kaskaden-Hinweis (ON DELETE CASCADE in PostgreSQL)
  container.querySelectorAll('.del-mod-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mod = appState.userData?.modules.find((m) => m.id === btn.dataset.delMod);
      if (!mod || !userId) return;
      const epoch = appState.sessionEpoch;

      const confirmed = await Modals.confirm(
        'Studienmodul vollständig löschen?',
        `Möchten Sie „${mod.title}“ inklusive Grobplanung, geplanter Lerneinheiten und gebuchter Lernzeiten entfernen?`,
        'Endgültig löschen'
      );
      if (!confirmed || !isCurrent(epoch)) return;

      try {
        const updated = await DataService.deleteModule(userId, mod.id);
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        actions.onDataChanged();
        showToast('Studienmodul inklusive zugehöriger Daten entfernt.', 'info');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Studienmodul konnte nicht gelöscht werden.', 'error');
      }
    });
  });

  // Ziel-Workload automatisch auf alle Monate bis zum Zieltermin verteilen
  container.querySelectorAll('.auto-dist-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mod = appState.userData?.modules.find((m) => m.id === btn.dataset.autoDist);
      if (!mod || !userId) return;
      const epoch = appState.sessionEpoch;

      try {
        btn.disabled = true;
        const updated = await DataService.autoDistributeModule(
          userId,
          mod,
          appState.userData.settings.planningStartMonth
        );
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        actions.onDataChanged();
        showToast(`Workload für „${mod.title}“ gleichmäßig verteilt.`, 'success');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Automatische Verteilung fehlgeschlagen.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  // Matrix-Zellen direkt speichern und Summen ohne Fokusverlust aktualisieren (PR3-BEF-01 & PR3-BEF-02)
  container.querySelectorAll('.matrix-input[data-matrix-mod]').forEach((input) => {
    input.addEventListener('change', async () => {
      if (!userId) return;
      const epoch = appState.sessionEpoch;
      const raw = input.value.trim();
      let val;

      if (raw === '') {
        val = 0;
        input.value = '0';
        showToast('Leeres Stundenfeld wurde als 0 Std. übernommen.', 'info');
      } else {
        const parsed = Number(raw.replace(',', '.'));
        if (!Number.isFinite(parsed)) {
          val = 0;
          showToast('Ungültige Stundenangabe wurde auf 0 Std. gesetzt.', 'warning');
        } else if (parsed < 0) {
          val = 0;
          showToast('Negative Stunden sind nicht zulässig und wurden auf 0 gesetzt.', 'warning');
        } else if (parsed > LIMITS.MAX_MATRIX_HOURS) {
          val = LIMITS.MAX_MATRIX_HOURS;
          showToast(`Maximal ${LIMITS.MAX_MATRIX_HOURS} Stunden pro Zelle möglich.`, 'warning');
        } else {
          val = Math.trunc(parsed);
          if (!Number.isInteger(parsed)) {
            showToast(`Nachkommastellen wurden auf ganze Stunden (${val} Std.) übernommen.`, 'info');
          }
        }
        // Feldanzeige immer mit dem berechneten und gespeicherten Ganzzahlwert synchronisieren
        input.value = String(val);
      }

      try {
        const updated = await DataService.updateCoarsePlanCell(
          userId,
          input.dataset.matrixMod,
          input.dataset.matrixMonth,
          val
        );
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        updateMatrixSummaries(container, appState.userData, planningMonths);
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Änderung konnte nicht gespeichert werden.', 'error');
      }
    });
  });

  // Inline-Monatskapazität mit konsistenter 5–250-Std.-Validierung speichern
  document.getElementById('inline-capacity-input')?.addEventListener('change', async (e) => {
    if (!userId) return;
    const epoch = appState.sessionEpoch;
    const raw = e.target.value.trim();
    const parsed = raw === '' ? Number.NaN : Number(raw.replace(',', '.'));
    let val;

    if (!Number.isFinite(parsed) || parsed < LIMITS.MIN_CAPACITY) {
      val = LIMITS.MIN_CAPACITY;
      showToast(`Die monatliche Kapazität muss mindestens ${LIMITS.MIN_CAPACITY} Stunden betragen.`, 'warning');
    } else if (parsed > LIMITS.MAX_CAPACITY) {
      val = LIMITS.MAX_CAPACITY;
      showToast(`Die monatliche Kapazität darf höchstens ${LIMITS.MAX_CAPACITY} Stunden betragen.`, 'warning');
    } else {
      val = Math.trunc(parsed);
      if (!Number.isInteger(parsed)) {
        showToast(`Monatskapazität wurde auf ganze Stunden (${val} Std.) übernommen.`, 'info');
      }
    }
    e.target.value = String(val);

    try {
      const updated = await DataService.updateSettings(userId, { monthlyCapacityHours: val });
      if (!isCurrent(epoch)) return;
      appState.userData = updated;
      updateMatrixSummaries(container, appState.userData, planningMonths);
    } catch (err) {
      if (!isCurrent(epoch)) return;
      showToast(err.message || 'Kapazität konnte nicht gespeichert werden.', 'error');
    }
  });
}