-- =============================================================================
-- LERNZEIT-MANAGER (IU · ISEF01) – DATENBANKSCHEMA, RLS & RESET-FUNKTION
-- Datei: supabase/schema.sql
-- Synchronisiert mit dem finalen Datenmodell (FA-01 bis FA-07, QA-03, QA-04)
-- =============================================================================

-- 1. PROFILES (Nutzerprofil & Einstellungen, 1:1 zu auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT 'Studierende:r' CHECK (char_length(full_name) BETWEEN 1 AND 80),
    monthly_capacity_hours INTEGER NOT NULL DEFAULT 40 CHECK (monthly_capacity_hours BETWEEN 5 AND 250),
    inactivity_threshold_days INTEGER NOT NULL DEFAULT 3 CHECK (inactivity_threshold_days BETWEEN 0 AND 30),
    planning_start_month TEXT NOT NULL DEFAULT to_char(CURRENT_DATE, 'YYYY-MM')
        CHECK (planning_start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. MODULES (6-Monats-Lernziele & Studienmodule – FA-01 & FA-05)
CREATE TABLE IF NOT EXISTS public.modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    code TEXT NOT NULL DEFAULT '' CHECK (char_length(code) <= 16),
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    exam_type TEXT NOT NULL DEFAULT 'Klausur'
        CHECK (exam_type IN ('Klausur', 'Projektbericht', 'Hausarbeit', 'Fallstudie')),
    due_date DATE NOT NULL,
    ects INTEGER NOT NULL DEFAULT 5 CHECK (ects BETWEEN 1 AND 30),
    target_hours INTEGER NOT NULL DEFAULT 150 CHECK (target_hours BETWEEN 1 AND 900),
    color TEXT NOT NULL DEFAULT '#0369A1' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done')),
    completed_at DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_modules_id_user UNIQUE (id, user_id)
);

-- 3. MONTHLY_TARGETS (6-Monats-Grobplanungsmatrix – FA-02)
CREATE TABLE IF NOT EXISTS public.monthly_targets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    module_id UUID NOT NULL,
    target_month TEXT NOT NULL CHECK (target_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    planned_hours INTEGER NOT NULL DEFAULT 0 CHECK (planned_hours BETWEEN 0 AND 250),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_monthly_targets_user_mod_month UNIQUE (user_id, module_id, target_month),
    CONSTRAINT fk_monthly_targets_module_user
        FOREIGN KEY (module_id, user_id) REFERENCES public.modules(id, user_id) ON DELETE CASCADE
);

-- 4. STUDY_BLOCKS (1-Monats-Detailplanung & Zwischenziele – FA-03 & FA-05)
CREATE TABLE IF NOT EXISTS public.study_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    module_id UUID NOT NULL,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
    scheduled_date DATE NOT NULL,
    planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 5 AND 720),
    is_milestone BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
    completed_at DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_study_blocks_id_user UNIQUE (id, user_id),
    CONSTRAINT fk_study_blocks_module_user
        FOREIGN KEY (module_id, user_id) REFERENCES public.modules(id, user_id) ON DELETE CASCADE
);

