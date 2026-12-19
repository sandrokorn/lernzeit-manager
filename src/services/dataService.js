/**
 * Mandantengetrennte Datenzugriffsschicht (Repository-Pattern) gegen Supabase PostgreSQL.
 * Kapselt alle Lese- und Schreiboperationen für Profile, Module (FA-01 / FA-05),
 * 6-Monats-Grobplanung (FA-02), Monats-Lerneinheiten (FA-03), Lernzeit-Buchungen (FA-04)
 * sowie die serverseitige Stoppuhr-Persistenz (QA-03). Alle Abfragen unterliegen RLS (QA-04).
 */
import { supabase } from './supabaseClient.js';
import { EXAM_TYPES, LIMITS, LOG_SOURCES, MODULE_STATUSES } from '../config.js';
import { DateUtils } from '../utils/dateUtils.js';
import { SecurityUtils } from '../utils/security.js';

const MAX_TIMER_ACCUMULATED_MS = 86400000;

/** Prüft vor jeder Abfrage, ob der Supabase-Client initialisiert ist. */
function ensureClient() {
  if (!supabase) {
    throw new Error('Keine Verbindung zu Supabase konfiguriert.');
  }
}

/**
 * Protokolliert technische Datenbankfehler in der Konsole und gibt eine
 * verständliche deutsche Fehlermeldung für die Oberfläche zurück (QA-02).
 * @param {object} error
 * @param {string} fallbackMessage
 * @returns {Error}
 */
function toUserError(error, fallbackMessage) {
  console.error('Supabase DataService Fehler:', error);
  return new Error(fallbackMessage);
}

/**
 * Übersetzt die rohen PostgreSQL-Zeilen (snake_case) in das einheitliche
 * Frontend-Datenmodell (camelCase) für alle Ansichten.
 * @param {object} raw
 * @returns {object}
 */
function buildUserData({ profile, modules, monthlyTargets, studyBlocks, studySessions }) {
  const startMonth = DateUtils.isValidMonthKey(profile?.planning_start_month)
    ? profile.planning_start_month
    : DateUtils.getCurrentMonthKey();

  const settings = {
    monthlyCapacityHours: Math.round(
      SecurityUtils.sanitizeNumber(
        profile?.monthly_capacity_hours,
        40,
        LIMITS.MIN_CAPACITY,
        LIMITS.MAX_CAPACITY
      )
    ),
    inactivityThresholdDays: Math.round(
      SecurityUtils.sanitizeNumber(
        profile?.inactivity_threshold_days,
        3,
        LIMITS.MIN_THRESHOLD,
        LIMITS.MAX_THRESHOLD
      )
    ),
    planningStartMonth: startMonth,
  };

  const mappedModules = (modules || []).map((row) => ({
    id: row.id,
    code: String(row.code || '').slice(0, 16).toUpperCase(),
    title: String(row.title || 'Unbenanntes Modul').slice(0, 120),
    examType: EXAM_TYPES.includes(row.exam_type) ? row.exam_type : 'Klausur',
    dueDate: DateUtils.isValidISO(row.due_date) ? row.due_date : DateUtils.dateInMonth(startMonth, 25),
    ects: Math.round(SecurityUtils.sanitizeNumber(row.ects, 5, LIMITS.MIN_ECTS, LIMITS.MAX_ECTS)),
    targetHours: Math.round(
      SecurityUtils.sanitizeNumber(row.target_hours, 150, LIMITS.MIN_WORKLOAD, LIMITS.MAX_WORKLOAD)
    ),
    color: SecurityUtils.sanitizeColor(row.color),
    status: MODULE_STATUSES.includes(row.status) ? row.status : 'open',
    completedAt: DateUtils.isValidISO(row.completed_at) ? row.completed_at : null,
    createdAt: DateUtils.toLocalDateISO(row.created_at) || DateUtils.getTodayISO(),
  }));


  // 6-Monats-Grobplanung als Lookup-Objekt: coarsePlan[moduleId][monthKey] = hours
  const coarsePlan = {};
  (monthlyTargets || []).forEach((row) => {
    if (!coarsePlan[row.module_id]) coarsePlan[row.module_id] = {};
    coarsePlan[row.module_id][row.target_month] = Math.round(
      SecurityUtils.sanitizeNumber(row.planned_hours, 0, 0, LIMITS.MAX_MATRIX_HOURS)
    );
  });

  const planItems = (studyBlocks || []).map((row) => ({
    id: row.id,
    moduleId: row.module_id,
    title: String(row.title || 'Lerneinheit').slice(0, 160),
    date: DateUtils.isValidISO(row.scheduled_date) ? row.scheduled_date : DateUtils.getTodayISO(),
    plannedMinutes: Math.round(
      SecurityUtils.sanitizeNumber(
        row.planned_minutes,
        60,
        LIMITS.MIN_PLAN_MINUTES,
        LIMITS.MAX_PLAN_MINUTES
      )
    ),
    isMilestone: Boolean(row.is_milestone),
    status: row.status === 'done' ? 'done' : 'open',
    completedAt: DateUtils.isValidISO(row.completed_at) ? row.completed_at : null,
  }));

  const studyLogs = (studySessions || []).map((row) => ({
    id: row.id,
    moduleId: row.module_id,
    planItemId: row.block_id || null,
    date: DateUtils.isValidISO(row.session_date) ? row.session_date : DateUtils.getTodayISO(),
    minutes: Math.round(
      SecurityUtils.sanitizeNumber(
        row.duration_minutes,
        1,
        LIMITS.MIN_LOG_MINUTES,
        LIMITS.MAX_LOG_MINUTES
      )
    ),
    note: String(row.note || '').slice(0, 200),
    source: LOG_SOURCES.includes(row.source) ? row.source : 'manual',
  }));

  return {
    fullName: profile?.full_name || '',
    createdAt: DateUtils.toLocalDateISO(profile?.created_at) || DateUtils.getTodayISO(),
    settings,
    modules: mappedModules,
    coarsePlan,
    planItems,
    studyLogs,
  };
}

