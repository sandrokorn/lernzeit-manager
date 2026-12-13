/**
 * Ansicht 3: Monats-Detailplanung (FA-03).
 * Stellt geplante Lerneinheiten und überprüfbare Zwischenziele wahlweise nach
 * Kalenderwochen (KW) oder als Tagesliste dar und gleicht die verplante
 * Detailzeit gegen das jeweilige Monatsziel aus der 6-Monats-Grobplanung ab.
 */
import { DataService } from '../services/dataService.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';
import { Modals } from '../components/modals.js';

/**
 * Erstellt die Liste aller auswählbaren Monate (6-Monats-Horizont plus etwaige
 * weitere Monate, in denen bereits Lerneinheiten angelegt wurden).
 * @param {Array<{ date: string }>} planItems
 * @param {string} startMonthKey
 * @returns {Array<{ key: string, label: string, fullLabel: string }>}
 */
function getSelectableMonths(planItems, startMonthKey) {
  const map = new Map();
  DateUtils.generatePlanningMonths(startMonthKey).forEach((pm) => map.set(pm.key, pm));

  planItems.forEach((item) => {
    if (!DateUtils.isValidISO(item.date)) return;
    const key = item.date.slice(0, 7);
    if (!map.has(key)) {
      map.set(key, {
        key,
        label: DateUtils.formatMonthShort(key),
        fullLabel: `${DateUtils.formatMonthFull(key)} (außerhalb 6M)`,
      });
    }
  });

  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Rendert die Monats-Detailplanung in den Hauptcontainer.
 * @param {HTMLElement} container
 * @param {{ session: object, userData: object, monthlyState: object }} appState
 * @param {{
 *   rerender: () => void,
 *   onDataChanged: () => void,
 *   onStartTimerForPlan: (item: object) => void,
 * }} actions
 */
export function renderMonthlyPlanningView(container, appState, actions) {
  const userId = appState.session?.user?.id;
  const { modules, planItems, coarsePlan, settings } = appState.userData;
  const today = DateUtils.getTodayISO();
  const selectableMonths = getSelectableMonths(planItems, settings.planningStartMonth);

  if (!selectableMonths.some((m) => m.key === appState.monthlyState.selectedMonth)) {
    appState.monthlyState.selectedMonth = selectableMonths[0]?.key || DateUtils.getCurrentMonthKey();
  }

  const { selectedMonth, layout, moduleFilter, statusFilter } = appState.monthlyState;
  const coarseMonthHours = modules.reduce(
    (sum, mod) => sum + Number(coarsePlan?.[mod.id]?.[selectedMonth] || 0),
    0
  );
  const monthItemsAll = planItems.filter((p) => p.date && p.date.startsWith(selectedMonth));
  const detailMonthMinutes = monthItemsAll.reduce((sum, p) => sum + Number(p.plannedMinutes || 0), 0);

  // Bei Filter "Überfällig" alle noch offenen Termine vor heute monatsübergreifend zeigen
  const baseItems =
    statusFilter === 'overdue'
      ? planItems.filter((p) => p.status !== 'done' && p.date < today)
      : monthItemsAll;

  const filteredItems = baseItems
    .filter((item) => moduleFilter === 'all' || item.moduleId === moduleFilter)
    .filter((item) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'done') return item.status === 'done';
      if (statusFilter === 'overdue') return item.status !== 'done' && item.date < today;
      if (statusFilter === 'open') return item.status !== 'done' && item.date >= today;
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const renderItemRow = (item) => {
    const mod = modules.find((m) => m.id === item.moduleId);
    const isOverdue = item.status !== 'done' && item.date < today;
    const isDone = item.status === 'done';
    const safeId = SecurityUtils.sanitizeId(item.id);

    const statusPill = isDone
      ? '<span class="badge badge-primary">Erledigt</span>'
      : isOverdue
        ? '<span class="badge badge-accent-solid">Überfällig</span>'
        : '<span class="badge badge-muted">Geplant</span>';

    return `
      <div class="list-item ${isOverdue ? 'list-item-overdue' : ''}">
        <div class="list-item-main">
          <button type="button" data-toggle-plan="${safeId}"
            class="toggle-plan-btn check-btn ${isDone ? 'is-checked' : ''}"
            title="Status umschalten" aria-label="Status für ${SecurityUtils.escapeHtml(item.title)} umschalten">
            ${isDone ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}
          </button>
          <div class="list-item-body">
            <div class="filter-group">
              <p class="list-item-title ${isDone ? 'line-through' : ''}">${SecurityUtils.escapeHtml(item.title)}</p>
              ${item.isMilestone ? '<span class="badge badge-accent" style="font-size:0.625rem;text-transform:uppercase;">Zwischenziel</span>' : ''}
              ${statusPill}
            </div>
            <div class="filter-group section-subtitle" style="margin-top:0.3rem;gap:0.75rem;">
              <span class="list-item-meta">
                <span class="dot dot-sm" style="background:${SecurityUtils.sanitizeColor(mod?.color)};"></span>
                ${SecurityUtils.escapeHtml(mod?.title || 'Unbekanntes Modul')}
              </span>
              <span class="tabular-nums"><i class="fa-regular fa-calendar" aria-hidden="true"></i> ${DateUtils.formatWeekdayShort(item.date)}, ${DateUtils.formatDE(item.date)}</span>
              <span class="tabular-nums"><i class="fa-regular fa-clock" aria-hidden="true"></i> ${DateUtils.formatDurationHM(item.plannedMinutes)}</span>
            </div>
          </div>
        </div>
        <div class="filter-group shrink-0">
          ${
            !isDone
              ? `
            <button type="button" data-start-plan="${safeId}" class="start-plan-btn btn btn-primary btn-sm">
              <i class="fa-solid fa-play" style="color:var(--accent-light);" aria-hidden="true"></i>Timer
            </button>`
              : ''
          }
          <button type="button" data-edit-plan="${safeId}" class="edit-plan-btn btn btn-secondary btn-sm"
            style="${isOverdue ? 'color:var(--accent);border-color:var(--accent-border);' : ''}">
            <i class="fa-solid ${isOverdue ? 'fa-calendar-day' : 'fa-pen'}" aria-hidden="true"></i>${isOverdue ? 'Umplanen' : ''}
          </button>
          <button type="button" data-del-plan="${safeId}" class="del-plan-btn btn-icon-plain btn-icon-danger" title="Löschen" aria-label="Lerneinheit löschen">
            <i class="fa-solid fa-trash" style="font-size:0.75rem;" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    `;
  };

  let contentHtml = '';
  if (filteredItems.length === 0) {
    contentHtml = `
      <div class="card card-dashed">
        <i class="fa-regular fa-calendar-check text-muted" style="font-size:2rem;margin-bottom:0.5rem;" aria-hidden="true"></i>
        <p style="font-weight:600;font-size:0.875rem;">Keine Lerneinheiten für die gewählten Filter</p>
        <p class="section-subtitle">Planen Sie eine neue Lerneinheit oder passen Sie Monat und Filter an.</p>
      </div>
    `;
  } else if (layout === 'weeks') {
    const grouped = {};
    filteredItems.forEach((item) => {
      const kw = `KW ${DateUtils.getISOWeek(item.date)}`;
      if (!grouped[kw]) grouped[kw] = [];
      grouped[kw].push(item);
    });
    contentHtml = Object.entries(grouped)
      .map(([kw, items]) => {
        const kwMins = items.reduce((sum, i) => sum + Number(i.plannedMinutes || 0), 0);
        return `
        <div class="card">
          <div class="section-header" style="padding-bottom:0.65rem;margin-bottom:0.75rem;border-bottom:1px solid var(--border-hairline);">
            <div class="filter-group">
              <span class="badge badge-primary" style="font-size:0.75rem;padding:0.25rem 0.65rem;">${kw}</span>
              <span class="section-subtitle">${items.length} ${items.length === 1 ? 'Einheit' : 'Einheiten'}</span>
            </div>
            <span class="text-accent tabular-nums" style="font-size:0.75rem;font-weight:700;">Geplant: ${DateUtils.formatDurationHM(kwMins)}</span>
          </div>
          <div class="item-stack">${items.map(renderItemRow).join('')}</div>
        </div>
      `;
      })
      .join('');
  } else {
    contentHtml = `<div class="item-stack">${filteredItems.map(renderItemRow).join('')}</div>`;
  }

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="card section-header">
      <div class="filter-group" style="gap:1rem;">
        <div>
          <label for="monthly-select" class="kpi-label" style="display:block;margin-bottom:0.25rem;">Planungsmonat</label>
          <select id="monthly-select" class="form-input form-input-sm text-heading" style="font-weight:700;">
            ${selectableMonths
              .map(
                (pm) =>
                  `<option value="${pm.key}" ${pm.key === selectedMonth ? 'selected' : ''}>${SecurityUtils.escapeHtml(pm.fullLabel)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div style="background:var(--bg-canvasalt);padding:0.55rem 0.9rem;border-radius:var(--radius-md);border:1px solid var(--border-hairline);font-size:0.75rem;">
          <span class="text-muted">Detailplan vs. Grobplan:</span>
          <strong class="text-accent tabular-nums" style="margin-left:0.35rem;">${(detailMonthMinutes / 60).toFixed(1).replace('.', ',')} Std.</strong>
          <span class="text-muted"> / ${coarseMonthHours} Std.</span>
        </div>
      </div>

      <button type="button" id="monthly-add-item-btn" class="btn btn-primary btn-sm">
        <i class="fa-solid fa-plus" style="color:var(--accent-light);" aria-hidden="true"></i>
        <span>Lerneinheit / Zwischenziel planen</span>
      </button>
    </div>

    <div class="filter-bar">
      <div class="filter-group">
        ${[
          { id: 'all', label: 'Alle' },
          { id: 'overdue', label: 'Überfällig' },
          { id: 'open', label: 'Geplant' },
          { id: 'done', label: 'Erledigt' },
        ]
          .map(
            (st) => `
          <button type="button" data-status-filter="${st.id}"
            class="m-status-btn chip ${statusFilter === st.id ? (st.id === 'overdue' ? 'is-active-accent' : 'is-active') : ''}">
            ${st.label}
          </button>
        `
          )
          .join('')}

        <select id="monthly-mod-filter" class="form-input form-input-sm">
          <option value="all">Alle Module</option>
          ${modules
            .map(
              (m) =>
                `<option value="${SecurityUtils.sanitizeId(m.id)}" ${moduleFilter === m.id ? 'selected' : ''}>${SecurityUtils.escapeHtml(m.title)}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="segmented segmented-surface">
        <button type="button" data-layout="weeks" class="m-layout-btn segmented-btn ${layout === 'weeks' ? 'is-active-soft' : ''}">
          <i class="fa-solid fa-calendar-week" aria-hidden="true"></i> Wochenansicht
        </button>
        <button type="button" data-layout="list" class="m-layout-btn segmented-btn ${layout === 'list' ? 'is-active-soft' : ''}">
          <i class="fa-solid fa-list" aria-hidden="true"></i> Tagesliste
        </button>
      </div>
    </div>

    <div class="item-stack">${contentHtml}</div>
  `
  );

  // Filter- und Ansichts-Wechsel
  document.getElementById('monthly-select')?.addEventListener('change', (e) => {
    appState.monthlyState.selectedMonth = e.target.value;
    if (appState.monthlyState.statusFilter === 'overdue') {
      appState.monthlyState.statusFilter = 'all';
    }
    actions.rerender();
  });

  document.getElementById('monthly-mod-filter')?.addEventListener('change', (e) => {
    appState.monthlyState.moduleFilter = e.target.value;
    actions.rerender();
  });

  document.getElementById('monthly-add-item-btn')?.addEventListener('click', () => {
    Modals.openPlanItemModal();
  });

  container.querySelectorAll('.m-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.monthlyState.statusFilter = btn.dataset.statusFilter;
      actions.rerender();
    });
  });

  container.querySelectorAll('.m-layout-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.monthlyState.layout = btn.dataset.layout;
      actions.rerender();
    });
  });

  const isCurrent = (epoch) =>
    typeof actions.isSessionActive === 'function'
      ? actions.isSessionActive(epoch, userId)
      : appState.session?.user?.id === userId;

  // Lerneinheit abhaken oder wieder öffnen
  container.querySelectorAll('.toggle-plan-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!userId) return;
      const item = appState.userData?.planItems.find((p) => p.id === btn.dataset.togglePlan);
      if (!item) return;
      const epoch = appState.sessionEpoch;

      try {
        const res = await DataService.togglePlanItemStatus(userId, item.id, item.status);
        if (!isCurrent(epoch)) return;
        appState.userData = res.data;
        actions.onDataChanged();
        showToast(res.isDone ? 'Lerneinheit als erledigt markiert!' : 'Status wieder geöffnet.', 'success');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Status konnte nicht aktualisiert werden.', 'error');
      }
    });
  });

  // Schnellstart der Stoppuhr für eine Lerneinheit (vollständige Timer-Logik folgt in PR #4)
  container.querySelectorAll('.start-plan-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = appState.userData?.planItems.find((p) => p.id === btn.dataset.startPlan);
      if (!item) return;
      actions.onStartTimerForPlan(item);
    });
  });

  container.querySelectorAll('.edit-plan-btn').forEach((btn) => {
    btn.addEventListener('click', () => Modals.openPlanItemModal(btn.dataset.editPlan));
  });

  container.querySelectorAll('.del-plan-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!userId) return;
      const item = appState.userData?.planItems.find((p) => p.id === btn.dataset.delPlan);
      if (!item) return;
      const epoch = appState.sessionEpoch;

      const confirmed = await Modals.confirm(
        'Lerneinheit löschen?',
        `Soll „${item.title}“ aus Ihrer Monatsplanung entfernt werden?`,
        'Löschen'
      );
      if (!confirmed || !isCurrent(epoch)) return;

      try {
        const updated = await DataService.deletePlanItem(userId, item.id);
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        actions.onDataChanged();
        showToast('Lerneinheit gelöscht.', 'info');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Lerneinheit konnte nicht gelöscht werden.', 'error');
      }
    });
  });
}