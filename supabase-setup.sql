-- ============================================================================
-- Asia Pacific University MUN Club — Supabase PostgreSQL Schema, RLS & Storage
-- Run this entire script ONCE in your Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Non-exposed private schema for internal RLS helper functions
--    (Never exposed to PostgREST Data API; avoids public SECURITY DEFINER endpoints)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

-- 2. Core Tables
CREATE TABLE IF NOT EXISTS public.departments (
  id text PRIMARY KEY,
  name text NOT NULL,
  code text NOT NULL,
  description text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT 'blue',
  head_member_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS departments_name_lower_uidx ON public.departments (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS departments_code_upper_uidx ON public.departments (upper(code));

CREATE TABLE IF NOT EXISTS public.members (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin_board', 'dept_head', 'member')),
  title text NOT NULL DEFAULT 'Member',
  department_id text NOT NULL REFERENCES public.departments(id) ON UPDATE CASCADE,
  color text NOT NULL DEFAULT 'blue',
  active boolean NOT NULL DEFAULT true,
  points integer NOT NULL DEFAULT 0,
  strikes integer NOT NULL DEFAULT 0 CHECK (strikes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS members_email_lower_uidx ON public.members (lower(email));
CREATE INDEX IF NOT EXISTS members_department_id_idx ON public.members (department_id);
CREATE INDEX IF NOT EXISTS members_role_active_idx ON public.members (role, active);

CREATE TABLE IF NOT EXISTS public.club_users (
  auth_uid uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  member_id text NOT NULL UNIQUE REFERENCES public.members(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin_board', 'dept_head', 'member')),
  department_id text NOT NULL REFERENCES public.departments(id) ON UPDATE CASCADE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS club_users_email_lower_uidx ON public.club_users (lower(email));
CREATE INDEX IF NOT EXISTS club_users_department_id_idx ON public.club_users (department_id);

CREATE TABLE IF NOT EXISTS public.tasks (
  id text PRIMARY KEY,
  department_id text NOT NULL REFERENCES public.departments(id) ON UPDATE CASCADE,
  department_name text NOT NULL,
  assignee_id text NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  assignee_name text NOT NULL,
  assignee_email text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  deadline date NOT NULL,
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'submitted', 'approved', 'rejected')),
  evidence_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  submission_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  submission_notes text NOT NULL DEFAULT '',
  submitted_by_uid text,
  submitted_by_email text,
  submitted_by_name text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  verified_by_uid text,
  verified_by_name text NOT NULL DEFAULT '',
  verified_at timestamptz,
  verification_comment text NOT NULL DEFAULT '',
  week_key text NOT NULL,
  verified_week_key text,
  created_by_uid text NOT NULL DEFAULT '',
  created_by_name text NOT NULL DEFAULT '',
  created_by_role text NOT NULL DEFAULT '',
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tasks_department_deadline_idx ON public.tasks (department_id, deadline);
CREATE INDEX IF NOT EXISTS tasks_assignee_id_idx ON public.tasks (assignee_id);
CREATE INDEX IF NOT EXISTS tasks_assignee_email_lower_idx ON public.tasks (lower(assignee_email));
CREATE INDEX IF NOT EXISTS tasks_status_idx ON public.tasks (status);

CREATE TABLE IF NOT EXISTS public.score_records (
  id text PRIMARY KEY,
  member_id text NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  member_name text NOT NULL,
  member_email text NOT NULL,
  department_id text NOT NULL REFERENCES public.departments(id) ON UPDATE CASCADE,
  type text NOT NULL CHECK (type IN ('points', 'strike')),
  delta integer NOT NULL CHECK (delta <> 0),
  severity text NOT NULL DEFAULT '',
  category text NOT NULL,
  reason text NOT NULL,
  related_task_id text NOT NULL DEFAULT '',
  date date NOT NULL DEFAULT CURRENT_DATE,
  week_key text NOT NULL,
  recorded_by_uid text NOT NULL,
  recorded_by_name text NOT NULL,
  recorded_by_role text NOT NULL,
  recorded_by_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS score_records_department_date_idx ON public.score_records (department_id, date DESC);
CREATE INDEX IF NOT EXISTS score_records_member_id_idx ON public.score_records (member_id);
CREATE INDEX IF NOT EXISTS score_records_member_email_lower_idx ON public.score_records (lower(member_email));

-- 3. Explicit Data API Privileges (authenticated only; revoke anon completely)
REVOKE ALL ON public.departments, public.members, public.club_users, public.tasks, public.score_records FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments, public.members, public.club_users, public.tasks, public.score_records TO authenticated;

-- 4. Private RLS Helper Functions (SECURITY DEFINER in private schema, strict search_path)
CREATE OR REPLACE FUNCTION private.current_club_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT cu.role
  FROM public.club_users cu
  WHERE cu.auth_uid = (SELECT auth.uid())
    AND cu.active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_department_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT cu.department_id
  FROM public.club_users cu
  WHERE cu.auth_uid = (SELECT auth.uid())
    AND cu.active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_member_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT cu.member_id
  FROM public.club_users cu
  WHERE cu.auth_uid = (SELECT auth.uid())
    AND cu.active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_user_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT lower(cu.email)
  FROM public.club_users cu
  WHERE cu.auth_uid = (SELECT auth.uid())
    AND cu.active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_admin_board()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_club_role() = 'admin_board', false);
$$;

CREATE OR REPLACE FUNCTION private.is_dept_head()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_club_role() = 'dept_head', false);
$$;

GRANT EXECUTE ON FUNCTION private.current_club_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_department_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_member_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_user_email() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin_board() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_dept_head() TO authenticated;

-- 5. Enable Row-Level Security on ALL tables
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_records ENABLE ROW LEVEL SECURITY;

-- 5a. club_users policies
DROP POLICY IF EXISTS "club_users_select" ON public.club_users;
CREATE POLICY "club_users_select" ON public.club_users
  FOR SELECT TO authenticated
  USING (auth_uid = (SELECT auth.uid()) OR private.is_admin_board());

DROP POLICY IF EXISTS "club_users_insert_admin" ON public.club_users;
CREATE POLICY "club_users_insert_admin" ON public.club_users
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_board());

DROP POLICY IF EXISTS "club_users_update_admin" ON public.club_users;
CREATE POLICY "club_users_update_admin" ON public.club_users
  FOR UPDATE TO authenticated
  USING (private.is_admin_board())
  WITH CHECK (private.is_admin_board());

-- 5b. departments policies (Strict Isolation: Dept Heads & Members ONLY see their own department)
DROP POLICY IF EXISTS "departments_select_scoped" ON public.departments;
CREATE POLICY "departments_select_scoped" ON public.departments
  FOR SELECT TO authenticated
  USING (
    private.is_admin_board()
    OR id = private.current_department_id()
  );

DROP POLICY IF EXISTS "departments_insert_admin" ON public.departments;
CREATE POLICY "departments_insert_admin" ON public.departments
  FOR INSERT TO authenticated
  WITH CHECK (private.is_admin_board());

DROP POLICY IF EXISTS "departments_update_admin" ON public.departments;
CREATE POLICY "departments_update_admin" ON public.departments
  FOR UPDATE TO authenticated
  USING (private.is_admin_board())
  WITH CHECK (private.is_admin_board());

DROP POLICY IF EXISTS "departments_delete_admin" ON public.departments;
CREATE POLICY "departments_delete_admin" ON public.departments
  FOR DELETE TO authenticated
  USING (private.is_admin_board());

-- 5c. members policies (Strict Isolation: Dept Head sees own dept only; Member sees self only)
DROP POLICY IF EXISTS "members_select_scoped" ON public.members;
CREATE POLICY "members_select_scoped" ON public.members
  FOR SELECT TO authenticated
  USING (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
    OR id = private.current_member_id()
  );

DROP POLICY IF EXISTS "members_insert_admin" ON public.members;
CREATE POLICY "members_insert_admin" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_admin_board()
    AND points = 0
    AND strikes = 0
  );

DROP POLICY IF EXISTS "members_update_admin" ON public.members;
CREATE POLICY "members_update_admin" ON public.members
  FOR UPDATE TO authenticated
  USING (private.is_admin_board())
  WITH CHECK (
    private.is_admin_board()
    AND (id <> private.current_member_id() OR (active = true AND role = 'admin_board'))
  );

-- 5d. tasks policies (Strict department isolation + role-checked updates)
DROP POLICY IF EXISTS "tasks_select_scoped" ON public.tasks;
CREATE POLICY "tasks_select_scoped" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
    OR assignee_id = private.current_member_id()
    OR lower(assignee_email) = private.current_user_email()
  );

DROP POLICY IF EXISTS "tasks_insert_leaders" ON public.tasks;
CREATE POLICY "tasks_insert_leaders" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    (private.is_admin_board() OR (private.is_dept_head() AND department_id = private.current_department_id()))
    AND status = 'not_started'
  );

