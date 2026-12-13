/**
 * Zentraler Einstiegspunkt (Bootstrap) des Lernzeit-Managers (IU · ISEF01).
 * Verdrahtet Session-Verwaltung, Supabase-DataService, persistente Stoppuhr,
 * Modale, App-Shell sowie alle Fachansichten für Planung, Zeiterfassung
 * und Lernzielverwaltung (Iteration 3).
 */
import { DEMO_EMAILS, VIEW_META } from './config.js';
import { AuthService } from './services/authService.js';
import { DataService } from './services/dataService.js';
import { StopwatchEngine } from './services/stopwatchEngine.js';
import { DateUtils } from './utils/dateUtils.js';
import { SecurityUtils, showToast } from './utils/security.js';
import { ThemeManager } from './utils/themeManager.js';
import { Modals } from './components/modals.js';
import { AuthView } from './views/authView.js';
import { renderSixMonthPlanningView } from './views/planning6mView.js';
import { renderMonthlyPlanningView } from './views/monthlyView.js';
import { renderStopwatchView, syncStopwatchDisplay } from './views/stopwatchView.js';
import { renderGoalsView } from './views/goalsView.js';

/** Zentraler Laufzeitzustand der Anwendung. */
const appState = {
  session: null,
  userData: null,
  sessionEpoch: 0,
  currentView: 'planning6m',
  monthlyState: {
    selectedMonth: DateUtils.getCurrentMonthKey(),
    layout: 'weeks',
    moduleFilter: 'all',
    statusFilter: 'all',
  },
  stopwatchTab: 'live',
  historyModuleFilter: 'all',
  goalsFilter: {
    status: 'all',
    moduleId: 'all',
  },
};

/**
 * Erhöht die Sitzungs-Generation bei Login, Logout oder Kontowechsel,
 * damit verspätet eintreffende Antworten älterer Requests verworfen werden (PR2-T02).
 * @returns {number}
 */
function bumpSessionEpoch() {
  appState.sessionEpoch += 1;
  return appState.sessionEpoch;
}

/**
 * Prüft nach asynchronen Abfragen, ob noch exakt dieselbe Benutzersitzung aktiv ist.
 * @param {number} epoch
 * @param {string|null|undefined} userId
 * @returns {boolean}
 */
function isSessionActive(epoch, userId) {
  return (
    epoch === appState.sessionEpoch &&
    Boolean(userId) &&
    appState.session?.user?.id === userId
  );
}

/* =================================================================== */
/* 1. SHELL-HILFSFUNKTIONEN (SIDEBAR, PROFILKOPF, MINI-TIMER & BADGES) */
/* =================================================================== */

/** Schließt die ausklappbare Navigation auf schmalen Bildschirmen. */
function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('is-open');
  document.getElementById('mobile-sidebar-backdrop')?.classList.add('hidden');
}

/**
 * Leert mandantenspezifische Zustände, Filter, Badges und DOM-Inhalte beim
 * Abmelden oder Kontowechsel, damit keine Altdaten stehen bleiben (PR-#2-Fix T02).
 */
function resetTenantState() {
  appState.userData = null;
  appState.monthlyState.moduleFilter = 'all';
  appState.monthlyState.statusFilter = 'all';
  appState.stopwatchTab = 'live';
  appState.historyModuleFilter = 'all';
  appState.goalsFilter = { status: 'all', moduleId: 'all' };

  const mainEl = document.getElementById('main-content');
  if (mainEl) mainEl.replaceChildren();

  const navBadge = document.getElementById('nav-overdue-badge');
  if (navBadge) {
    navBadge.textContent = '0';
    navBadge.classList.add('hidden');
  }

  document.getElementById('topbar-mini-timer')?.classList.add('hidden');
  document.getElementById('nav-timer-dot')?.classList.add('hidden');
  document.getElementById('notif-popover')?.classList.add('hidden');
  document.getElementById('profile-dropdown')?.classList.add('hidden');
}

