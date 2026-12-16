/**
 * Ansicht 1: Dashboard (FA-06 Zielerreichung & FA-07 Aktivitätsstatus).
 * Bündelt das Inaktivitäts-Warnbanner, die vier zentralen KPI-Karten, beide
 * Chart.js-Diagramme (Soll-Ist pro Modul & 6-Monats-Verlauf), den Modulfortschritt
 * sowie die nächsten offenen oder überfälligen Lernblöcke.
 */
import { InactivityEngine } from '../services/inactivityEngine.js';
import { StopwatchEngine } from '../services/stopwatchEngine.js';
import { ChartManager } from '../utils/chartManager.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';
import { Modals } from '../components/modals.js';

/**
 * Rendert das vollständige Dashboard in den Hauptcontainer.
 * Registriert alle Klick-Events bewusst vor dem Zeichnen der Charts, damit die
 * Oberfläche auch bei blockiertem Chart.js-CDN uneingeschränkt bedienbar bleibt.
 * @param {HTMLElement} container
 * @param {{ userData: object, readAlertSignature: string|null, monthlyState: object, stopwatchTab: string }} appState
 * @param {{ navigateTo: (view: string) => void, refreshAlertsUI: () => void, rerender: () => void }} actions
 */
export function renderDashboardView(container, appState, actions) {
  const { modules, planItems, studyLogs, settings } = appState.userData;
  const planningMonths = DateUtils.generatePlanningMonths(settings.planningStartMonth);
  const evalRes = InactivityEngine.evaluate(appState.userData);
  const today = DateUtils.getTodayISO();
  const isBannerVisible = evalRes.hasAlerts && appState.readAlertSignature !== evalRes.signature;

  // Gesamt-Kennzahlen für die vier KPI-Karten berechnen
  const totalPlannedHours = modules.reduce((sum, m) => sum + Number(m.targetHours || 0), 0);
  const totalLoggedMinutes = studyLogs.reduce((sum, l) => sum + Number(l.minutes || 0), 0);
  const totalLoggedHours = totalLoggedMinutes / 60;
  const overallPct =
    totalPlannedHours > 0 ? Math.min(100, Math.round((totalLoggedHours / totalPlannedHours) * 100)) : 0;

  const milestones = planItems.filter((p) => p.isMilestone);
  const totalGoalsCount = modules.length + milestones.length;
  const doneGoalsCount =
    modules.filter((m) => m.status === 'done').length +
    milestones.filter((p) => p.status === 'done').length;

  const upcomingModules = modules
    .filter((m) => m.status !== 'done' && m.dueDate)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const nextDeadline = upcomingModules[0] || null;
  const nextDays = nextDeadline ? DateUtils.diffDays(today, nextDeadline.dueDate) : null;
  const uniqueStudyDays = new Set(studyLogs.map((l) => l.date)).size;
  const capacityHours = Number(settings.monthlyCapacityHours || 40);

  const inactivityActive =
    evalRes.daysSinceLastActivity !== null && evalRes.daysSinceLastActivity >= evalRes.threshold;

  // 1. Automatisches Warnbanner bei Überfälligkeit oder Lernpause (FA-07)
  const bannerHtml = isBannerVisible
    ? `
    <div class="alert-banner" role="status">
      <div class="alert-banner-main">
        <div class="alert-banner-icon"><i class="fa-solid fa-bell" aria-hidden="true"></i></div>
        <div>
          <div class="filter-group">
            <span class="badge badge-accent">Automatische Erinnerung</span>
            <span class="section-subtitle">Abweichung vom Monatsplan erkannt</span>
          </div>
          <p class="section-title" style="margin-top:0.35rem;">
            ${evalRes.overdueItems.length > 0 ? `${evalRes.overdueItems.length} geplante${evalRes.overdueItems.length === 1 ? 'r Lernblock' : ' Lernblöcke'} offen` : ''}
            ${evalRes.overdueItems.length > 0 && inactivityActive ? ' · ' : ''}
            ${inactivityActive ? (evalRes.lastLogDate ? `seit ${evalRes.daysSinceLastActivity} ${evalRes.daysSinceLastActivity === 1 ? 'Tag' : 'Tagen'} keine Lernzeit erfasst` : 'noch keine Lernzeit erfasst') : ''}
          </p>
          <p class="section-subtitle" style="margin-top:0.2rem;">
            Passen Sie Ihren Monatsplan kurz an oder starten Sie direkt eine fokussierte Lerneinheit.
          </p>
        </div>
      </div>
      <div class="alert-banner-actions">
        ${
          evalRes.overdueItems.length > 0
            ? `
          <button type="button" id="banner-reschedule-btn" class="btn btn-secondary btn-sm" style="color:var(--accent);border-color:var(--accent-border);">
            <i class="fa-solid fa-calendar-day" aria-hidden="true"></i>Jetzt umplanen
          </button>`
            : ''
        }
        <button type="button" id="banner-start-timer-btn" class="btn btn-accent btn-sm">
          <i class="fa-solid fa-play" aria-hidden="true"></i>Stoppuhr starten
        </button>
        <button type="button" id="banner-dismiss-btn" class="btn-icon-plain text-accent" title="Hinweis als gelesen markieren" aria-label="Hinweis ausblenden">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
      </div>
    </div>
  `
    : '';

  // 2. Fortschrittsbalken je Studienmodul
  const moduleBarsHtml =
    modules.length === 0
      ? `
    <div style="text-align:center;padding:2.5rem 1rem;" class="text-muted">
      <p style="font-size:0.875rem;font-weight:500;">Noch keine Studienmodule angelegt.</p>
      <button type="button" id="empty-add-module-btn" class="btn btn-primary btn-sm" style="margin-top:0.75rem;">Erstes Lernziel anlegen</button>
    </div>
  `
      : modules
          .map((mod) => {
            const mins = studyLogs
              .filter((l) => l.moduleId === mod.id)
              .reduce((sum, l) => sum + Number(l.minutes || 0), 0);
            const hrs = mins / 60;
            const target = Number(mod.targetHours || 0);
            const pct = target > 0 ? Math.min(100, Math.round((hrs / target) * 100)) : 0;
            const isLow = pct < 25 && mod.status !== 'done';
            const statusBadge =
              mod.status === 'done'
                ? '<span class="badge badge-primary">Erreicht</span>'
                : mod.status === 'in_progress'
                  ? '<span class="badge badge-accent">In Arbeit</span>'
                  : '<span class="badge badge-muted">Offen</span>';

            return `
      <div class="list-item" style="display:block;">
        <div class="section-header" style="margin-bottom:0.5rem;">
          <div class="filter-group min-w-0">
            <span class="dot" style="background:${SecurityUtils.sanitizeColor(mod.color)};"></span>
            <strong class="truncate" style="font-size:0.875rem;">${SecurityUtils.escapeHtml(mod.title)}</strong>
            ${statusBadge}
          </div>
          <span class="tabular-nums ${isLow ? 'text-accent' : 'text-heading'}" style="font-size:0.75rem;font-weight:700;">
            ${hrs.toFixed(1).replace('.', ',')} / ${target} Std. (${pct} %)
          </span>
        </div>
        <div class="progress-track ${isLow ? 'is-low' : ''}">
          <div class="progress-fill" style="width:${pct}%;background:${SecurityUtils.sanitizeColor(mod.color)};"></div>
        </div>
        <div class="section-header text-muted" style="margin-top:0.5rem;font-size:0.7rem;">
          <span class="text-muted">${SecurityUtils.escapeHtml(mod.examType)} · ${Number(mod.ects)} ECTS</span>
          <span class="text-muted">Zieltermin: ${DateUtils.formatDE(mod.dueDate)}</span>
        </div>
      </div>
    `;
          })
          .join('');

  // 3. Nächste 5 offenen oder überfälligen Lernblöcke
  const nextTasks = planItems
    .filter((p) => p.status !== 'done')
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  const nextTasksHtml =
    nextTasks.length === 0
      ? '<p class="section-subtitle" style="text-align:center;padding:1.5rem 0;">Aktuell keine offenen Lerneinheiten geplant.</p>'
      : nextTasks
          .map((item) => {
            const mod = modules.find((m) => m.id === item.moduleId);
            const isOverdue = item.date < today;
            return `
      <div class="list-item ${isOverdue ? 'list-item-overdue' : ''}" style="flex-wrap:nowrap;">
        <div class="min-w-0">
          <div style="display:flex;align-items:center;gap:0.45rem;">
            <span class="dot dot-sm" style="background:${SecurityUtils.sanitizeColor(mod?.color)};"></span>
            <p class="truncate" style="font-size:0.875rem;font-weight:600;">${SecurityUtils.escapeHtml(item.title)}</p>
          </div>
          <p class="section-subtitle">
            <span class="${isOverdue ? 'text-accent' : ''}" style="${isOverdue ? 'font-weight:600;' : ''}">${isOverdue ? 'Überfällig: ' : ''}${DateUtils.formatDE(item.date)}</span>
            · ${SecurityUtils.escapeHtml(mod?.code || mod?.title || 'Modul')} · ${DateUtils.formatDurationHM(item.plannedMinutes)}
          </p>
        </div>
        <button type="button" data-start-plan="${SecurityUtils.sanitizeId(item.id)}"
          class="dash-start-plan btn btn-sm ${isOverdue ? 'btn-accent' : 'btn-soft'} shrink-0"
          title="Stoppuhr für diese Einheit starten" aria-label="Stoppuhr starten">
          <i class="fa-solid fa-play" aria-hidden="true"></i>
        </button>
      </div>
    `;
          })
          .join('');

  SecurityUtils.setSafeHtml(
    container,
    `
    ${bannerHtml}

    <div class="grid-kpi">
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Gesamt-Lernzeit</span>
          <div class="kpi-icon"><i class="fa-solid fa-clock" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${totalLoggedHours.toFixed(1).replace('.', ',')} Std.</p>
        <p class="kpi-sub tabular-nums">von ${totalPlannedHours} Std. geplant (<strong class="text-accent">${overallPct} %</strong>)</p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Erreichte Lernziele</span>
          <div class="kpi-icon"><i class="fa-solid fa-trophy" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${doneGoalsCount} / ${totalGoalsCount}</p>
        <p class="kpi-sub">Endziele &amp; Zwischenziele abgeschlossen</p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Letzte Aktivität</span>
          <div class="kpi-icon ${inactivityActive ? 'is-accent' : ''}"><i class="fa-solid fa-fire" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums ${inactivityActive ? 'text-accent' : ''}">
          ${evalRes.lastLogDate ? (evalRes.daysSinceLastActivity === 0 ? 'Heute' : `vor ${evalRes.daysSinceLastActivity} T.`) : 'Keine'}
        </p>
        <p class="kpi-sub">${uniqueStudyDays} aktive Lerntage dokumentiert</p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Nächste Deadline</span>
          <div class="kpi-icon is-accent"><i class="fa-solid fa-flag-checkered" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">
          ${nextDeadline ? (nextDays >= 0 ? `in ${nextDays} Tagen` : 'Überfällig') : 'Alle erledigt'}
        </p>
        <p class="kpi-sub truncate">
          ${nextDeadline ? `${SecurityUtils.escapeHtml(nextDeadline.title)} (${DateUtils.formatDE(nextDeadline.dueDate)})` : 'Keine offenen Prüfungen'}
        </p>
      </div>
    </div>

    <div class="grid-2">
      <div class="card card-lg">
        <div style="margin-bottom:1rem;">
          <h3 class="section-title">Soll-Ist-Vergleich pro Modul</h3>
          <p class="section-subtitle">Geplanter Ziel-Workload vs. tatsächlich erfasste Lernstunden</p>
        </div>
        <div class="chart-wrap">
          ${modules.length > 0 ? '<canvas id="chart-module-comparison"></canvas>' : '<div class="chart-fallback">Legen Sie Module an, um den Soll-Ist-Vergleich zu sehen.</div>'}
        </div>
      </div>

      <div class="card card-lg">
        <div style="margin-bottom:1rem;">
          <h3 class="section-title">6-Monats-Lernverlauf &amp; Kapazität</h3>
          <p class="section-subtitle">Geplante Monatsstunden vs. Ist-Zeit und Kapazitätsgrenze (${capacityHours} Std.)</p>
        </div>
        <div class="chart-wrap">
          <canvas id="chart-6m-overview"></canvas>
        </div>
      </div>
    </div>

    <div class="grid-3-split">
      <div class="card card-lg">
        <div class="section-header" style="margin-bottom:1rem;">
          <div>
            <h3 class="section-title">Fortschritt je Studienmodul</h3>
            <p class="section-subtitle">Direkte Übersicht über Ihren aktuellen Lernstand</p>
          </div>
          <button type="button" id="dash-to-6m-btn" class="link-btn">Grobplanung öffnen →</button>
        </div>
        <div class="item-stack">${moduleBarsHtml}</div>
      </div>

      <div class="card card-lg">
        <div class="section-header" style="margin-bottom:1rem;">
          <div>
            <h3 class="section-title">Anstehende Blöcke</h3>
            <p class="section-subtitle">Offene &amp; überfällige Lerneinheiten</p>
          </div>
          <button type="button" id="dash-to-monthly-btn" class="link-btn">Alle →</button>
        </div>
        <div class="item-stack">${nextTasksHtml}</div>
      </div>
    </div>
  `
  );

  // Event-Listener vor den Charts registrieren
  document.getElementById('banner-reschedule-btn')?.addEventListener('click', () => {
    appState.monthlyState.statusFilter = 'overdue';
    actions.navigateTo('monthly');
  });

  document.getElementById('banner-start-timer-btn')?.addEventListener('click', () => {
    const firstOverdue = evalRes.overdueItems[0];
    const modId = firstOverdue?.moduleId || appState.userData.modules[0]?.id || '';
    StopwatchEngine.start(modId, firstOverdue?.id || '');
    appState.stopwatchTab = 'live';
    actions.navigateTo('stopwatch');
    showToast('Stoppuhr gestartet – viel Erfolg beim Lernen!', 'success');
  });

  document.getElementById('banner-dismiss-btn')?.addEventListener('click', () => {
    appState.readAlertSignature = evalRes.signature;
    actions.refreshAlertsUI();
    actions.rerender();
  });

  document.getElementById('dash-to-6m-btn')?.addEventListener('click', () => actions.navigateTo('planning6m'));
  document.getElementById('dash-to-monthly-btn')?.addEventListener('click', () => actions.navigateTo('monthly'));
  document.getElementById('empty-add-module-btn')?.addEventListener('click', () => Modals.openModuleModal());

  container.querySelectorAll('.dash-start-plan').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = appState.userData.planItems.find((p) => p.id === btn.dataset.startPlan);
      if (!item) return;
      StopwatchEngine.start(item.moduleId, item.id);
      appState.stopwatchTab = 'live';
      actions.navigateTo('stopwatch');
      showToast(`Stoppuhr für „${item.title}“ gestartet.`, 'success');
    });
  });

  // Diagramme (FA-06) zeichnen
  if (modules.length > 0) {
    ChartManager.renderModuleComparison('chart-module-comparison', modules, studyLogs);
  }
  ChartManager.renderSixMonthOverview('chart-6m-overview', appState.userData, planningMonths);
}