/**
 * Zentraler Einstiegspunkt (Bootstrap) des Lernzeit-Managers (IU · ISEF01).
 * Steuert den Lebenszyklus der Anwendung: Session-Prüfung, Umschalten zwischen
 * Login und App-Shell, Hauptnavigation, Profilmenü sowie das Walking Skeleton
 * zur Live-Verifikation der Supabase-Anbindung (Iteration 1).
 */
import { APP_CONFIG, DEMO_EMAILS, VIEW_META } from './config.js';
import { AuthService } from './services/authService.js';
import { SecurityUtils, showToast } from './utils/security.js';
import { ThemeManager } from './utils/themeManager.js';
import { AuthView } from './views/authView.js';

const MONTHS_SHORT = ['Jan.', 'Feb.', 'Mär.', 'Apr.', 'Mai', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

/** Zentraler Laufzeitzustand der Shell (wird ab PR #3 um die Fachdaten erweitert). */
const appState = {
  session: null,
  profile: null,
  summary: null,
  summaryError: false,
  currentView: 'dashboard',
};

/** Setzt alle mandantenspezifischen Zustände beim Abmelden oder Kontowechsel zurück (T02). */
function resetTenantState() {
  appState.profile = null;
  appState.summary = null;
  appState.summaryError = false;
}

/** @type {((accepted: boolean) => void)|null} */
let activeConfirmResolve = null;

/* =================================================================== */
/* 1. HILFSFUNKTIONEN (CONFIRM-DIALOG & PLANUNGSHORIZONT)              */
/* =================================================================== */

/**
 * Öffnet den barrierefreien Bestätigungsdialog als Ersatz für window.confirm().
 * @param {string} title
 * @param {string} message
 * @param {string} [confirmLabel='Bestätigen']
 * @returns {Promise<boolean>}
 */
function openConfirm(title, message, confirmLabel = 'Bestätigen') {
  const modal = document.getElementById('confirm-modal');
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
  document.getElementById('confirm-ok-btn').textContent = confirmLabel;
  modal?.classList.remove('hidden');
  return new Promise((resolve) => {
    activeConfirmResolve = resolve;
  });
}

/**
 * Schließt den Bestätigungsdialog und löst das zugehörige Promise auf.
 * @param {boolean} accepted
 */
function settleConfirm(accepted) {
  document.getElementById('confirm-modal')?.classList.add('hidden');
  const resolver = activeConfirmResolve;
  activeConfirmResolve = null;
  if (resolver) resolver(accepted);
}

/**
 * Formatiert den 6-Monats-Planungshorizont eindeutig mit vierstelliger Jahreszahl
 * (z. B. 'Dez. 2026 – Mai 2027') für die Sidebar-Anzeige.
 * @param {string|null|undefined} startMonthKey - Startmonat im Format 'JJJJ-MM'.
 * @returns {string}
 */
function formatHorizonLabel(startMonthKey) {
  const now = new Date();
  let year = now.getFullYear();
  let monthIdx = now.getMonth();

  if (typeof startMonthKey === 'string' && /^\d{4}-\d{2}$/.test(startMonthKey)) {
    const [y, m] = startMonthKey.split('-').map(Number);
    year = y;
    monthIdx = m - 1;
  }

  const endDate = new Date(Date.UTC(year, monthIdx + 5, 1));
  return `${MONTHS_SHORT[monthIdx]} ${year} – ${MONTHS_SHORT[endDate.getUTCMonth()]} ${endDate.getUTCFullYear()}`;
}

/** Schließt die ausklappbare Navigation auf schmalen Bildschirmen. */
function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('is-open');
  document.getElementById('mobile-sidebar-backdrop')?.classList.add('hidden');
}

/* =================================================================== */
/* 2. DARSTELLUNG VON PROFILKOPF & WALKING SKELETON                    */
/* =================================================================== */

/**
 * Aktualisiert Benutzer-Initialen, Name, E-Mail, Planungszeitraum und
 * Sichtbarkeit des Demo-Reset-Buttons im Profilmenü.
 */