DROP POLICY IF EXISTS "tasks_update_member_own" ON public.tasks;
CREATE POLICY "tasks_update_member_own" ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    (assignee_id = private.current_member_id() OR lower(assignee_email) = private.current_user_email())
    AND status IN ('not_started', 'in_progress', 'rejected')
  )
  WITH CHECK (
    (assignee_id = private.current_member_id() OR lower(assignee_email) = private.current_user_email())
    AND status IN ('in_progress', 'submitted')
  );

DROP POLICY IF EXISTS "tasks_update_leaders" ON public.tasks;
CREATE POLICY "tasks_update_leaders" ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
  )
  WITH CHECK (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
  );

DROP POLICY IF EXISTS "tasks_delete_leaders" ON public.tasks;
CREATE POLICY "tasks_delete_leaders" ON public.tasks
  FOR DELETE TO authenticated
  USING (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
  );

-- 5e. score_records policies (Read strictly scoped; writes go through atomic record_manual_score RPC)
DROP POLICY IF EXISTS "score_records_select_scoped" ON public.score_records;
CREATE POLICY "score_records_select_scoped" ON public.score_records
  FOR SELECT TO authenticated
  USING (
    private.is_admin_board()
    OR (private.is_dept_head() AND department_id = private.current_department_id())
    OR member_id = private.current_member_id()
    OR lower(member_email) = private.current_user_email()
  );