/** Zeigt während des Mandanten-Abrufs einen neutralen Ladezustand an. */
function renderLoadingState() {
  const container = document.getElementById('main-content');
  if (!container) return;

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="card card-lg">
      <div class="section-header">
        <div>
          <span class="badge badge-primary">Supabase Cloud</span>
          <h3 class="section-title" style="margin-top:0.5rem;">Mandantendaten werden geladen …</h3>
          <p class="section-subtitle" style="margin-top:0.25rem;">
            Module, Planungsmatrix, Stoppuhr und Zeiteinträge werden sicher abgerufen.
          </p>
        </div>
      </div>
    </div>
    `
  );
}

/** Zeigt bei fehlgeschlagenem Datenabruf einen klaren Fehlerhinweis inkl. Neustart-Button (T01). */
function renderLoadErrorState(message) {
  const container = document.getElementById('main-content');
  if (!container) return;

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="card card-lg">
      <div class="section-header">
        <div>
          <span class="badge badge-accent">Datenabruf fehlgeschlagen</span>
          <h3 class="section-title" style="margin-top:0.5rem;">Mandantendaten konnten nicht geladen werden</h3>
          <p class="section-subtitle" style="margin-top:0.25rem;">
            ${SecurityUtils.escapeHtml(message)}
          </p>
        </div>
        <button type="button" id="retry-load-btn" class="btn btn-primary btn-sm">
          <i class="fa-solid fa-rotate-right" aria-hidden="true"></i>
          <span>Erneut versuchen</span>
        </button>
      </div>
    </div>
    `
  );

  document.getElementById('retry-load-btn')?.addEventListener('click', () => {
    if (appState.session) enterApp(appState.session);
  });
}

/**
 * Aktualisiert Benutzer-Initialen, Name, E-Mail, den vierstelligen
 * 6-Monats-Planungszeitraum und die Sichtbarkeit des Demo-Resets.
 */
function updateProfileHeader() {
  const email = appState.session?.user?.email || '';
  const name =
    appState.userData?.fullName ||
    appState.session?.user?.user_metadata?.full_name ||
    email.split('@')[0] ||
    'Studierende:r';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  document.getElementById('profile-avatar').textContent = initials || 'U';
  document.getElementById('profile-name-short').textContent = name;
  document.getElementById('profile-fullname').textContent = name;
  document.getElementById('profile-email').textContent = email;

  const horizonEl = document.getElementById('sidebar-horizon-label');
  if (horizonEl) {
    horizonEl.textContent = DateUtils.formatHorizonRange(
      appState.userData?.settings?.planningStartMonth
    );
  }

  const resetBtn = document.getElementById('profile-reset-demo-btn');
  if (resetBtn) {
    resetBtn.classList.toggle('hidden', !DEMO_EMAILS.includes(email.toLowerCase()));
  }
}

/** Aktualisiert den Zähler überfälliger Lernblöcke in der linken Navigation. */
function updateOverdueBadge() {
  const navBadge = document.getElementById('nav-overdue-badge');
  if (!navBadge) return;

  if (!appState.userData) {
    navBadge.textContent = '0';
    navBadge.classList.add('hidden');
    return;
  }

  const today = DateUtils.getTodayISO();
  const overdueCount = (appState.userData.planItems || []).filter(
    (item) => item.status !== 'done' && DateUtils.isValidISO(item.date) && item.date < today
  ).length;

  if (overdueCount > 0) {
    navBadge.textContent = String(overdueCount);
    navBadge.classList.remove('hidden');
  } else {
    navBadge.classList.add('hidden');
  }
}

/**
 * Synchronisiert den Mini-Timer in der Topbar, den Aktivitäts-Punkt in der
 * Sidebar und die große Stoppuhr-Anzeige in Ansicht 4.
 * @param {object} swState
 * @param {number} elapsedMs
 */
