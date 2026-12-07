/**
 * Steuerung der Login- und Registrierungsansicht inkl. 1-Klick-Demo-Accounts.
 * Validiert Eingaben bereits im Frontend (QA-02) und delegiert die eigentliche
 * Authentifizierung an den AuthService (Supabase Auth).
 */
import { LIMITS } from '../config.js';
import { AuthService } from '../services/authService.js';
import { SecurityUtils, showToast } from '../utils/security.js';

/**
 * Zeigt eine kompakte Inline-Fehlermeldung unter dem jeweiligen Formular an.
 * @param {HTMLElement|null} el
 * @param {string} msg
 */
function showError(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

export const AuthView = {
  /**
   * Bindet Tab-Wechsel, Formular-Validierung, Login, Registrierung und
   * die beiden Demo-Buttons einmalig beim Anwendungsstart.
   * @param {(session: object) => Promise<void>} onAuthenticated
   */
  init(onAuthenticated) {
    const tabLogin = document.getElementById('tab-login');
    const tabReg = document.getElementById('tab-register');
    const loginForm = document.getElementById('login-form');
    const regForm = document.getElementById('register-form');
    const loginErr = document.getElementById('login-error');
    const regErr = document.getElementById('reg-error');

    if (!AuthService.isReady()) {
      showError(loginErr, 'Konfiguration ausstehend: Bitte Supabase URL & Publishable Key in src/config.js eintragen.');
    }

    // Umschalten zwischen Anmelde- und Registrierungsformular
    tabLogin?.addEventListener('click', () => {
      tabLogin.classList.add('is-active');
      tabLogin.setAttribute('aria-selected', 'true');
      tabReg.classList.remove('is-active');
      tabReg.setAttribute('aria-selected', 'false');
      loginForm.classList.remove('hidden');
      regForm.classList.add('hidden');
    });

    tabReg?.addEventListener('click', () => {
      tabReg.classList.add('is-active');
      tabReg.setAttribute('aria-selected', 'true');
      tabLogin.classList.remove('is-active');
      tabLogin.setAttribute('aria-selected', 'false');
      regForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    });

    // Reguläre Anmeldung per E-Mail und Passwort
    loginForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      loginErr.classList.add('hidden');
      const submitBtn = document.getElementById('login-submit-btn');

      try {
        if (submitBtn) submitBtn.disabled = true;
        const session = await AuthService.signIn(
          document.getElementById('login-email').value,
          document.getElementById('login-password').value
        );
        loginForm.reset();
        await onAuthenticated(session);
        showToast('Willkommen zurück!', 'success');
      } catch (err) {
        showError(loginErr, err.message);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // Registrierung eines neuen Mandanten inkl. Client-Vorprüfung
    regForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      regErr.classList.add('hidden');

      const name = document.getElementById('reg-name').value.trim();
      const email = document.getElementById('reg-email').value.trim();
      const pass = document.getElementById('reg-password').value;
      const cap = parseInt(document.getElementById('reg-capacity').value, 10);

      if (name.length < 2) return showError(regErr, 'Bitte geben Sie Ihren Namen (mind. 2 Zeichen) an.');
      if (!SecurityUtils.isValidEmail(email)) return showError(regErr, 'Bitte geben Sie eine gültige E-Mail-Adresse an.');
      const pwCheck = SecurityUtils.validatePasswordStrength(pass);
      if (!pwCheck.valid) return showError(regErr, pwCheck.message);
      if (Number.isNaN(cap) || cap < LIMITS.MIN_CAPACITY || cap > LIMITS.MAX_CAPACITY) {
        return showError(regErr, `Bitte geben Sie ein Monatsbudget zwischen ${LIMITS.MIN_CAPACITY} und ${LIMITS.MAX_CAPACITY} Std. an.`);
      }

      const submitBtn = document.getElementById('reg-submit-btn');
      try {
        if (submitBtn) submitBtn.disabled = true;
        const result = await AuthService.signUp(name, email, pass, cap);
        regForm.reset();
        if (result.session) {
          await onAuthenticated(result.session);
          showToast(`Konto erstellt – willkommen, ${name}!`, 'success');
        } else {
          showToast('Konto erstellt. Bitte bestätigen Sie Ihre E-Mail-Adresse.', 'info');
          tabLogin?.click();
        }
      } catch (err) {
        showError(regErr, err.message);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // 1-Klick-Demo-Anmeldung für Reviews und Abnahme (RFC-2606-Konten)
    document.querySelectorAll('.demo-login-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        loginErr.classList.add('hidden');
        try {
          btn.disabled = true;
          const session = await AuthService.signIn(btn.dataset.demoEmail, 'Test1234!');
          await onAuthenticated(session);
          showToast('Demo-Account erfolgreich angemeldet.', 'success');
        } catch (err) {
          showError(loginErr, err.message);
        } finally {
          btn.disabled = false;
        }
      });
    });
  },
};