-- 5. STUDY_SESSIONS (Gebuchte Lernzeiten aus Stoppuhr oder Nachbuchung – FA-04)
CREATE TABLE IF NOT EXISTS public.study_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    module_id UUID NOT NULL,
    block_id UUID,
    session_date DATE NOT NULL DEFAULT CURRENT_DATE,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
    source TEXT NOT NULL DEFAULT 'stopwatch' CHECK (source IN ('stopwatch', 'manual')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_study_sessions_module_user
        FOREIGN KEY (module_id, user_id) REFERENCES public.modules(id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_study_sessions_block_user
        FOREIGN KEY (block_id, user_id) REFERENCES public.study_blocks(id, user_id) ON DELETE SET NULL (block_id)
);

-- 6. ACTIVE_TIMERS (Serverseitige Stoppuhr-Persistenz über Reload & Re-Login – QA-03)
CREATE TABLE IF NOT EXISTS public.active_timers (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    module_id UUID,
    block_id UUID,
    is_running BOOLEAN NOT NULL DEFAULT false,
    started_at TIMESTAMPTZ,
    accumulated_ms BIGINT NOT NULL DEFAULT 0 CHECK (accumulated_ms >= 0 AND accumulated_ms <= 86400000),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_active_timers_module_user
        FOREIGN KEY (module_id, user_id) REFERENCES public.modules(id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_active_timers_block_user
        FOREIGN KEY (block_id, user_id) REFERENCES public.study_blocks(id, user_id) ON DELETE SET NULL (block_id)
);

-- =============================================================================
-- INDIZES FÜR SCHNELLE ABFRAGEN (QA-01)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_modules_user ON public.modules(user_id);
CREATE INDEX IF NOT EXISTS idx_monthly_targets_user_month ON public.monthly_targets(user_id, target_month);
CREATE INDEX IF NOT EXISTS idx_study_blocks_user_date ON public.study_blocks(user_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_study_sessions_user_date ON public.study_sessions(user_id, session_date DESC);

-- =============================================================================
-- ROW-LEVEL SECURITY (RLS) – STRIKTE MANDANTENTRENNUNG (QA-04)
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.active_timers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "modules_all_own" ON public.modules;
CREATE POLICY "modules_all_own" ON public.modules
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "monthly_targets_all_own" ON public.monthly_targets;
CREATE POLICY "monthly_targets_all_own" ON public.monthly_targets
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND EXISTS (
            SELECT 1 FROM public.modules m
            WHERE m.id = module_id AND m.user_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "study_blocks_all_own" ON public.study_blocks;
CREATE POLICY "study_blocks_all_own" ON public.study_blocks
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND EXISTS (
            SELECT 1 FROM public.modules m
            WHERE m.id = module_id AND m.user_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "study_sessions_all_own" ON public.study_sessions;
CREATE POLICY "study_sessions_all_own" ON public.study_sessions
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND EXISTS (
            SELECT 1 FROM public.modules m
            WHERE m.id = module_id AND m.user_id = (SELECT auth.uid())
        )
        AND (
            block_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.study_blocks b
                WHERE b.id = block_id AND b.user_id = (SELECT auth.uid())
            )
        )
    );

DROP POLICY IF EXISTS "active_timers_all_own" ON public.active_timers;
CREATE POLICY "active_timers_all_own" ON public.active_timers
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND (
            module_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.modules m
                WHERE m.id = module_id AND m.user_id = (SELECT auth.uid())
            )
        )
        AND (
            block_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.study_blocks b
                WHERE b.id = block_id AND b.user_id = (SELECT auth.uid())
            )
        )
    );