function updateStopwatchUI(swState, elapsedMs) {
  const formatted = DateUtils.formatStopwatch(elapsedMs);
  const active = StopwatchEngine.hasActiveSession();

  const miniBtn = document.getElementById('topbar-mini-timer');
  const miniDot = document.getElementById('topbar-mini-dot');
  const navDot = document.getElementById('nav-timer-dot');

  if (active) {
    miniBtn?.classList.remove('hidden');
    const timeEl = document.getElementById('topbar-mini-time');
    if (timeEl) timeEl.textContent = formatted;
    const mod = appState.userData?.modules.find((m) => m.id === swState.moduleId);
    const modEl = document.getElementById('topbar-mini-mod');
    if (modEl) modEl.textContent = mod ? `· ${mod.code || mod.title}` : '';
    if (miniDot) {
      miniDot.className = swState.isRunning ? 'dot dot-sm dot-pulse' : 'dot dot-sm';
      miniDot.style.background = 'var(--accent)';
    }
    navDot?.classList.toggle('hidden', !swState.isRunning);
  } else {
    miniBtn?.classList.add('hidden');
    navDot?.classList.add('hidden');
  }

  syncStopwatchDisplay(swState, elapsedMs);
}

/* =================================================================== */
/* 2. ANSICHTSSTEUERUNG & ÜBERGANGSANSICHT FÜR PR #5 (DASHBOARD)       */
/* =================================================================== */

/**
 * Rendert die Übergangsansicht für das Dashboard bis zur Integration von
 * Chart.js und der Inaktivitätserkennung in PR #5.
 */
function renderDashboardPlaceholder() {
  const container = document.getElementById('main-content');
  if (!container || !appState.userData) return;

  const email = appState.session?.user?.email || '';
  const name = appState.userData.fullName || email;
  const { settings, modules, planItems, studyLogs } = appState.userData;
  const totalLoggedMinutes = studyLogs.reduce((sum, l) => sum + Number(l.minutes || 0), 0);
  const isDemo = DEMO_EMAILS.includes(email.toLowerCase());

  SecurityUtils.setSafeHtml(
    container,
    `
    <div class="grid-kpi">
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Authentifizierter Mandant</span>
          <div class="kpi-icon"><i class="fa-solid fa-user-shield" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value truncate" style="font-size:1.15rem;">${SecurityUtils.escapeHtml(name)}</p>
        <p class="kpi-sub truncate">${SecurityUtils.escapeHtml(email)}</p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Studienmodule (RLS)</span>
          <div class="kpi-icon"><i class="fa-solid fa-book-open" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${modules.length}</p>
        <p class="kpi-sub">Monatsbudget: <strong>${settings.monthlyCapacityHours} Std.</strong></p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Geplante Lernblöcke</span>
          <div class="kpi-icon is-accent"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${planItems.length}</p>
        <p class="kpi-sub">Inaktivitäts-Schwelle: <strong>${settings.inactivityThresholdDays} Tage</strong></p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Erfasste Lernzeit</span>
          <div class="kpi-icon"><i class="fa-solid fa-clock" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${DateUtils.formatHours(totalLoggedMinutes)}</p>
        <p class="kpi-sub">${studyLogs.length} Buchungen in Supabase</p>
      </div>
    </div>

    <div class="card card-lg">
      <div class="section-header">
        <div>
          <span class="badge badge-accent">Iteration 3 aktiv · FA-01 bis FA-05 produktiv</span>
          <h3 class="section-title" style="margin-top:0.5rem;">
            Dashboard-Diagramme &amp; Inaktivitätswarnungen folgen in PR #5
          </h3>
          <p class="section-subtitle" style="margin-top:0.25rem;">
            Planung, reload-feste Stoppuhr, Nachbuchung, Lern-Log und Lernzielverwaltung arbeiten live gegen Supabase PostgreSQL.
          </p>
        </div>
        <div class="filter-group">
          <button type="button" id="skeleton-to-stopwatch-btn" class="btn btn-primary btn-sm">
            Zur Stoppuhr
          </button>
          <button type="button" id="skeleton-to-goals-btn" class="btn btn-secondary btn-sm">
            Zu den Lernzielen
          </button>
          ${
            isDemo
              ? `<button type="button" id="skeleton-reset-btn" class="btn btn-secondary btn-sm">
                   <i class="fa-solid fa-rotate-left text-accent" aria-hidden="true"></i>
                   <span>Demo-Reset</span>
                 </button>`
              : ''
          }
        </div>
      </div>
    </div>
  `
  );

  document.getElementById('skeleton-to-stopwatch-btn')?.addEventListener('click', () => navigateTo('stopwatch'));
  document.getElementById('skeleton-to-goals-btn')?.addEventListener('click', () => navigateTo('goals'));
  document.getElementById('skeleton-reset-btn')?.addEventListener('click', handleDemoReset);
}

