/**
 * Kapselt alle Chart.js-Visualisierungen (FA-06) im Farbschema "Ozean".
 * Liest die jeweils aktiven Light-/Dark-Mode-Farbvariablen über den ThemeManager aus,
 * räumt Canvas-Instanzen bei Ansichts-Wechseln sauber auf und zeigt bei fehlendem
 * Chart.js-CDN einen verständlichen Fallback-Hinweis, ohne das Dashboard zu blockieren.
 */
import { ThemeManager } from './themeManager.js';

/**
 * Ersetzt ein Canvas-Element bei blockiertem CDN oder fehlendem Chart.js durch eine
 * reine DOM-Meldung (ohne innerHTML).
 * @param {HTMLCanvasElement} canvasEl
 * @param {string} reason
 */
function renderChartFallback(canvasEl, reason) {
  const parent = canvasEl.parentElement;
  if (!parent) return;
  parent.replaceChildren();

  const box = document.createElement('div');
  box.className = 'chart-fallback';

  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-chart-column';
  icon.style.fontSize = '1.5rem';
  icon.setAttribute('aria-hidden', 'true');

  const title = document.createElement('strong');
  title.textContent = 'Diagramm aktuell nicht verfügbar';

  const desc = document.createElement('span');
  desc.textContent = reason;

  box.append(icon, title, desc);
  parent.appendChild(box);
}

