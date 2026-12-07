/**
 * Authentifizierungs- und Profil-Service gegen Supabase Auth & public.profiles (QA-04).
 * Kapselt Anmeldung, Registrierung, Session-Abfrage, Mandanten-Profil und den
 * geschützten Demo-Reset, damit die UI-Komponenten kein direktes SQL/Supabase-Wissen brauchen.
 */
import { supabase, isSupabaseConfigured } from './supabaseClient.js';
import { LIMITS } from '../config.js';

/**
 * Übersetzt englische Supabase-Fehlermeldungen in verständliche deutsche Hinweise (QA-02).
 * Vermeidet gleichzeitig das Ausgeben technischer Detailfehler an die Oberfläche.
 * @param {Error | { message?: string }} error
 * @returns {string}
 */
function mapAuthError(error) {
  const msg = String(error?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials')) {
    return 'E-Mail-Adresse oder Passwort ist nicht korrekt.';
  }
  if (msg.includes('user already registered')) {
    return 'Diese E-Mail-Adresse ist bereits registriert.';
  }
  if (msg.includes('password should be at least')) {
    return 'Das Passwort muss mindestens 8 Zeichen lang sein.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse.';
  }
  return 'Anmeldung oder Anfrage fehlgeschlagen. Bitte erneut versuchen.';
}

export const AuthService = {
  /**
   * Gibt zurück, ob der Supabase-Client einsatzbereit konfiguriert ist.
   * @returns {boolean}
   */
  isReady() {
    return isSupabaseConfigured() && supabase !== null;
  },

  /**
   * Liest eine ggf. bereits bestehende Browser-Session (JWT) aus.
   * @returns {Promise<object|null>}
   */
  async getSession() {
    if (!this.isReady()) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error(mapAuthError(error));
    return data.session;
  },

  /**
   * Reagiert auf Login-, Logout- oder Token-Refresh-Ereignisse von Supabase.
   * @param {(event: string, session: object|null) => void} callback
   * @returns {() => void} Funktion zum Abmelden des Listeners.
   */
  onAuthStateChange(callback) {
    if (!this.isReady()) return () => {};
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });
    return () => data.subscription.unsubscribe();
  },

  /**
   * Meldet einen Benutzer per E-Mail und Passwort bei Supabase Auth an.
   * @param {string} email
   * @param {string} password
   * @returns {Promise<object|null>}
   */
  async signIn(email, password) {
    if (!this.isReady()) {
      throw new Error('Supabase ist noch nicht in src/config.js konfiguriert.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(email || '').trim().toLowerCase(),
      password: String(password || ''),
    });
    if (error) throw new Error(mapAuthError(error));
    return data.session;
  },

  /**
   * Legt ein neues Benutzerkonto an. Die Metadaten (Name & Monatsbudget) werden
   * serverseitig vom DB-Trigger handle_new_user() in public.profiles übernommen.
   * @param {string} name
   * @param {string} email
   * @param {string} password
   * @param {number|string} monthlyCapacity
   * @returns {Promise<object>}
   */
  async signUp(name, email, password, monthlyCapacity) {
    if (!this.isReady()) {
      throw new Error('Supabase ist noch nicht in src/config.js konfiguriert.');
    }
    const cap = Math.min(
      LIMITS.MAX_CAPACITY,
      Math.max(LIMITS.MIN_CAPACITY, Number.parseInt(monthlyCapacity, 10) || 40)
    );
    const { data, error } = await supabase.auth.signUp({
      email: String(email || '').trim().toLowerCase(),
      password: String(password || ''),
      options: {
        data: {
          full_name: String(name || '').trim().slice(0, 80),
          monthly_capacity_hours: String(cap),
        },
      },
    });
    if (error) throw new Error(mapAuthError(error));
    return data;
  },

  /**
   * Beendet die aktive Sitzung und verwirft das lokale JWT.
   * @returns {Promise<void>}
   */
  async signOut() {
    if (!this.isReady()) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(mapAuthError(error));
  },

  /**
   * Lädt das RLS-geschützte Profil des aktuell angemeldeten Mandanten.
   * @param {string} userId
   * @returns {Promise<object|null>}
   */
  async fetchProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) throw new Error('Nutzerprofil konnte nicht geladen werden.');
    return data;
  },

  /**
   * Zählt Module, Lernblöcke und Zeiteinträge des eingeloggten Mandanten.
   * Dient im Walking Skeleton als direkter Nachweis für funktionierende
   * Mandantentrennung über PostgreSQL Row-Level Security (QA-04).
   * @returns {Promise<{ modules: number, blocks: number, sessions: number }>}
   */
  async fetchTenantSummary() {
    const [modulesRes, blocksRes, sessionsRes] = await Promise.all([
      supabase.from('modules').select('id', { count: 'exact', head: true }),
      supabase.from('study_blocks').select('id', { count: 'exact', head: true }),
      supabase.from('study_sessions').select('id', { count: 'exact', head: true }),
    ]);

    if (modulesRes.error || blocksRes.error || sessionsRes.error) {
      throw new Error('Mandanten-Zähler konnten nicht aus Supabase geladen werden.');
    }

    return {
      modules: modulesRes.count ?? 0,
      blocks: blocksRes.count ?? 0,
      sessions: sessionsRes.count ?? 0,
    };
  },

  /**
   * Ruft die geschützte Datenbankfunktion (RPC) zum tagesaktuellen Zurücksetzen
   * der RFC-2606-Demo-Konten (Anna Muster / Max Beispiel) auf.
   * @returns {Promise<object>}
   */
  async resetMyDemoData() {
    const { data, error } = await supabase.rpc('reset_my_demo_data');
    if (error) throw new Error(error.message || 'Demo-Reset ist nur für Demo-Accounts verfügbar.');
    return data;
  },
};