/** Rendert die aktuell ausgewählte Hauptansicht in #main-content. */
function renderCurrentView() {
  const container = document.getElementById('main-content');
  if (!container || !appState.userData) return;

  const actions = {
    isSessionActive: (epoch, userId) => isSessionActive(epoch, userId),
    rerender: () => renderCurrentView(),
    onDataChanged: () => {
      updateProfileHeader();
      updateOverdueBadge();
      renderCurrentView();
    },
    onStartTimerForPlan: (item) => {
      navigateTo('stopwatch');
      showToast(
        `Live-Stoppuhr für „${item.title}“ wird mit PR #4 freigeschaltet.`,
        'info'
      );
    },
  };

  if (appState.currentView === 'planning6m') {
    renderSixMonthPlanningView(container, appState, actions);
  } else if (appState.currentView === 'monthly') {
    renderMonthlyPlanningView(container, appState, actions);
  } else {
    renderSkeletonView();
  }
}

/**
 * Zentrale Aktualisierung nach jeder Datenbankänderung: prüft auch, ob die
 * laufende Stoppuhr noch auf ein existierendes Modul zeigt.
 */
function handleDataUpdated() {
  if (appState.userData) {
    const stoppedTimer = StopwatchEngine.syncWithModules(appState.userData.modules);
    if (stoppedTimer) {
      showToast('Aktive Stoppuhr wurde beendet, da das zugehörige Modul gelöscht wurde.', 'info');
    }
  }
  updateProfileHeader();
  updateOverdueBadge();
  renderCurrentView();
  updateStopwatchUI(StopwatchEngine.state, StopwatchEngine.getElapsedMs());
}

/** Rendert die aktuell ausgewählte Hauptansicht in #main-content. */
function renderCurrentView() {
  const container = document.getElementById('main-content');
  if (!container || !appState.userData) return;

  const actions = {
    isSessionActive: (epoch, userId) => isSessionActive(epoch, userId),
    rerender: () => renderCurrentView(),
    onDataChanged: () => handleDataUpdated(),
    onStartTimerForPlan: (item) => {
      StopwatchEngine.start(item.moduleId, item.id);
      appState.stopwatchTab = 'live';
      navigateTo('stopwatch');
      showToast(`Stoppuhr für „${item.title}“ gestartet.`, 'success');
    },
  };

  if (appState.currentView === 'planning6m') {
    renderSixMonthPlanningView(container, appState, actions);
  } else if (appState.currentView === 'monthly') {
    renderMonthlyPlanningView(container, appState, actions);
  } else if (appState.currentView === 'stopwatch') {
    renderStopwatchView(container, appState, actions);
  } else if (appState.currentView === 'goals') {
    renderGoalsView(container, appState, actions);
  } else {
    renderDashboardPlaceholder();
  }
}

/**
 * Wechselt die aktive Ansicht, aktualisiert Topbar-Titel und markiert den Sidebar-Button.
 * @param {'dashboard'|'planning6m'|'monthly'|'stopwatch'|'goals'} view
 */
function navigateTo(view) {
  if (!VIEW_META[view]) return;
  appState.currentView = view;
  closeMobileSidebar();

  document.getElementById('topbar-title').textContent = VIEW_META[view].title;
  document.getElementById('topbar-subtitle').textContent = VIEW_META[view].subtitle;

  document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === view);
  });

  renderCurrentView();
  updateStopwatchUI(StopwatchEngine.state, StopwatchEngine.getElapsedMs());
}

/**
 * Setzt die Daten des angemeldeten Demo-Accounts über die geschützte Datenbank-RPC
 * tagesaktuell zurück und lädt anschließend Daten sowie Timer-Zustand neu.
 */