export const ChartManager = {
  /** @type {Record<string, any>} */
  instances: {},

  /** Zerstört alle aktiven Chart.js-Instanzen vor einem Ansichts- oder Theme-Wechsel. */
  destroyAll() {
    Object.values(this.instances).forEach((chart) => {
      if (chart && typeof chart.destroy === 'function') {
        chart.destroy();
      }
    });
    this.instances = {};
  },

  /**
   * Liest die aktuellen Chart-Farbvariablen aus dem aktiven Light-/Dark-Theme aus.
   * @returns {Record<string, string>}
   */
  getThemeColors() {
    return {
      grid: ThemeManager.getToken('--chart-grid') || '#E5EEF5',
      text: ThemeManager.getToken('--chart-text') || '#476075',
      planned: ThemeManager.getToken('--chart-planned') || '#BAE0F5',
      actual: ThemeManager.getToken('--chart-actual') || '#0369A1',
      low: ThemeManager.getToken('--chart-low') || '#EA580C',
      line: ThemeManager.getToken('--chart-line') || '#EA580C',
      tooltipBg: ThemeManager.getToken('--tooltip-bg') || '#0C2D48',
      accentBorder: ThemeManager.getToken('--accent-border') || '#FBC7A8',
    };
  },

  /**
   * Diagramm 1: Soll-Ist-Vergleich pro Studienmodul (gruppiertes Balkendiagramm).
   * Abgeschlossene Module werden unabhängig vom erfassten Stundenanteil nicht mehr orange markiert.
   * @param {string} canvasId
   * @param {Array<object>} modules
   * @param {Array<object>} studyLogs
   */
  renderModuleComparison(canvasId, modules, studyLogs) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (typeof window.Chart !== 'function') {
      renderChartFallback(canvas, 'Chart.js konnte nicht geladen werden (Offline-Modus oder blockiertes CDN).');
      return;
    }
    if (this.instances[canvasId]) this.instances[canvasId].destroy();

    const c = this.getThemeColors();
    const labels = modules.map((m) => (m.code ? m.code : m.title.slice(0, 14)));
    const planned = modules.map((m) => Number(m.targetHours) || 0);
    const actual = modules.map((m) => {
      const mins = studyLogs
        .filter((l) => l.moduleId === m.id)
        .reduce((sum, l) => sum + Number(l.minutes || 0), 0);
      return Number((mins / 60).toFixed(1));
    });

    this.instances[canvasId] = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Geplant (Std.)',
            data: planned,
            backgroundColor: c.planned,
            borderRadius: 6,
            barPercentage: 0.75,
            categoryPercentage: 0.65,
          },
          {
            label: 'Erfasst (Std.)',
            data: actual,
            backgroundColor: actual.map((val, idx) => {
              const mod = modules[idx];
              const target = planned[idx] || 1;
              const isLow = mod?.status !== 'done' && val / target < 0.25;
              return isLow ? c.low : c.actual;
            }),
            borderRadius: 6,
            barPercentage: 0.75,
            categoryPercentage: 0.65,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: c.text,
              boxWidth: 12,
              usePointStyle: true,
              pointStyle: 'rectRounded',
              font: { family: 'Inter', size: 12 },
            },
          },
          tooltip: {
            backgroundColor: c.tooltipBg,
            titleColor: '#FFFFFF',
            bodyColor: '#EDF5FA',
            callbacks: {
              title: (items) => {
                const idx = items[0]?.dataIndex ?? 0;
                return modules[idx]?.title || labels[idx];
              },
              label: (item) => ` ${item.dataset.label}: ${String(item.raw).replace('.', ',')} Std.`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: c.grid },
            ticks: {
              color: c.text,
              font: { family: 'Inter', size: 11 },
              callback: (v) => `${v}h`,
            },
          },
          x: {
            grid: { display: false },
            ticks: {
              color: c.text,
              font: { family: 'Inter', size: 11, weight: '600' },
            },
          },
        },
      },
    });
  },

  /**
   * Diagramm 2: 6-Monats-Lernverlauf (Grobplanung vs. gelernte Ist-Stunden inkl. Kapazitätslinie).
   * Überbuchte Monate werden visuell mit Akzentrahmen hervorgehoben.
   * @param {string} canvasId
   * @param {object} data
   * @param {Array<{ key: string, label: string, fullLabel: string }>} planningMonths
   */
  renderSixMonthOverview(canvasId, data, planningMonths) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (typeof window.Chart !== 'function') {
      renderChartFallback(canvas, 'Chart.js konnte nicht geladen werden (Offline-Modus oder blockiertes CDN).');
      return;
    }
    if (this.instances[canvasId]) this.instances[canvasId].destroy();

    const c = this.getThemeColors();
    const labels = planningMonths.map((m) => m.label);
    const capacity = Number(data.settings?.monthlyCapacityHours || 40);

    const plannedPerMonth = planningMonths.map((pm) =>
      (data.modules || []).reduce(
        (sum, mod) => sum + Number(data.coarsePlan?.[mod.id]?.[pm.key] || 0),
        0
      )
    );

    const actualPerMonth = planningMonths.map((pm) => {
      const mins = (data.studyLogs || [])
        .filter((l) => l.date && l.date.startsWith(pm.key))
        .reduce((sum, l) => sum + Number(l.minutes || 0), 0);
      return Number((mins / 60).toFixed(1));
    });

    const capacityLine = planningMonths.map(() => capacity);

    this.instances[canvasId] = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: 'Grobplanung (Std.)',
            data: plannedPerMonth,
            backgroundColor: plannedPerMonth.map((v) => (v > capacity ? c.accentBorder : c.planned)),
            borderColor: plannedPerMonth.map((v) => (v > capacity ? c.low : 'transparent')),
            borderWidth: plannedPerMonth.map((v) => (v > capacity ? 1.5 : 0)),
            borderRadius: 6,
            order: 2,
          },
          {
            type: 'bar',
            label: 'Gelernte Ist-Std.',
            data: actualPerMonth,
            backgroundColor: c.actual,
            borderRadius: 6,
            order: 1,
          },
          {
            type: 'line',
            label: `Kapazitätsgrenze (${capacity} Std.)`,
            data: capacityLine,
            borderColor: c.line,
            borderWidth: 2,
            borderDash: [6, 4],
            pointRadius: 0,
            fill: false,
            order: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: c.text,
              boxWidth: 12,
              usePointStyle: true,
              font: { family: 'Inter', size: 12 },
            },
          },
          tooltip: {
            backgroundColor: c.tooltipBg,
            titleColor: '#FFFFFF',
            bodyColor: '#EDF5FA',
            callbacks: {
              label: (item) => ` ${item.dataset.label}: ${String(item.raw).replace('.', ',')} Std.`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: c.grid },
            ticks: {
              color: c.text,
              font: { family: 'Inter', size: 11 },
              callback: (v) => `${v}h`,
            },
          },
          x: {
            grid: { display: false },
            ticks: {
              color: c.text,
              font: { family: 'Inter', size: 11, weight: '600' },
            },
          },
        },
      },
    });
  },
};