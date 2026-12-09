/**
 * Zentraler Einstiegspunkt (Bootstrap) des Lernzeit-Managers (IU · ISEF01).
 * Verdrahtet Session-Verwaltung, Supabase-DataService, Modale, App-Shell
 * sowie die produktiven Fachansichten für 6-Monats- und Monatsplanung (Iteration 2).
 */
import { DEMO_EMAILS, VIEW_META } from './config.js';
import { AuthService } from './services/authService.js';
import { DataService } from './services/dataService.js';
import { DateUtils } from './utils/dateUtils.js';
import { SecurityUtils, showToast } from './utils/security.js';
import { ThemeManager } from './utils/themeManager.js';
import { Modals } from './components/modals.js';
import { AuthView } from './views/authView.js';
import { renderSixMonthPlanningView } from './views/planning6mView.js';
import { renderMonthlyPlanningView } from './views/monthlyView.js';

/** Zentraler Laufzeitzustand der Anwendung. */
const appState = {
  session: null,
  userData: null,
  currentView: 'planning6m',
  monthlyState: {
    selectedMonth: DateUtils.getCurrentMonthKey(),
    layout: 'weeks',
    moduleFilter: 'all',
    statusFilter: 'all',
  },
};

/* =================================================================== */
/* 1. SHELL-HILFSFUNKTIONEN (SIDEBAR, PROFILKOPF & BADGES)             */
/* =================================================================== */

/** Schließt die ausklappbare Navigation auf schmalen Bildschirmen. */
function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('is-open');
  document.getElementById('mobile-sidebar-backdrop')?.classList.add('hidden');
}

/**
 * Leert mandantenspezifische Zustände, Filter und DOM-Inhalte beim Abmelden
 * oder Kontowechsel, damit keine Altdaten stehen bleiben (PR-#2-Fix T02).
 */