async function handleDemoReset() {
  const userId = appState.session?.user?.id;
  if (!userId) return;
  const epoch = appState.sessionEpoch;

  const ok = await Modals.confirm(
    'Demo-Daten zurücksetzen?',
    'Alle Daten dieses Demo-Accounts werden tagesaktuell auf den Ausgangszustand zurückgesetzt.',
    'Zurücksetzen'
  );
  if (!ok || !isSessionActive(epoch, userId)) return;

  try {
    const res = await AuthService.resetMyDemoData();
    if (!isSessionActive(epoch, userId)) return;

    const [freshData] = await Promise.all([
      DataService.getUserData(userId),
      StopwatchEngine.load(userId),
    ]);
    if (!isSessionActive(epoch, userId)) return;

    appState.userData = freshData;
    handleDataUpdated();
    showToast(res?.message || 'Demo-Daten wurden wiederhergestellt.', 'success');
  } catch (err) {
    if (!isSessionActive(epoch, userId)) return;
    showToast(err.message || 'Demo-Reset fehlgeschlagen.', 'error');
  }
}

/* =================================================================== */
/* 3. SESSION-WECHSEL & SHELL-EVENTS                                   */
/* =================================================================== */

/** Blendet die geschützte App-Shell aus, invalidiert laufende Requests und löst den Timer-Takt. */
function showAuthScreen() {
  bumpSessionEpoch();
  StopwatchEngine.detach();
  appState.session = null;
  resetTenantState();
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('auth-view')?.classList.remove('hidden');
}

/**
 * Lädt nach erfolgreichem Login den Mandanten-Datenbestand und einen ggf.
 * laufenden serverseitigen Timer aus Supabase und öffnet die Anwendung.
 * Verspätete Antworten vorheriger Konten werden über sessionEpoch verworfen (PR2-T02).
 * @param {object|null} session - Aktive Supabase-Session.
 */
async function enterApp(session) {
  if (!session?.user?.id) {
    showAuthScreen();
    return;
  }

  const userId = session.user.id;
  const epoch = bumpSessionEpoch();

  StopwatchEngine.detach();
  appState.session = session;
  resetTenantState();
  updateProfileHeader();

  appState.session = session;
  appState.userData = null;
  document.getElementById('auth-view')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');
  renderLoadingState();

  try {
    const [userData] = await Promise.all([
      DataService.getUserData(userId),
      StopwatchEngine.load(userId),
    ]);
    if (!isSessionActive(epoch, userId)) return;

    appState.userData = userData;

    const months = DateUtils.generatePlanningMonths(userData.settings.planningStartMonth);
    const todayMonth = DateUtils.getCurrentMonthKey();
    appState.monthlyState.selectedMonth = months.some((m) => m.key === todayMonth)
      ? todayMonth
      : months[0].key;
  } catch (err) {
    if (!isSessionActive(epoch, userId)) return;
    console.error('Fehler beim Laden der Mandantendaten:', err);
    const msg = err.message || 'Mandantendaten konnten nicht geladen werden.';
    showToast(msg, 'error');
    renderLoadErrorState(msg);
    return;
  }

  if (!isSessionActive(epoch, userId)) return;
  updateProfileHeader();
  updateOverdueBadge();
  navigateTo(appState.currentView || 'planning6m');
}

/**
 * Bindet alle statischen Klick-Events der App-Shell (Navigation, Theme-Switch,
 * Schnellzugriffe, Mini-Timer, Popover, Profilmenü und Abmeldung).
 */