-- =============================================================================
-- TRIGGER: AUTOMATISCHES PROFIL BEI NEUREGISTRIERUNG
-- =============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cap INTEGER := 40;
BEGIN
    IF (NEW.raw_user_meta_data ->> 'monthly_capacity_hours') ~ '^\d+$' THEN
        v_cap := LEAST(250, GREATEST(5, (NEW.raw_user_meta_data ->> 'monthly_capacity_hours')::INTEGER));
    END IF;

    INSERT INTO public.profiles (id, full_name, monthly_capacity_hours, planning_start_month)
    VALUES (
        NEW.id,
        LEFT(COALESCE(
            NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
            SPLIT_PART(NEW.email, '@', 1)
        ), 80),
        v_cap,
        to_char(CURRENT_DATE, 'YYYY-MM')
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =============================================================================
-- DYNAMISCHES DEMO-SEEDING & SICHERE RESET-FUNKTION (RFC 2606 TEST-ACCOUNTS)
-- =============================================================================
CREATE OR REPLACE FUNCTION public._seed_demo_account(p_user_id UUID, p_persona TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_base_date DATE := date_trunc('month', CURRENT_DATE)::date;
    v_m0 TEXT := to_char(v_base_date, 'YYYY-MM');
    v_m1 TEXT := to_char(v_base_date + interval '1 month', 'YYYY-MM');
    v_m2 TEXT := to_char(v_base_date + interval '2 months', 'YYYY-MM');
    v_m3 TEXT := to_char(v_base_date + interval '3 months', 'YYYY-MM');
    v_m4 TEXT := to_char(v_base_date + interval '4 months', 'YYYY-MM');
    v_m5 TEXT := to_char(v_base_date + interval '5 months', 'YYYY-MM');
    v_mod1 UUID;
    v_mod2 UUID;
    v_mod3 UUID;
    v_mod4 UUID;
    v_b1 UUID;
    v_b2 UUID;
    v_b3 UUID;
BEGIN
    -- Bestehende Daten dieses Accounts sauber entfernen
    DELETE FROM public.active_timers   WHERE user_id = p_user_id;
    DELETE FROM public.study_sessions  WHERE user_id = p_user_id;
    DELETE FROM public.study_blocks    WHERE user_id = p_user_id;
    DELETE FROM public.monthly_targets WHERE user_id = p_user_id;
    DELETE FROM public.modules         WHERE user_id = p_user_id;

    IF p_persona = 'anna' THEN
        -- Anna Muster (40 Std./Monat, Schwelle 3 Tage -> Überlast in Monat 3 & FA-07 aktiv)
        INSERT INTO public.profiles (id, full_name, monthly_capacity_hours, inactivity_threshold_days, planning_start_month, created_at, updated_at)
        VALUES (p_user_id, 'Anna Muster', 40, 3, v_m0, (CURRENT_DATE - 16)::timestamptz, now())
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            monthly_capacity_hours = EXCLUDED.monthly_capacity_hours,
            inactivity_threshold_days = EXCLUDED.inactivity_threshold_days,
            planning_start_month = EXCLUDED.planning_start_month,
            created_at = EXCLUDED.created_at,
            updated_at = now();

        -- 4 Module exakt gemäß SeedService
        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'ISEF01', 'Projekt Software Engineering', 'Projektbericht', (v_base_date + interval '2 months' + interval '17 days')::date, 5, 70, '#0369A1', 'in_progress', NULL, (CURRENT_DATE - 16)::timestamptz)
        RETURNING id INTO v_mod1;

        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBITSEC', 'IT-Sicherheit', 'Klausur', (v_base_date + interval '3 months' + interval '25 days')::date, 5, 60, '#EA580C', 'in_progress', NULL, (CURRENT_DATE - 16)::timestamptz)
        RETURNING id INTO v_mod2;

        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBIAD', 'Algorithmen & Datenstrukturen', 'Klausur', (v_base_date + interval '4 months' + interval '27 days')::date, 5, 55, '#D97706', 'open', NULL, (CURRENT_DATE - 16)::timestamptz)
        RETURNING id INTO v_mod3;

        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBDBS', 'Datenbanksysteme', 'Fallstudie', (v_base_date + interval '5 months' + interval '25 days')::date, 5, 45, '#0D9488', 'done', CURRENT_DATE - 8, (CURRENT_DATE - 16)::timestamptz)
        RETURNING id INTO v_mod4;

        -- 6-Monats-Matrix (Monat 3 bewusst 44 Std. > 40 Std. Kapazität für FA-02-Test)
        INSERT INTO public.monthly_targets (user_id, module_id, target_month, planned_hours) VALUES
            (p_user_id, v_mod1, v_m0, 24), (p_user_id, v_mod1, v_m1, 24), (p_user_id, v_mod1, v_m2, 22),
            (p_user_id, v_mod2, v_m0, 10), (p_user_id, v_mod2, v_m1, 12), (p_user_id, v_mod2, v_m2, 18), (p_user_id, v_mod2, v_m3, 20),
            (p_user_id, v_mod3, v_m0,  4), (p_user_id, v_mod3, v_m1,  4), (p_user_id, v_mod3, v_m2,  4), (p_user_id, v_mod3, v_m3, 16), (p_user_id, v_mod3, v_m4, 22), (p_user_id, v_mod3, v_m5, 5),
            (p_user_id, v_mod4, v_m3,  4), (p_user_id, v_mod4, v_m4, 16), (p_user_id, v_mod4, v_m5, 25);

        -- 9 geplante Lerneinheiten & Zwischenziele (inkl. 2 überfälliger Blöcke)
        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at)
        VALUES (p_user_id, v_mod1, 'MS 1 Projektkonfiguration finalisieren & abgeben', CURRENT_DATE - 12, 180, true, 'done', CURRENT_DATE - 12)
        RETURNING id INTO v_b1;

        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at)
        VALUES (p_user_id, v_mod4, 'ER-Modell & Normalisierung (1NF–3NF) abschließen', CURRENT_DATE - 8, 150, true, 'done', CURRENT_DATE - 8)
        RETURNING id INTO v_b2;

        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at)
        VALUES (p_user_id, v_mod1, 'MS 2 Projektvideo Skript & Architektur-Folie', CURRENT_DATE - 5, 120, true, 'done', CURRENT_DATE - 5)
        RETURNING id INTO v_b3;

        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at) VALUES
            (p_user_id, v_mod2, 'Kryptografie-Skript Kap. 2 & PKI zusammenfassen', CURRENT_DATE - 4, 90, true, 'open', NULL),
            (p_user_id, v_mod3, 'Übungsblatt Sortieralgorithmen (Quicksort/Mergesort)', CURRENT_DATE - 2, 120, false, 'open', NULL),
            (p_user_id, v_mod1, 'MS 3 Qualitätsplanung & Testfälle ausarbeiten', CURRENT_DATE + 2, 150, true, 'open', NULL),
            (p_user_id, v_mod2, 'Altklausur IT-Sicherheit (Teil 1) unter Zeitdruck lösen', CURRENT_DATE + 5, 90, true, 'open', NULL),
            (p_user_id, v_mod1, 'Prototyp-Review & Datenbankschema abstimmen', CURRENT_DATE + 8, 120, false, 'open', NULL),
            (p_user_id, v_mod1, 'MS 4 Softwaresystem & Systemdokumentation', (v_base_date + interval '1 month' + interval '20 days')::date, 240, true, 'open', NULL);

        -- 7 Lernzeit-Buchungen (letzte Buchung vor 5 Tagen -> FA-07 aktiv)
        INSERT INTO public.study_sessions (user_id, module_id, block_id, session_date, duration_minutes, note, source) VALUES
            (p_user_id, v_mod4, v_b2, CURRENT_DATE - 16, 240, 'SQL-Joins & Indizes wiederholt', 'stopwatch'),
            (p_user_id, v_mod1, v_b1, CURRENT_DATE - 14, 270, 'Projektstrukturplan & Risikoregister erstellt', 'stopwatch'),
            (p_user_id, v_mod1, v_b1, CURRENT_DATE - 12, 210, 'Finales Review MS 1 im Team', 'manual'),
            (p_user_id, v_mod4, v_b2, CURRENT_DATE - 9,  330, 'Fallstudie Datenbanksysteme ausgearbeitet', 'stopwatch'),
            (p_user_id, v_mod4, NULL, CURRENT_DATE - 8,  210, 'Fallstudie Korrektur & Abgabe', 'stopwatch'),
            (p_user_id, v_mod2, NULL, CURRENT_DATE - 7,  150, 'Grundlagen IT-Grundschutz & Schutzziele', 'stopwatch'),
            (p_user_id, v_mod1, v_b3, CURRENT_DATE - 5,  195, 'Architektur-Skizze & Video-Drehbuch MS 2', 'stopwatch');

    ELSIF p_persona = 'max' THEN
        -- Max Beispiel (100 Std./Monat, heute aktiv -> im Plan, FA-07 inaktiv)
        INSERT INTO public.profiles (id, full_name, monthly_capacity_hours, inactivity_threshold_days, planning_start_month, created_at, updated_at)
        VALUES (p_user_id, 'Max Beispiel', 100, 3, v_m0, (CURRENT_DATE - 10)::timestamptz, now())
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            monthly_capacity_hours = EXCLUDED.monthly_capacity_hours,
            inactivity_threshold_days = EXCLUDED.inactivity_threshold_days,
            planning_start_month = EXCLUDED.planning_start_month,
            created_at = EXCLUDED.created_at,
            updated_at = now();

        -- 3 eigene Module für Mandanten-Isolationstest (QA-04)
        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBWEB', 'Web-Anwendungsentwicklung', 'Projektbericht', (v_base_date + interval '2 months' + interval '27 days')::date, 5, 120, '#0369A1', 'in_progress', NULL, (CURRENT_DATE - 10)::timestamptz)
        RETURNING id INTO v_mod1;

        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBMATH', 'Mathematik Grundlagen II', 'Klausur', (v_base_date + interval '4 months' + interval '14 days')::date, 5, 140, '#0D9488', 'in_progress', NULL, (CURRENT_DATE - 10)::timestamptz)
        RETURNING id INTO v_mod2;

        INSERT INTO public.modules (user_id, code, title, exam_type, due_date, ects, target_hours, color, status, completed_at, created_at)
        VALUES (p_user_id, 'DLBITPM', 'IT-Projektmanagement', 'Hausarbeit', (v_base_date + interval '5 months' + interval '19 days')::date, 5, 100, '#EA580C', 'open', NULL, (CURRENT_DATE - 10)::timestamptz)
        RETURNING id INTO v_mod3;

        -- 6-Monats-Matrix (alle Monate unter 100 Std. Kapazität)
        INSERT INTO public.monthly_targets (user_id, module_id, target_month, planned_hours) VALUES
            (p_user_id, v_mod1, v_m0, 45), (p_user_id, v_mod1, v_m1, 45), (p_user_id, v_mod1, v_m2, 30),
            (p_user_id, v_mod2, v_m0, 35), (p_user_id, v_mod2, v_m1, 30), (p_user_id, v_mod2, v_m2, 35), (p_user_id, v_mod2, v_m3, 25), (p_user_id, v_mod2, v_m4, 15),
            (p_user_id, v_mod3, v_m0, 10), (p_user_id, v_mod3, v_m1, 10), (p_user_id, v_mod3, v_m2, 15), (p_user_id, v_mod3, v_m3, 25), (p_user_id, v_mod3, v_m4, 25), (p_user_id, v_mod3, v_m5, 15);

        -- 4 Lerneinheiten (alle im Plan)
        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at)
        VALUES (p_user_id, v_mod1, 'REST-API & JSON-Authentifizierung implementieren', CURRENT_DATE - 1, 180, true, 'done', CURRENT_DATE - 1)
        RETURNING id INTO v_b1;

        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at)
        VALUES (p_user_id, v_mod2, 'Lineare Algebra: Matrizen & Determinanten', CURRENT_DATE, 120, true, 'done', CURRENT_DATE)
        RETURNING id INTO v_b2;

        INSERT INTO public.study_blocks (user_id, module_id, title, scheduled_date, planned_minutes, is_milestone, status, completed_at) VALUES
            (p_user_id, v_mod1, 'Responsive UI-Komponenten testen', CURRENT_DATE + 2, 150, false, 'open', NULL),
            (p_user_id, v_mod3, 'Gliederung Hausarbeit mit Tutor abstimmen', CURRENT_DATE + 4, 90, true, 'open', NULL);

        -- 4 Lernzeit-Buchungen (heute aktiv -> keine Inaktivitätswarnung)
        INSERT INTO public.study_sessions (user_id, module_id, block_id, session_date, duration_minutes, note, source) VALUES
            (p_user_id, v_mod1, v_b1, CURRENT_DATE - 10, 360, 'Frontend-Architektur aufgesetzt', 'stopwatch'),
            (p_user_id, v_mod2, NULL, CURRENT_DATE - 6,  300, 'Übungsaufgaben Analysis I', 'stopwatch'),
            (p_user_id, v_mod1, v_b1, CURRENT_DATE - 1,  240, 'API-Endpunkte integriert', 'stopwatch'),
            (p_user_id, v_mod2, v_b2, CURRENT_DATE,      180, 'Matrizenrechnung abgeschlossen', 'stopwatch');
    END IF;
END;
$$;

-- Interne Hilfsfunktion für Client-Rollen sperren (Defense in Depth)
REVOKE ALL ON FUNCTION public._seed_demo_account(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Öffentliche RPC-Funktion: setzt ausschließlich den aktuell angemeldeten Demo-Account zurück
CREATE OR REPLACE FUNCTION public.reset_my_demo_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentifizierung erforderlich.';
    END IF;

    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

    IF v_email = 'anna.muster@example.org' THEN
        PERFORM public._seed_demo_account(v_uid, 'anna');
        RETURN jsonb_build_object('status', 'ok', 'persona', 'anna', 'message', 'Demo-Daten für Anna Muster wurden tagesaktuell zurückgesetzt.');
    ELSIF v_email = 'max.beispiel@example.org' THEN
        PERFORM public._seed_demo_account(v_uid, 'max');
        RETURN jsonb_build_object('status', 'ok', 'persona', 'max', 'message', 'Demo-Daten für Max Beispiel wurden tagesaktuell zurückgesetzt.');
    ELSE
        RAISE EXCEPTION 'Der Demo-Reset ist ausschließlich für die fiktiven Test-Accounts (Anna Muster & Max Beispiel) freigegeben.';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_my_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_my_demo_data() TO authenticated;