export const DataService = {
  /* =================================================================== */
  /* 1. MANDANTEN-DATEN LADEN & EINSTELLUNGEN                            */
  /* =================================================================== */

  /**
   * Lädt den kompletten, durch RLS isolierten Datenbestand des angemeldeten Mandanten
   * parallel aus allen fünf Kerntabellen.
   * @param {string} userId
   * @returns {Promise<object>}
   */
  async getUserData(userId) {
    ensureClient();

        const [profileRes, modulesRes, targetsRes, blocksRes, sessionsRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('modules').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('monthly_targets').select('*').eq('user_id', userId),
      supabase.from('study_blocks').select('*').eq('user_id', userId).order('scheduled_date', { ascending: true }),
      supabase.from('study_sessions').select('*').eq('user_id', userId).order('session_date', { ascending: false }),
    ]);


    const firstError =
      profileRes.error ||
      modulesRes.error ||
      targetsRes.error ||
      blocksRes.error ||
      sessionsRes.error;

    if (firstError) {
      throw toUserError(firstError, 'Mandantendaten konnten nicht aus der Datenbank geladen werden.');
    }

    return buildUserData({
      profile: profileRes.data,
      modules: modulesRes.data,
      monthlyTargets: targetsRes.data,
      studyBlocks: blocksRes.data,
      studySessions: sessionsRes.data,
    });
  },

  /**
   * Speichert Monatskapazität (FA-02) und Inaktivitäts-Schwellwert (FA-07) in public.profiles.
   * @param {string} userId
   * @param {{ monthlyCapacityHours?: number, inactivityThresholdDays?: number }} updates
   * @returns {Promise<object>}
   */
  async updateSettings(userId, updates) {
    ensureClient();
    const patch = { updated_at: new Date().toISOString() };

    if (updates.monthlyCapacityHours !== undefined) {
      patch.monthly_capacity_hours = Math.round(
        SecurityUtils.sanitizeNumber(
          updates.monthlyCapacityHours,
          40,
          LIMITS.MIN_CAPACITY,
          LIMITS.MAX_CAPACITY
        )
      );
    }
    if (updates.inactivityThresholdDays !== undefined) {
      patch.inactivity_threshold_days = Math.round(
        SecurityUtils.sanitizeNumber(
          updates.inactivityThresholdDays,
          3,
          LIMITS.MIN_THRESHOLD,
          LIMITS.MAX_THRESHOLD
        )
      );
    }

    const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
    if (error) {
      throw toUserError(error, 'Einstellungen konnten nicht gespeichert werden.');
    }
    return this.getUserData(userId);
  },

  /* =================================================================== */
  /* 2. STUDIENMODULE & 6-MONATS-GROBPLANUNG (FA-01, FA-02, FA-05)       */
  /* =================================================================== */

  /**
   * Legt ein neues 6-Monats-Lernziel an oder aktualisiert ein bestehendes Modul (FA-01).
   * @param {string} userId
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async saveModule(userId, payload) {
    ensureClient();
    const today = DateUtils.getTodayISO();
    const safeTitle = String(payload.title || '').trim().slice(0, 120);
    const safeCode = (String(payload.code || '').trim() || safeTitle.slice(0, 6)).slice(0, 16).toUpperCase();
    const safeStatus = MODULE_STATUSES.includes(payload.status) ? payload.status : 'open';

    const row = {
      code: safeCode,
      title: safeTitle,
      exam_type: EXAM_TYPES.includes(payload.examType) ? payload.examType : 'Klausur',
      due_date: payload.dueDate,
      ects: Math.round(SecurityUtils.sanitizeNumber(payload.ects, 5, LIMITS.MIN_ECTS, LIMITS.MAX_ECTS)),
      target_hours: Math.round(
        SecurityUtils.sanitizeNumber(payload.targetHours, 150, LIMITS.MIN_WORKLOAD, LIMITS.MAX_WORKLOAD)
      ),
      color: SecurityUtils.sanitizeColor(payload.color),
      status: safeStatus,
      completed_at: safeStatus === 'done' ? (payload.existingCompletedAt || today) : null,
    };

    const query = payload.id
      ? supabase.from('modules').update(row).eq('id', payload.id).eq('user_id', userId)
      : supabase.from('modules').insert({ ...row, user_id: userId });

    const { error } = await query;
    if (error) {
      throw toUserError(error, 'Studienmodul konnte nicht gespeichert werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Aktualisiert den Abschlussstatus eines Studienmoduls inkl. Datumsstempel (FA-05).
   * @param {string} userId
   * @param {string} moduleId
   * @param {'open'|'in_progress'|'done'} status
   * @returns {Promise<object>}
   */
  async updateModuleStatus(userId, moduleId, status) {
    ensureClient();
    const safeStatus = MODULE_STATUSES.includes(status) ? status : 'open';
    const completedAt = safeStatus === 'done' ? DateUtils.getTodayISO() : null;

    const { error } = await supabase
      .from('modules')
      .update({ status: safeStatus, completed_at: completedAt })
      .eq('id', moduleId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Modulstatus konnte nicht aktualisiert werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Entfernt ein Modul aus der Datenbank. Durch ON DELETE CASCADE im Schema werden
   * zugehörige Grobplanungsziele, Lerneinheiten, Lernzeiten und aktive Timer mitgelöscht.
   * @param {string} userId
   * @param {string} moduleId
   * @returns {Promise<object>}
   */
  async deleteModule(userId, moduleId) {
    ensureClient();
    const { error } = await supabase
      .from('modules')
      .delete()
      .eq('id', moduleId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Studienmodul konnte nicht gelöscht werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Speichert eine einzelne Stundenzelle der 6-Monats-Grobplanungsmatrix per Upsert (FA-02).
   * @param {string} userId
   * @param {string} moduleId
   * @param {string} monthKey
   * @param {number} hours
   * @returns {Promise<object>}
   */
  async updateCoarsePlanCell(userId, moduleId, monthKey, hours) {
    ensureClient();
    const safeHours = Math.round(SecurityUtils.sanitizeNumber(hours, 0, 0, LIMITS.MAX_MATRIX_HOURS));

    const { error } = await supabase
      .from('monthly_targets')
      .upsert(
        {
          user_id: userId,
          module_id: moduleId,
          target_month: monthKey,
          planned_hours: safeHours,
        },
        { onConflict: 'user_id,module_id,target_month' }
      );

    if (error) {
      throw toUserError(error, 'Grobplanungs-Stunden konnten nicht gespeichert werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Verteilt den Ziel-Workload eines Moduls gleichmäßig bis zum Zieltermin (FA-02).
   * @param {string} userId
   * @param {object} mod
   * @param {string} planningStartMonth
   * @returns {Promise<object>}
   */
  async autoDistributeModule(userId, mod, planningStartMonth) {
    ensureClient();
    const months = DateUtils.generatePlanningMonths(planningStartMonth);
    const dueMonth = (mod.dueDate || months[months.length - 1].key).slice(0, 7);
    const eligible = months.filter((pm) => pm.key <= dueMonth);
    const targetMonths = eligible.length > 0 ? eligible : months;

    const base = Math.floor(mod.targetHours / targetMonths.length);
    let remainder = mod.targetHours - base * targetMonths.length;

    const rows = months.map((pm) => {
      let hours = 0;
      if (targetMonths.some((t) => t.key === pm.key)) {
        hours = Math.min(LIMITS.MAX_MATRIX_HOURS, base + (remainder > 0 ? 1 : 0));
        if (remainder > 0) remainder--;
      }
      return {
        user_id: userId,
        module_id: mod.id,
        target_month: pm.key,
        planned_hours: hours,
      };
    });

    const { error } = await supabase
      .from('monthly_targets')
      .upsert(rows, { onConflict: 'user_id,module_id,target_month' });

    if (error) {
      throw toUserError(error, 'Automatische Verteilung konnte nicht gespeichert werden.');
    }
    return this.getUserData(userId);
  },

  /* =================================================================== */
  /* 3. MONATS-DETAILPLANUNG & ZWISCHENZIELE (FA-03 / FA-05)             */
  /* =================================================================== */

  /**
   * Legt eine geplante Lerneinheit / ein Zwischenziel an oder aktualisiert es (FA-03).
   * @param {string} userId
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async savePlanItem(userId, payload) {
    ensureClient();
    const row = {
      module_id: payload.moduleId,
      title: String(payload.title || '').trim().slice(0, 160),
      scheduled_date: payload.date,
      planned_minutes: Math.round(
        SecurityUtils.sanitizeNumber(
          payload.plannedMinutes,
          60,
          LIMITS.MIN_PLAN_MINUTES,
          LIMITS.MAX_PLAN_MINUTES
        )
      ),
      is_milestone: Boolean(payload.isMilestone),
    };

    const query = payload.id
      ? supabase.from('study_blocks').update(row).eq('id', payload.id).eq('user_id', userId)
      : supabase.from('study_blocks').insert({
          ...row,
          user_id: userId,
          status: 'open',
          completed_at: null,
        });

    const { error } = await query;
    if (error) {
      throw toUserError(error, 'Lerneinheit konnte nicht gespeichert werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Schaltet den Status einer Lerneinheit zwischen 'open' und 'done' um (FA-03 / FA-05).
   * @param {string} userId
   * @param {string} itemId
   * @param {'open'|'done'} currentStatus
   * @returns {Promise<{ data: object, isDone: boolean }>}
   */
  async togglePlanItemStatus(userId, itemId, currentStatus) {
    ensureClient();
    const nextStatus = currentStatus === 'done' ? 'open' : 'done';
    const completedAt = nextStatus === 'done' ? DateUtils.getTodayISO() : null;

    const { error } = await supabase
      .from('study_blocks')
      .update({ status: nextStatus, completed_at: completedAt })
      .eq('id', itemId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Status der Lerneinheit konnte nicht aktualisiert werden.');
    }
    const data = await this.getUserData(userId);
    return { data, isDone: nextStatus === 'done' };
  },

  /**
   * Löscht eine geplante Lerneinheit aus der Monatsplanung.
   * @param {string} userId
   * @param {string} itemId
   * @returns {Promise<object>}
   */
  async deletePlanItem(userId, itemId) {
    ensureClient();
    const { error } = await supabase
      .from('study_blocks')
      .delete()
      .eq('id', itemId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Lerneinheit konnte nicht gelöscht werden.');
    }
    return this.getUserData(userId);
  },

  /* =================================================================== */
  /* 4. LERNZEIT-BUCHUNGEN & LERN-LOG (FA-04)                            */
  /* =================================================================== */

  /**
   * Bucht eine neue Lernzeit (Stoppuhr oder manuell) in public.study_sessions
   * und hakt auf Wunsch das zugeordnete Zwischenziel direkt mit ab (FA-04).
   * @param {string} userId
   * @param {{ moduleId: string, planItemId?: string|null, date: string, minutes: number, note?: string, source?: 'stopwatch'|'manual' }} payload
   * @param {boolean} [markPlanDone=false]
   * @returns {Promise<object>}
   */
  async addStudyLog(userId, payload, markPlanDone = false) {
    ensureClient();
    const row = {
      user_id: userId,
      module_id: payload.moduleId,
      block_id: payload.planItemId || null,
      session_date: payload.date,
      duration_minutes: Math.round(
        SecurityUtils.sanitizeNumber(
          payload.minutes,
          1,
          LIMITS.MIN_LOG_MINUTES,
          LIMITS.MAX_LOG_MINUTES
        )
      ),
      note: String(payload.note || '').trim().slice(0, 200),
      source: payload.source === 'stopwatch' ? 'stopwatch' : 'manual',
    };

    const { error } = await supabase.from('study_sessions').insert(row);
    if (error) {
      throw toUserError(error, 'Lernzeit konnte nicht verbucht werden.');
    }

    if (markPlanDone && payload.planItemId) {
      const { error: blockError } = await supabase
        .from('study_blocks')
        .update({ status: 'done', completed_at: DateUtils.getTodayISO() })
        .eq('id', payload.planItemId)
        .eq('user_id', userId)
        .neq('status', 'done');


      if (blockError) {
        console.warn('Zwischenziel konnte beim Buchen nicht automatisch abgehakt werden:', blockError);
      }
    }

    return this.getUserData(userId);
  },

  /**
   * Aktualisiert eine bestehende Lernzeit-Buchung im Lern-Log (FA-04).
   * @param {string} userId
   * @param {string} logId
   * @param {{ moduleId: string, date: string, minutes: number, note?: string }} updates
   * @returns {Promise<object>}
   */
  async updateStudyLog(userId, logId, updates) {
    ensureClient();
    const row = {
      module_id: updates.moduleId,
      session_date: updates.date,
      duration_minutes: Math.round(
        SecurityUtils.sanitizeNumber(
          updates.minutes,
          1,
          LIMITS.MIN_LOG_MINUTES,
          LIMITS.MAX_LOG_MINUTES
        )
      ),
      note: String(updates.note || '').trim().slice(0, 200),
    };

    const { error } = await supabase
      .from('study_sessions')
      .update(row)
      .eq('id', logId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Lernzeit-Buchung konnte nicht aktualisiert werden.');
    }
    return this.getUserData(userId);
  },

  /**
   * Entfernt eine Lernzeit-Buchung aus dem Lern-Log.
   * @param {string} userId
   * @param {string} logId
   * @returns {Promise<object>}
   */
  async deleteStudyLog(userId, logId) {
    ensureClient();
    const { error } = await supabase
      .from('study_sessions')
      .delete()
      .eq('id', logId)
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Lernzeit-Buchung konnte nicht gelöscht werden.');
    }
    return this.getUserData(userId);
  },

  /* =================================================================== */
  /* 5. SERVERSEITIGE STOPPUHR-PERSISTENZ (ACTIVE_TIMERS – QA-03)        */
  /* =================================================================== */

  /**
   * Lädt einen ggf. laufenden oder pausierten Timer des Mandanten aus public.active_timers.
   * @param {string} userId
   * @returns {Promise<object|null>}
   */
  async getActiveTimer(userId) {
    ensureClient();
    const { data, error } = await supabase
      .from('active_timers')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw toUserError(error, 'Aktiver Stoppuhr-Zustand konnte nicht geladen werden.');
    }
    if (!data) return null;

    return {
      isRunning: Boolean(data.is_running),
      startTime: data.started_at ? new Date(data.started_at).getTime() : null,
      accumulatedMs: Math.round(
        SecurityUtils.sanitizeNumber(data.accumulated_ms, 0, 0, MAX_TIMER_ACCUMULATED_MS)
      ),
      moduleId: data.module_id || '',
      planItemId: data.block_id || '',
      note: String(data.note || '').slice(0, 200),
    };
  },

  /**
   * Sichert den laufenden oder pausierten Stoppuhr-Zustand per Upsert in Supabase,
   * damit die Zeitmessung auch nach Browser-Reload oder Gerätewechsel erhalten bleibt.
   * @param {string} userId
   * @param {object} state
   * @returns {Promise<void>}
   */
  async saveActiveTimer(userId, state) {
    ensureClient();
    const clampedMs = Math.round(
      SecurityUtils.sanitizeNumber(state.accumulatedMs, 0, 0, MAX_TIMER_ACCUMULATED_MS)
    );

    const row = {
      user_id: userId,
      module_id: state.moduleId || null,
      block_id: state.planItemId || null,
      is_running: Boolean(state.isRunning),
      started_at: state.isRunning && state.startTime ? new Date(state.startTime).toISOString() : null,
      accumulated_ms: clampedMs,
      note: String(state.note || '').slice(0, 200),
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('active_timers')
      .upsert(row, { onConflict: 'user_id' });

    if (error) {
      throw toUserError(error, 'Stoppuhr-Zustand konnte nicht serverseitig gesichert werden.');
    }
  },

  /**
   * Entfernt den gespeicherten Stoppuhr-Eintrag nach dem Verbuchen oder Verwerfen.
   * @param {string} userId
   * @returns {Promise<void>}
   */
  async clearActiveTimer(userId) {
    ensureClient();
    const { error } = await supabase
      .from('active_timers')
      .delete()
      .eq('user_id', userId);

    if (error) {
      throw toUserError(error, 'Aktiver Stoppuhr-Zustand konnte nicht zurückgesetzt werden.');
    }
  },
};