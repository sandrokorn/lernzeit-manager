/**
 * Ansicht 5: Lernziele & Erfolge (FA-05).
 * Ermöglicht das Abhaken übergeordneter Modul-Endziele sowie überprüfbarer
 * Zwischenziele (Meilensteine) aus der Monatsplanung inkl. Abschlussdatum.
 */
import { DataService } from '../services/dataService.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils, showToast } from '../utils/security.js';
import { Modals } from '../components/modals.js';

/**
 * Rendert die Zielerreichungs-Übersicht in den Hauptcontainer.
 * @param {HTMLElement} container
 * @param {{ session: object, userData: object, sessionEpoch?: number, goalsFilter: { status: string, moduleId: string } }} appState
 * @param {{ rerender: () => void, onDataChanged: () => void, isSessionActive?: (epoch: number, userId: string) => boolean }} actions
 */
export function renderGoalsView(container, appState, actions) {
  const userId = appState.session?.user?.id;
  const { modules, planItems } = appState.userData;
  const { status, moduleId } = appState.goalsFilter;

  const isCurrent = (epoch) =>
    typeof actions.isSessionActive === 'function'
      ? actions.isSessionActive(epoch, userId)
      : appState.session?.user?.id === userId;

  const filteredModules = modules
    .filter((m) => moduleId === 'all' || m.id === moduleId)
    .filter((m) => status === 'all' || m.status === status);

  const milestones = planItems
    .filter((p) => p.isMilestone)
    .filter((p) => moduleId === 'all' || p.moduleId === moduleId)
    .filter((p) => {
      if (status === 'all') return true;
      if (status === 'done') return p.status === 'done';
      if (status === 'open') return p.status !== 'done';
      // Zwischenziele kennen nur 'open' oder 'done' (nicht 'in_progress')
      return false;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const endGoalsHtml =
    filteredModules.length === 0
      ? '<p class="section-subtitle" style="text-align:center;padding:1.5rem 0;">Keine Endziele für die aktuelle Filterung.</p>'
      : filteredModules
          .map((mod) => {
            const isDone = mod.status === 'done';
            const safeId = SecurityUtils.sanitizeId(mod.id);
            return `
        <div class="list-item ${isDone ? 'list-item-done' : ''}">
          <div class="list-item-main">
            <span class="dot" style="margin-top:0.3rem;background:${SecurityUtils.sanitizeColor(mod.color)};"></span>
            <div class="list-item-body">
              <p class="list-item-title" style="font-weight:700;">${SecurityUtils.escapeHtml(mod.title)}</p>
              <p class="section-subtitle">
                ${SecurityUtils.escapeHtml(mod.examType)} · ${Number(mod.ects)} ECTS · Zieltermin: ${DateUtils.formatDE(mod.dueDate)}
                ${isDone && mod.completedAt ? ` · <strong class="text-heading">Erreicht am ${DateUtils.formatDE(mod.completedAt)}</strong>` : ''}
              </p>
            </div>
          </div>
          <select data-goal-mod-status="${safeId}" class="goal-mod-status form-input form-input-sm shrink-0" style="font-weight:600;" aria-label="Status für ${SecurityUtils.escapeHtml(mod.title)}">
            <option value="open" ${mod.status === 'open' ? 'selected' : ''}>Offen</option>
            <option value="in_progress" ${mod.status === 'in_progress' ? 'selected' : ''}>In Arbeit</option>
            <option value="done" ${mod.status === 'done' ? 'selected' : ''}>Erreicht ✓</option>
          </select>
        </div>
      `;
          })
          .join('');

  const milestonesEmptyText =
    status === 'in_progress'
      ? 'Zwischenziele verwenden nur die Zustände „Offen“ und „Erreicht“ – wählen Sie „Alle Ziele“ oder „Offen“.'
      : 'Keine Zwischenziele für die aktuelle Filterung.';

  const milestonesHtml =
    milestones.length === 0
      ? `<p class="section-subtitle" style="text-align:center;padding:1.5rem 0;">${milestonesEmptyText}</p>`
      : milestones
          .map((ms) => {
            const mod = modules.find((m) => m.id === ms.moduleId);
            const isDone = ms.status === 'done';
            const safeId = SecurityUtils.sanitizeId(ms.id);
            return `
        <div class="list-item ${isDone ? 'list-item-done' : ''}">
          <div class="list-item-main">
            <button type="button" data-toggle-ms="${safeId}"
              class="toggle-ms-btn check-btn ${isDone ? 'is-checked' : ''}"
              aria-label="Zwischenziel ${SecurityUtils.escapeHtml(ms.title)} umschalten">
              ${isDone ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}
            </button>
            <div class="list-item-body">
              <p class="list-item-title ${isDone ? 'line-through' : ''}">${SecurityUtils.escapeHtml(ms.title)}</p>
              <p class="section-subtitle">
                ${SecurityUtils.escapeHtml(mod?.title || 'Modul')} · Geplant: ${DateUtils.formatDE(ms.date)}
                ${isDone && ms.completedAt ? ` · <strong class="text-heading">Abgehakt am ${DateUtils.formatDE(ms.completedAt)}</strong>` : ''}
              </p>
            </div>
          </div>
          <span class="badge ${isDone ? 'badge-primary' : 'badge-accent'} shrink-0">
            ${isDone ? 'Erreicht' : 'Offen'}
          </span>
        </div>
      `;
          })
          .join('');

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="filter-bar">
      <div class="filter-group">
        ${[
          { id: 'all', label: 'Alle Ziele' },
          { id: 'open', label: 'Offen' },
          { id: 'in_progress', label: 'In Arbeit' },
          { id: 'done', label: 'Erreicht' },
        ]
          .map(
            (st) => `
          <button type="button" data-gf-status="${st.id}" class="gf-status-btn chip ${status === st.id ? 'is-active' : ''}">
            ${st.label}
          </button>
        `
          )
          .join('')}

        <select id="gf-mod-select" class="form-input form-input-sm">
          <option value="all">Alle Module</option>
          ${modules
            .map(
              (m) =>
                `<option value="${SecurityUtils.sanitizeId(m.id)}" ${moduleId === m.id ? 'selected' : ''}>${SecurityUtils.escapeHtml(m.title)}</option>`
            )
            .join('')}
        </select>
      </div>

      <button type="button" id="goals-add-ms-btn" class="btn btn-primary btn-sm">
        <i class="fa-solid fa-plus" style="color:var(--accent-light);" aria-hidden="true"></i>
        <span>Neues Zwischenziel</span>
      </button>
    </div>

    <div class="card card-lg">
      <div style="margin-bottom:1rem;">
        <h3 class="section-title">Übergeordnete Endziele (Module &amp; Prüfungen)</h3>
        <p class="section-subtitle">Haken Sie bestandene Klausuren, eingereichte Projektberichte und abgeschlossene Module ab.</p>
      </div>
      <div class="item-stack">${endGoalsHtml}</div>
    </div>

    <div class="card card-lg">
      <div style="margin-bottom:1rem;">
        <h3 class="section-title">Überprüfbare Zwischenziele (Meilensteine)</h3>
        <p class="section-subtitle">Etappenziele aus Ihrer Monats-Detailplanung mit Datumsstempel beim Abschluss.</p>
      </div>
      <div class="item-stack">${milestonesHtml}</div>
    </div>
  `
  );

  // Filter-Events
  container.querySelectorAll('.gf-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.goalsFilter.status = btn.dataset.gfStatus;
      actions.rerender();
    });
  });

  document.getElementById('gf-mod-select')?.addEventListener('change', (e) => {
    appState.goalsFilter.moduleId = e.target.value;
    actions.rerender();
  });

  document.getElementById('goals-add-ms-btn')?.addEventListener('click', () => {
    Modals.openPlanItemModal(null, true);
  });

  // Endziel-Status (Modul) direkt in Supabase aktualisieren
  container.querySelectorAll('.goal-mod-status').forEach((sel) => {
    sel.addEventListener('change', async () => {
      if (!userId) return;
      const mod = appState.userData?.modules.find((m) => m.id === sel.dataset.goalModStatus);
      if (!mod) return;
      const epoch = appState.sessionEpoch;

      try {
        sel.disabled = true;
        const updated = await DataService.updateModuleStatus(userId, mod.id, sel.value);
        if (!isCurrent(epoch)) return;
        appState.userData = updated;
        actions.onDataChanged();
        showToast(`Status für „${mod.title}“ aktualisiert.`, 'success');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Status konnte nicht aktualisiert werden.', 'error');
        actions.rerender();
      }
    });
  });

  // Zwischenziel (Meilenstein) abhaken oder wieder öffnen
  container.querySelectorAll('.toggle-ms-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!userId) return;
      const item = appState.userData?.planItems.find((p) => p.id === btn.dataset.toggleMs);
      if (!item) return;
      const epoch = appState.sessionEpoch;

      try {
        const res = await DataService.togglePlanItemStatus(userId, item.id, item.status);
        if (!isCurrent(epoch)) return;
        appState.userData = res.data;
        actions.onDataChanged();
        showToast(res.isDone ? 'Zwischenziel erreicht!' : 'Zwischenziel wieder geöffnet.', 'success');
      } catch (err) {
        if (!isCurrent(epoch)) return;
        showToast(err.message || 'Zwischenziel konnte nicht aktualisiert werden.', 'error');
      }
    });
  });
}