function updateProfileHeader() {
  const email = appState.session?.user?.email || '';
  const name =
    appState.profile?.full_name ||
    appState.session?.user?.user_metadata?.full_name ||
    email.split('@')[0] ||
    'Studierende:r';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  document.getElementById('profile-avatar').textContent = initials || 'U';
  document.getElementById('profile-name-short').textContent = name;
  document.getElementById('profile-fullname').textContent = name;
  document.getElementById('profile-email').textContent = email;

  const horizonEl = document.getElementById('sidebar-horizon-label');
  if (horizonEl) {
    horizonEl.textContent = formatHorizonLabel(appState.profile?.planning_start_month);
  }

  // Demo-Reset nur für die beiden vorkonfigurierten RFC-2606-Konten anbieten
  const resetBtn = document.getElementById('profile-reset-demo-btn');
  if (resetBtn) {
    resetBtn.classList.toggle('hidden', !DEMO_EMAILS.includes(email.toLowerCase()));
  }
}

/**
 * Rendert die aktuelle Übergangsansicht (Walking Skeleton) inkl. live aus
 * PostgreSQL geladenen Datensatz-Zählern zur Prüfung von Auth & RLS.
 */
function renderSkeletonView() {
  const container = document.getElementById('main-content');
  if (!container) return;

  const meta = VIEW_META[appState.currentView] || VIEW_META.dashboard;
  const email = appState.session?.user?.email || '';
  const name = appState.profile?.full_name || email || 'Lädt …';
  const capacity = appState.profile?.monthly_capacity_hours ?? 40;
  const threshold = appState.profile?.inactivity_threshold_days ?? 3;
  const isDemo = DEMO_EMAILS.includes(email.toLowerCase());

  const formatCount = (val) => (typeof val === 'number' ? String(val) : '–');
  const statusBadge = appState.summaryError
    ? '<span class="badge badge-accent">Abruf eingeschränkt</span>'
    : appState.summary === null
      ? '<span class="badge">Lade Daten …</span>'
      : '<span class="badge badge-primary">Supabase Cloud Live</span>';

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
        <p class="kpi-value tabular-nums">${formatCount(appState.summary?.modules)}</p>
        <p class="kpi-sub">Monatsbudget: <strong>${capacity} Std.</strong></p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Geplante Lernblöcke</span>
          <div class="kpi-icon is-accent"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${formatCount(appState.summary?.blocks)}</p>
        <p class="kpi-sub">Inaktivitäts-Schwelle: <strong>${threshold} Tage</strong></p>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Erfasste Zeiteinträge</span>
          <div class="kpi-icon"><i class="fa-solid fa-clock" aria-hidden="true"></i></div>
        </div>
        <p class="kpi-value tabular-nums">${formatCount(appState.summary?.sessions)}</p>
        <p class="kpi-sub">${statusBadge}</p>
      </div>
    </div>

    <div class="card card-lg">
      <div class="section-header">
        <div>
          <span class="badge badge-accent">Iteration 1 · Cloud-Durchstich aktiv (v${SecurityUtils.escapeHtml(APP_CONFIG.APP_VERSION)})</span>
          <h3 class="section-title" style="margin-top:0.5rem;">
            Ansicht „${SecurityUtils.escapeHtml(meta.title)}“ vorbereitet
          </h3>
          <p class="section-subtitle" style="margin-top:0.25rem;">
            Supabase-Authentifizierung (JWT), Row-Level Security und das CSS3-Designsystem „Ozean“ sind produktiv aktiv.
            Die vollständige Fachansicht wird planmäßig in <strong>${SecurityUtils.escapeHtml(meta.prHint)}</strong> eingehängt.
          </p>
        </div>
        ${
          isDemo
            ? `<button type="button" id="skeleton-reset-btn" class="btn btn-secondary btn-sm">
                 <i class="fa-solid fa-rotate-left text-accent" aria-hidden="true"></i>
                 <span>Demo-Daten zurücksetzen</span>
               </button>`
            : ''
        }
      </div>
    </div>
    `
  );

  document.getElementById('skeleton-reset-btn')?.addEventListener('click', handleDemoReset);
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

  renderSkeletonView();
}

/**
 * Führt nach Bestätigung den tagesaktuellen Demo-Reset über die Supabase-RPC aus
 * und aktualisiert anschließend die angezeigten Mandanten-Zähler.
 */
async function handleDemoReset() {
  const ok = await openConfirm(
    'Demo-Daten zurücksetzen?',
    'Alle Daten dieses Demo-Accounts werden tagesaktuell auf den Ausgangszustand zurückgesetzt.',
    'Zurücksetzen'
  );
  if (!ok) return;

  try {
    const res = await AuthService.resetMyDemoData();
    appState.summary = await AuthService.fetchTenantSummary();
    renderSkeletonView();
    showToast(res?.message || 'Demo-Daten wurden wiederhergestellt.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* =================================================================== */
/* 3. SESSION-WECHSEL & SHELL-EVENTS                                   */
/* =================================================================== */

/** Blendet die geschützte App-Shell aus und kehrt zur Login-Ansicht zurück. */
function showAuthScreen() {
  appState.session = null;
  resetTenantState();
  const mainEl = document.getElementById('main-content');
  if (mainEl) mainEl.innerHTML = '';
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('auth-view')?.classList.remove('hidden');
}

/**
 * Lädt nach erfolgreichem Login die isolierten Profildaten und Mandanten-Zähler
 * des angemeldeten Nutzers und öffnet die App-Shell.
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
  navigateTo(appState.currentView || 'dashboard');

  document.getElementById('auth-view')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');

  const [profileRes, summaryRes] = await Promise.allSettled([
    AuthService.fetchProfile(session.user.id),
    AuthService.fetchTenantSummary(),
  ]);

  if (profileRes.status === 'fulfilled') {
    appState.profile = profileRes.value;
  } else {
    console.error('Fehler beim Laden des Profils:', profileRes.reason);
    showToast(profileRes.reason?.message || 'Profildaten konnten nicht geladen werden.', 'warning');
  }

  if (summaryRes.status === 'fulfilled') {
    appState.summary = summaryRes.value;
    appState.summaryError = false;
  } else {
    console.error('Fehler beim Laden der Mandanten-Zähler:', summaryRes.reason);
    appState.summary = null;
    appState.summaryError = true;
    showToast(summaryRes.reason?.message || 'Datensatz-Zähler konnten nicht geladen werden.', 'error');
  }

  updateProfileHeader();
  navigateTo(appState.currentView || 'dashboard');
}

/**
 * Registriert einmalig alle Klick- und Tastatur-Events der App-Shell
 * (Navigation, Theme-Switch, Popover, Profil-Dropdown, Logout und Confirm-Modal).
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

  // Schnellzugriffe in der Topbar (vollständige Dialoge folgen in PR #3 und PR #4)
  document.getElementById('quick-start-stopwatch')?.addEventListener('click', () => navigateTo('stopwatch'));
  document.getElementById('quick-add-module')?.addEventListener('click', () => {
    navigateTo('planning6m');
    showToast('Die Modul-Anlage (FA-01) folgt im nächsten Schritt in PR #3.', 'info');
  });

  const openSettingsHint = () => {
    closeMobileSidebar();
    showToast('Die Kapazitäts- & Schwellwert-Einstellungen folgen in PR #3.', 'info');
  };
  document.getElementById('open-settings-btn')?.addEventListener('click', openSettingsHint);
  document.getElementById('profile-settings-btn')?.addEventListener('click', () => {
    document.getElementById('profile-dropdown')?.classList.add('hidden');
    openSettingsHint();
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

  // Klick außerhalb schließt geöffnete Menüs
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

  // Confirm-Modal über Buttons, Hintergrundklick oder ESC bedienbar halten
  document.getElementById('confirm-ok-btn')?.addEventListener('click', () => settleConfirm(true));
  document.getElementById('confirm-cancel-btn')?.addEventListener('click', () => settleConfirm(false));
  document.getElementById('confirm-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) settleConfirm(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeConfirmResolve) settleConfirm(false);
  });
}

/* =================================================================== */
/* 4. BOOTSTRAP (ANWENDUNGSSTART)                                      */
/* =================================================================== */

/**
 * Initialisiert Theme, Shell, AuthView und prüft beim Laden auf eine
 * bestehende Supabase-Session.
 */
async function bootstrap() {
  ThemeManager.init();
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

    // Session-Änderungen (z. B. Logout in anderem Tab) synchron halten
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