function bindShellEvents() {
  document.querySelectorAll('.theme-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => ThemeManager.toggle());
  });

  document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.view));
  });

  // Mobile Sidebar öffnen und schließen
  document.getElementById('open-mobile-sidebar')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.add('is-open');
    document.getElementById('mobile-sidebar-backdrop')?.classList.remove('hidden');
  });
  document.getElementById('close-mobile-sidebar')?.addEventListener('click', closeMobileSidebar);
  document.getElementById('mobile-sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

  // Globale Schnellzugriffe in der Topbar (QA-02: max. 1–2 Klicks)
  document.getElementById('quick-start-stopwatch')?.addEventListener('click', () => {
    if (!StopwatchEngine.state.isRunning && appState.userData?.modules.length > 0) {
      const mId = StopwatchEngine.state.moduleId || appState.userData.modules[0].id;
      StopwatchEngine.start(mId, StopwatchEngine.state.planItemId || '');
      showToast('Stoppuhr direkt gestartet.', 'success');
    }
    appState.stopwatchTab = 'live';
    navigateTo('stopwatch');
  });

  document.getElementById('topbar-mini-timer')?.addEventListener('click', () => {
    appState.stopwatchTab = 'live';
    navigateTo('stopwatch');
  });

  document.getElementById('quick-add-module')?.addEventListener('click', () => {
    Modals.openModuleModal();
  });

  // Einstellungen über Sidebar oder Profilmenü öffnen
  document.getElementById('open-settings-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    Modals.openSettingsModal();
  });
  document.getElementById('profile-settings-btn')?.addEventListener('click', () => {
    document.getElementById('profile-dropdown')?.classList.add('hidden');
    Modals.openSettingsModal();
  });

  // Glocken-Popover und Profil-Dropdown gegenseitig schließen
  const notifPop = document.getElementById('notif-popover');
  const profDrop = document.getElementById('profile-dropdown');
  const bellBtn = document.getElementById('notif-bell-btn');
  const profBtn = document.getElementById('profile-menu-btn');

  bellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    profDrop?.classList.add('hidden');
    profBtn?.setAttribute('aria-expanded', 'false');
    const open = notifPop?.classList.toggle('hidden') === false;
    bellBtn.setAttribute('aria-expanded', String(open));
  });

  profBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    notifPop?.classList.add('hidden');
    bellBtn?.setAttribute('aria-expanded', 'false');
    const open = profDrop?.classList.toggle('hidden') === false;
    profBtn.setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('click', (e) => {
    if (notifPop && !notifPop.contains(e.target)) {
      notifPop.classList.add('hidden');
      bellBtn?.setAttribute('aria-expanded', 'false');
    }
    if (profDrop && !profDrop.contains(e.target)) {
      profDrop.classList.add('hidden');
      profBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  document.getElementById('profile-reset-demo-btn')?.addEventListener('click', () => {
    profDrop?.classList.add('hidden');
    handleDemoReset();
  });

  document.getElementById('profile-logout-btn')?.addEventListener('click', async () => {
    profDrop?.classList.add('hidden');
    bumpSessionEpoch();
    StopwatchEngine.detach();
    try {
      await AuthService.signOut();
      showAuthScreen();
      showToast('Erfolgreich abgemeldet.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

/* =================================================================== */
/* 4. BOOTSTRAP (ANWENDUNGSSTART)                                      */
/* =================================================================== */

/**
 * Initialisiert Theme, Modale, Stoppuhr-Observer, Shell sowie AuthView und
 * prüft beim Laden auf eine bestehende Supabase-Session.
 */
async function bootstrap() {
  ThemeManager.init();

  Modals.init({
    getUserId: () => appState.session?.user?.id || null,
    getSessionEpoch: () => appState.sessionEpoch,
    isSessionActive: (epoch, userId) => isSessionActive(epoch, userId),
    getUserData: () => appState.userData,
    setUserData: (data) => {
      appState.userData = data;
    },
    onPlanItemSaved: (dateISO) => {
      if (DateUtils.isValidISO(dateISO)) {
        appState.monthlyState.selectedMonth = dateISO.slice(0, 7);
      }
    },
    onDataMutated: () => {
      handleDataUpdated();
    },
  });

  StopwatchEngine.subscribe((swState, elapsedMs) => {
    updateStopwatchUI(swState, elapsedMs);
  });

  bindShellEvents();
  AuthView.init(enterApp);

  if (!AuthService.isReady()) {
    showAuthScreen();
    return;
  }

  try {
    const session = await AuthService.getSession();
    if (session) {
      await enterApp(session);
    } else {
      showAuthScreen();
    }

    AuthService.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT') {
        showAuthScreen();
      } else if (event === 'SIGNED_IN' && nextSession?.user?.id !== appState.session?.user?.id) {
        enterApp(nextSession);
      }
    });
  } catch (err) {
    console.error('Startfehler:', err);
    showAuthScreen();
    showToast('Anwendung konnte keine Verbindung zu Supabase herstellen.', 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  bootstrap();
});