-- 6. Atomic Transactional RPCs (Manual Scoring, Safe Dept Removal, Quarterly Reset, First-Admin Bootstrap)

-- 6a. Manual-only points & strikes RPC (enforces never-self, dept isolation, bounded deltas)
CREATE OR REPLACE FUNCTION public.record_manual_score(
  p_record_id text,
  p_member_id text,
  p_type text,
  p_delta integer,
  p_severity text,
  p_category text,
  p_reason text,
  p_related_task_id text,
  p_date date,
  p_week_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor public.club_users%ROWTYPE;
  v_target public.members%ROWTYPE;
  v_new_points integer;
  v_new_strikes integer;
BEGIN
  SELECT * INTO v_actor
  FROM public.club_users
  WHERE auth_uid = (SELECT auth.uid()) AND active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('admin_board', 'dept_head') THEN
    RAISE EXCEPTION 'Only Admin / Board or Department Heads can give points or strikes.';
  END IF;

  SELECT * INTO v_target
  FROM public.members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
  END IF;

  IF v_target.id = v_actor.member_id OR lower(v_target.email) = lower(v_actor.email) THEN
    RAISE EXCEPTION 'You cannot modify your own points or strikes.';
  END IF;

  IF v_actor.role = 'dept_head' THEN
    IF v_target.department_id <> v_actor.department_id THEN
      RAISE EXCEPTION 'Department Heads can only score members within their own department.';
    END IF;
    IF v_target.role = 'admin_board' THEN
      RAISE EXCEPTION 'Department Heads cannot modify Admin / Board scores.';
    END IF;
  END IF;

  IF p_type = 'points' THEN
    IF p_delta = 0 OR p_delta < -500 OR p_delta > 500 THEN
      RAISE EXCEPTION 'Points adjustment must be a non-zero whole number between -500 and +500.';
    END IF;
    v_new_points := v_target.points + p_delta;
    v_new_strikes := v_target.strikes;
  ELSIF p_type = 'strike' THEN
    IF p_delta NOT IN (-1, 1) THEN
      RAISE EXCEPTION 'Strike adjustment must be +1 or -1.';
    END IF;
    v_new_points := v_target.points;
    v_new_strikes := v_target.strikes + p_delta;
    IF v_new_strikes < 0 THEN
      RAISE EXCEPTION 'This member already has 0 active strikes.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid score record type.';
  END IF;

  INSERT INTO public.score_records (
    id, member_id, member_name, member_email, department_id,
    type, delta, severity, category, reason, related_task_id,
    date, week_key, recorded_by_uid, recorded_by_name, recorded_by_role, recorded_by_email
  ) VALUES (
    p_record_id, v_target.id, v_target.name, lower(v_target.email), v_target.department_id,
    p_type, p_delta, COALESCE(p_severity, ''), p_category, p_reason, COALESCE(p_related_task_id, ''),
    COALESCE(p_date, CURRENT_DATE), p_week_key, (SELECT auth.uid())::text, v_actor.name, v_actor.role, lower(v_actor.email)
  );

  PERFORM set_config('app.allow_score_mutation', 'true', true);
  UPDATE public.members
  SET points = v_new_points,
      strikes = v_new_strikes,
      updated_at = now()
  WHERE id = v_target.id;

  RETURN jsonb_build_object('id', p_record_id, 'points', v_new_points, 'strikes', v_new_strikes);
END;
$$;

-- 6b. Safe Department Removal RPC (Admin / Board only)
CREATE OR REPLACE FUNCTION public.remove_department_safe(
  p_department_id text,
  p_reassign_to_id text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_count integer;
  v_member_count integer;
  v_task_count integer;
  v_target_name text;
BEGIN
  IF NOT private.is_admin_board() THEN
    RAISE EXCEPTION 'Only Admin / Board members can remove departments.';
  END IF;

  SELECT count(*) INTO v_dept_count FROM public.departments;
  IF v_dept_count <= 1 THEN
    RAISE EXCEPTION 'At least one department must remain in the club.';
  END IF;

  SELECT count(*) INTO v_member_count FROM public.members WHERE department_id = p_department_id;
  SELECT count(*) INTO v_task_count FROM public.tasks WHERE department_id = p_department_id;

  IF (v_member_count > 0 OR v_task_count > 0) THEN
    IF COALESCE(p_reassign_to_id, '') = '' OR p_reassign_to_id = p_department_id THEN
      RAISE EXCEPTION 'Select a different destination department to reassign members and tasks first.';
    END IF;
    SELECT name INTO v_target_name FROM public.departments WHERE id = p_reassign_to_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination department not found.';
    END IF;

    UPDATE public.members
    SET department_id = p_reassign_to_id,
        role = CASE WHEN role = 'dept_head' THEN 'member' ELSE role END,
        updated_at = now()
    WHERE department_id = p_department_id;

    UPDATE public.club_users
    SET department_id = p_reassign_to_id,
        role = CASE WHEN role = 'dept_head' THEN 'member' ELSE role END
    WHERE department_id = p_department_id;

    UPDATE public.tasks
    SET department_id = p_reassign_to_id,
        department_name = v_target_name,
        updated_at = now()
    WHERE department_id = p_department_id;

    UPDATE public.score_records
    SET department_id = p_reassign_to_id
    WHERE department_id = p_department_id;
  END IF;

  DELETE FROM public.departments WHERE id = p_department_id;
END;
$$;

-- 6c. Quarterly Reset RPC (Admin / Board only — run after downloading JSON/CSV archive)
CREATE OR REPLACE FUNCTION public.quarterly_reset_club(
  p_clear_tasks boolean DEFAULT true,
  p_reset_points boolean DEFAULT true,
  p_reset_strikes boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tasks_removed integer := 0;
  v_scores_removed integer := 0;
BEGIN
  IF NOT private.is_admin_board() THEN
    RAISE EXCEPTION 'Only Admin / Board members can run a quarterly reset.';
  END IF;

  PERFORM set_config('app.allow_score_mutation', 'true', true);

  IF p_clear_tasks THEN
    DELETE FROM public.tasks;
    GET DIAGNOSTICS v_tasks_removed = ROW_COUNT;
  END IF;

  IF p_reset_points AND p_reset_strikes THEN
    DELETE FROM public.score_records;
    GET DIAGNOSTICS v_scores_removed = ROW_COUNT;
    UPDATE public.members SET points = 0, strikes = 0, updated_at = now();
  ELSIF p_reset_points THEN
    DELETE FROM public.score_records WHERE type = 'points';
    GET DIAGNOSTICS v_scores_removed = ROW_COUNT;
    UPDATE public.members SET points = 0, updated_at = now();
  ELSIF p_reset_strikes THEN
    DELETE FROM public.score_records WHERE type = 'strike';
    GET DIAGNOSTICS v_scores_removed = ROW_COUNT;
    UPDATE public.members SET strikes = 0, updated_at = now();
  END IF;

  RETURN jsonb_build_object('tasksRemoved', v_tasks_removed, 'scoreRecordsRemoved', v_scores_removed);
END;
$$;

-- 6d. First-Time Admin Bootstrap (ONLY works when club_users table has 0 rows)
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(
  p_name text DEFAULT 'Secretary-General'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_existing integer;
  v_member_id text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first before initializing the club.';
  END IF;

  SELECT count(*) INTO v_existing FROM public.club_users;
  IF v_existing > 0 THEN
    RAISE EXCEPTION 'Club already initialized. Ask an existing Admin / Board member to add your account.';
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Signed-in user has no email address.';
  END IF;

  v_member_id := 'APUMUN-' || upper(substr(replace(v_uid::text, '-', ''), 1, 6));

  INSERT INTO public.members (id, name, email, role, title, department_id, color, active, points, strikes)
  VALUES (v_member_id, COALESCE(NULLIF(trim(p_name), ''), 'Secretary-General'), v_email, 'admin_board', 'Secretary-General', 'dept-admin', 'navy', true, 0, 0);

  INSERT INTO public.club_users (auth_uid, member_id, email, name, role, department_id, active)
  VALUES (v_uid, v_member_id, v_email, COALESCE(NULLIF(trim(p_name), ''), 'Secretary-General'), 'admin_board', 'dept-admin', true);

  UPDATE public.departments SET head_member_id = v_member_id WHERE id = 'dept-admin';

  RETURN jsonb_build_object('memberId', v_member_id, 'email', v_email, 'role', 'admin_board');
END;
$$;

-- 6e. Atomic Department Create/Update + Head Promotion RPC
CREATE OR REPLACE FUNCTION public.save_department_safe(
  p_id text,
  p_name text,
  p_code text,
  p_description text,
  p_color text,
  p_head_member_id text DEFAULT ''
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_id text;
  v_clean_name text := trim(COALESCE(p_name, ''));
  v_clean_code text := upper(regexp_replace(trim(COALESCE(p_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_clean_head text := trim(COALESCE(p_head_member_id, ''));
  v_head_role text;
BEGIN
  IF NOT private.is_admin_board() THEN
    RAISE EXCEPTION 'Only Admin / Board members can create or edit departments.';
  END IF;

  IF v_clean_name = '' OR length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Enter a department name (up to 80 characters).';
  END IF;
  IF v_clean_code = '' THEN
    v_clean_code := upper(left(regexp_replace(v_clean_name, '[^A-Za-z0-9]', '', 'g'), 4));
  END IF;

  IF COALESCE(trim(p_id), '') = '' THEN
    v_dept_id := 'dept-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    INSERT INTO public.departments (id, name, code, description, color, head_member_id, created_at, updated_at)
    VALUES (v_dept_id, v_clean_name, v_clean_code, COALESCE(trim(p_description), ''), COALESCE(NULLIF(p_color, ''), 'blue'), v_clean_head, now(), now());
  ELSE
    v_dept_id := trim(p_id);
    UPDATE public.departments
    SET name = v_clean_name,
        code = v_clean_code,
        description = COALESCE(trim(p_description), ''),
        color = COALESCE(NULLIF(p_color, ''), 'blue'),
        head_member_id = v_clean_head,
        updated_at = now()
    WHERE id = v_dept_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Department not found.';
    END IF;
    UPDATE public.tasks SET department_name = v_clean_name, updated_at = now() WHERE department_id = v_dept_id;
  END IF;

  IF v_clean_head <> '' THEN
    SELECT role INTO v_head_role FROM public.members WHERE id = v_clean_head AND active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected department head not found or inactive.';
    END IF;

    UPDATE public.departments SET head_member_id = '', updated_at = now()
    WHERE id <> v_dept_id AND head_member_id = v_clean_head;

    UPDATE public.members
    SET department_id = v_dept_id,
        role = CASE WHEN role = 'member' THEN 'dept_head' ELSE role END,
        updated_at = now()
    WHERE id = v_clean_head;

    UPDATE public.club_users
    SET department_id = v_dept_id,
        role = CASE WHEN role = 'member' THEN 'dept_head' ELSE role END
    WHERE member_id = v_clean_head;

    UPDATE public.tasks
    SET department_id = v_dept_id,
        department_name = v_clean_name,
        updated_at = now()
    WHERE assignee_id = v_clean_head;

    UPDATE public.score_records
    SET department_id = v_dept_id
    WHERE member_id = v_clean_head;
  END IF;

  RETURN v_dept_id;
END;
$$;

-- 6f. BEFORE UPDATE Database Guard Triggers (anti-tampering defense in depth)
CREATE OR REPLACE FUNCTION private.guard_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_remaining_admins integer;
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Member login email cannot be changed after creation.';
  END IF;
  IF (NEW.points IS DISTINCT FROM OLD.points OR NEW.strikes IS DISTINCT FROM OLD.strikes)
     AND COALESCE(current_setting('app.allow_score_mutation', true), '') <> 'true' THEN
    RAISE EXCEPTION 'Points and strikes can only be changed through manual score records or quarterly reset.';
  END IF;
  IF NEW.strikes < 0 THEN
    RAISE EXCEPTION 'Strikes cannot be negative.';
  END IF;
  IF OLD.role = 'admin_board' AND OLD.active = true
     AND (NEW.role <> 'admin_board' OR NEW.active = false) THEN
    SELECT count(*) INTO v_remaining_admins
    FROM public.members
    WHERE id <> OLD.id AND role = 'admin_board' AND active = true;
    IF v_remaining_admins = 0 THEN
      RAISE EXCEPTION 'At least one active Admin / Board member must remain in the club.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_member_update
  BEFORE UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_member_update();

CREATE OR REPLACE FUNCTION private.guard_task_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text := private.current_club_role();
  v_member_id text := private.current_member_id();
  v_email text := private.current_user_email();
  v_is_assignee boolean := (OLD.assignee_id = v_member_id OR lower(OLD.assignee_email) = v_email);
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
     OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.assignee_email IS DISTINCT FROM OLD.assignee_email THEN
    RAISE EXCEPTION 'Task ownership and creation fields are immutable.';
  END IF;
  IF v_role = 'member' THEN
    IF NOT v_is_assignee THEN
      RAISE EXCEPTION 'Members can only update their own assigned tasks.';
    END IF;
    IF NEW.department_id IS DISTINCT FROM OLD.department_id
       OR NEW.department_name IS DISTINCT FROM OLD.department_name
       OR NEW.assignee_name IS DISTINCT FROM OLD.assignee_name
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.deadline IS DISTINCT FROM OLD.deadline
       OR NEW.priority IS DISTINCT FROM OLD.priority
       OR NEW.verified_by_uid IS DISTINCT FROM OLD.verified_by_uid
       OR NEW.verified_by_name IS DISTINCT FROM OLD.verified_by_name
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verified_week_key IS DISTINCT FROM OLD.verified_week_key
       OR NEW.verification_comment IS DISTINCT FROM OLD.verification_comment THEN
      RAISE EXCEPTION 'Members cannot edit task details or verification fields.';
    END IF;
    IF OLD.status NOT IN ('not_started', 'in_progress', 'rejected')
       OR NEW.status NOT IN ('in_progress', 'submitted') THEN
      RAISE EXCEPTION 'Invalid member status transition.';
    END IF;
    RETURN NEW;
  END IF;
  IF v_role = 'dept_head' AND NEW.department_id IS DISTINCT FROM OLD.department_id THEN
    RAISE EXCEPTION 'Department Heads cannot move tasks to another department.';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
    IF v_is_assignee THEN
      RAISE EXCEPTION 'You cannot verify your own submission.';
    END IF;
    IF OLD.status <> 'submitted' THEN
      RAISE EXCEPTION 'Only submitted tasks can be approved or rejected.';
    END IF;
    IF NEW.status = 'rejected' AND length(trim(COALESCE(NEW.verification_comment, ''))) = 0 THEN
      RAISE EXCEPTION 'Feedback is required when rejecting a submission.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_task_update
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_task_update();

-- Restrict RPC execute to authenticated role only (revoke from PUBLIC / anon)
REVOKE ALL ON FUNCTION public.record_manual_score(text, text, text, integer, text, text, text, text, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.remove_department_safe(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quarterly_reset_club(boolean, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bootstrap_first_admin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_department_safe(text, text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.record_manual_score(text, text, text, integer, text, text, text, text, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_department_safe(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quarterly_reset_club(boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_admin(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_department_safe(text, text, text, text, text, text) TO authenticated;

-- 7. Seed Default 5 APU MUN Club Departments
INSERT INTO public.departments (id, name, code, description, color) VALUES
  ('dept-admin', 'Admin & Secretariat', 'ADMIN', 'Executive board governance, APU club registration, and secretariat oversight.', 'navy'),
  ('dept-finance', 'Finance', 'FIN', 'APU MUN conference budgets, delegate fees, sponsorships, and receipts.', 'gold'),
  ('dept-pr', 'PR & Marketing', 'PR', 'Delegate outreach, Instagram campaigns, recruitment posters, and press corps.', 'blue'),
  ('dept-academics', 'Academics & Research', 'ACAD', 'Study guides, Rules of Procedure (RoP) workshops, and chair training.', 'teal'),
  ('dept-logistics', 'Logistics & Events', 'LOG', 'APU campus auditorium booking, country placards, name tags, and AV setup.', 'crimson')
ON CONFLICT (id) DO NOTHING;

-- 8. Private Storage Bucket for Task Evidence Files (10 MB max per file)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'mun-evidence',
  'mun-evidence',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "mun_evidence_select" ON storage.objects;
CREATE POLICY "mun_evidence_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'mun-evidence'
    AND (
      private.is_admin_board()
      OR (private.is_dept_head() AND (storage.foldername(name))[1] = private.current_department_id())
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id = (storage.foldername(name))[2]
          AND (t.assignee_id = private.current_member_id() OR lower(t.assignee_email) = private.current_user_email())
      )
    )
  );

DROP POLICY IF EXISTS "mun_evidence_insert" ON storage.objects;
CREATE POLICY "mun_evidence_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'mun-evidence'
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = (storage.foldername(name))[2]
        AND t.department_id = (storage.foldername(name))[1]
        AND (t.assignee_id = private.current_member_id() OR lower(t.assignee_email) = private.current_user_email())
        AND t.status IN ('not_started', 'in_progress', 'rejected')
    )
  );

DROP POLICY IF EXISTS "mun_evidence_update" ON storage.objects;
CREATE POLICY "mun_evidence_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'mun-evidence'
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = (storage.foldername(name))[2]
        AND (t.assignee_id = private.current_member_id() OR lower(t.assignee_email) = private.current_user_email())
    )
  )
  WITH CHECK (
    bucket_id = 'mun-evidence'
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = (storage.foldername(name))[2]
        AND (t.assignee_id = private.current_member_id() OR lower(t.assignee_email) = private.current_user_email())
    )
  );

-- 9. Enable Supabase Realtime for live dashboard updates
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.departments, public.members, public.tasks, public.score_records;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