function resetTenantState() {
  appState.userData = null;
  appState.monthlyState.moduleFilter = 'all';
  appState.monthlyState.statusFilter = 'all';

  const mainEl = document.getElementById('main-content');
  if (mainEl) mainEl.innerHTML = '';

  const navBadge = document.getElementById('nav-overdue-badge');
  if (navBadge) {
    navBadge.textContent = '0';
    navBadge.classList.add('hidden');
  }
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
            Module, Planungsmatrix und Lernblöcke werden sicher abgerufen.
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

/**
 * Aktualisiert den Zähler überfälliger Lernblöcke in der linken Navigation.
 */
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

/* =================================================================== */
/* 2. ANSICHTSSTEUERUNG & ÜBERGANGSANSICHT FÜR PR #4 / PR #5           */
/* =================================================================== */

/**
 * Rendert die Übergangsansicht für noch geplante Module (Stoppuhr, Lernziele,
 * Dashboard) inkl. aktueller Live-Zähler aus dem geladenen Mandanten-Datensatz.
 */
function renderSkeletonView() {
  const container = document.getElementById('main-content');
  if (!container || !appState.userData) return;

  const meta = VIEW_META[appState.currentView] || VIEW_META.dashboard;
  const email = appState.session?.user?.email || '';
  const name = appState.userData.fullName || email;
  const { settings, modules, planItems, studyLogs } = appState.userData;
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
          <span class="kpi-label">Erfasste Zeiteinträge</span>
          <div class="kpi-icon"><i class="fa-solid fa-clock" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${studyLogs.length}</p>
        <p class="kpi-sub"><span class="badge badge-primary">Supabase Cloud Live</span></p>
      </div>
    </div>

    <div class="card card-lg">
      <div class="section-header">
        <div>
          <span class="badge badge-accent">Iteration 2 aktiv · FA-01 bis FA-03 produktiv</span>
          <h3 class="section-title" style="margin-top:0.5rem;">
            Ansicht „${SecurityUtils.escapeHtml(meta.title)}“ folgt in ${SecurityUtils.escapeHtml(meta.prHint)}
          </h3>
          <p class="section-subtitle" style="margin-top:0.25rem;">
            Die 6-Monats-Planung und Monats-Detailplanung arbeiten bereits live gegen Supabase PostgreSQL.
          </p>
        </div>
        <div class="filter-group">
          <button type="button" id="skeleton-to-6m-btn" class="btn btn-primary btn-sm">
            Zur 6-Monats-Planung
          </button>
          <button type="button" id="skeleton-to-monthly-btn" class="btn btn-secondary btn-sm">
            Zur Monatsplanung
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

  document.getElementById('skeleton-to-6m-btn')?.addEventListener('click', () => navigateTo('planning6m'));
  document.getElementById('skeleton-to-monthly-btn')?.addEventListener('click', () => navigateTo('monthly'));
  document.getElementById('skeleton-reset-btn')?.addEventListener('click', handleDemoReset);
}

/** Rendert die aktuell ausgewählte Hauptansicht in #main-content. */
function renderCurrentView() {
  const container = document.getElementById('main-content');
  if (!container || !appState.userData) return;

  const actions = {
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
}

/**
 * Setzt die Daten des angemeldeten Demo-Accounts über die geschützte Datenbank-RPC
 * tagesaktuell zurück und lädt anschließend alle Tabellen neu.
 */
async function handleDemoReset() {
  const userId = appState.session?.user?.id;
  if (!userId) return;

  const ok = await Modals.confirm(
    'Demo-Daten zurücksetzen?',
    'Alle Daten dieses Demo-Accounts werden tagesaktuell auf den Ausgangszustand zurückgesetzt.',
    'Zurücksetzen'
  );
  if (!ok) return;

  try {
    const res = await AuthService.resetMyDemoData();
    appState.userData = await DataService.getUserData(userId);
    updateProfileHeader();
    updateOverdueBadge();
    renderCurrentView();
    showToast(res?.message || 'Demo-Daten wurden wiederhergestellt.', 'success');
  } catch (err) {
    showToast(err.message || 'Demo-Reset fehlgeschlagen.', 'error');
  }
}

/* =================================================================== */
/* 3. SESSION-WECHSEL & SHELL-EVENTS                                   */
/* =================================================================== */

/** Blendet die geschützte App-Shell aus und kehrt zur Login-Ansicht zurück. */
function showAuthScreen() {
  appState.session = null;
  resetTenantState();
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('auth-view')?.classList.remove('hidden');
}

/**
 * Lädt nach erfolgreichem Login den vollständigen Mandanten-Datenbestand aus
 * Supabase und öffnet die Anwendung.
 * @param {object|null} session - Aktive Supabase-Session.
 */
async function enterApp(session) {
  if (!session) {
    showAuthScreen();
    return;
  }

  appState.session = session;
  resetTenantState();
  updateProfileHeader();

  document.getElementById('auth-view')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');
  renderLoadingState();

  try {
    appState.userData = await DataService.getUserData(session.user.id);
    const months = DateUtils.generatePlanningMonths(appState.userData.settings.planningStartMonth);
    const todayMonth = DateUtils.getCurrentMonthKey();
    appState.monthlyState.selectedMonth = months.some((m) => m.key === todayMonth)
      ? todayMonth
      : months[0].key;
  } catch (err) {
    console.error('Fehler beim Laden der Mandantendaten:', err);
    const msg = err.message || 'Mandantendaten konnten nicht geladen werden.';
    showToast(msg, 'error');
    renderLoadErrorState(msg);
    return;
  }

  updateProfileHeader();
  updateOverdueBadge();
  navigateTo(appState.currentView || 'planning6m');
}

/**
 * Bindet alle statischen Klick-Events der App-Shell (Navigation, Theme-Switch,
 * Schnellzugriffe, Popover, Profilmenü und Abmeldung).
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

  // Schnellzugriffe in der Topbar (QA-02)
  document.getElementById('quick-start-stopwatch')?.addEventListener('click', () => {
    navigateTo('stopwatch');
    showToast('Die Live-Stoppuhr (FA-04) wird in PR #4 aktiviert.', 'info');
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
 * Initialisiert Theme, Modale, Shell, AuthView und prüft beim Laden auf eine
 * bestehende Supabase-Session.
 */
async function bootstrap() {
  ThemeManager.init();

  Modals.init({
    getUserId: () => appState.session?.user?.id || null,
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
      updateProfileHeader();
      updateOverdueBadge();
      renderCurrentView();
    },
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