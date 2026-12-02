-- Run as the database owner. All fixtures, including auth users and webhook
-- enqueues, are rolled back by the inner exception block. No real rows change.
DO $test$
DECLARE
  admin_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  coordinator_id uuid := gen_random_uuid();
  pending_admin_id uuid := gen_random_uuid();
  assignment_id uuid := gen_random_uuid();
  report_id uuid := gen_random_uuid();
  dump_id uuid := gen_random_uuid();
  notification_id uuid := gen_random_uuid();
  before_assignment jsonb;
  before_report jsonb;
  before_dump jsonb;
  result jsonb;
  actor uuid;
BEGIN
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data)
    SELECT id, id::text || '@example.invalid', jsonb_build_object(
      'its_id', its, 'full_name', 'Deletion regression fixture', 'mobile', 'test')
    FROM (VALUES (admin_id, '99180001'), (member_id, '99180002'),
      (coordinator_id, '99180003'), (pending_admin_id, '99180004')) AS fixtures(id, its);
    UPDATE public.members SET status = 'approved', role = 'photographer', roles = ARRAY['photographer']
      WHERE id IN (admin_id, member_id, coordinator_id);
    -- Test admin in roles array even when the primary role is photographer.
    UPDATE public.members SET roles = ARRAY['photographer', 'admin'] WHERE id = admin_id;
    UPDATE public.members SET role = 'coordinator', roles = ARRAY['coordinator'] WHERE id = coordinator_id;
    UPDATE public.members SET role = 'admin', roles = ARRAY['admin'] WHERE id = pending_admin_id;

    INSERT INTO public.assignments (id, date, miqaat_name, zone, topics, assigned_users,
      data_copying_deadline_date, data_copying_deadline_time, member_decline_reasons)
    VALUES (assignment_id, '2026-10-01', 'DELETION REGRESSION TEST', 'Test', '["A","B","C","D"]',
      ARRAY['99180002'], '2026-10-02', '08:00 PM', '{"99180002":"Test reason"}');
    INSERT INTO public.shot_reports (id, assignment_id, its_number, user_name, assignment_title,
      grade, timestamp, completed_touch_points, admin_override, red_star_flags)
    VALUES (report_id, assignment_id, '99180002', 'Deletion regression fixture', 'Test history',
      'A', '2026-10-03T00:00:00Z', '["A","B"]',
      '{"goldStars":2.5,"redStars":2,"isOverride":true,"note":"Preserve override"}',
      '{"isLate":true,"assignmentCancelledFault":true}');
    INSERT INTO public.data_dumps (id, assignment_id, its_number, card_received, card_copied)
      VALUES (dump_id, assignment_id, '99180002', true, true);
    INSERT INTO public.assignment_notifications (id, assignment_id, its_number, member_name, assignment_title, action)
      VALUES (notification_id, assignment_id, '99180002', 'Deletion regression fixture', 'Test history', 'accepted');
    SELECT to_jsonb(a) INTO before_assignment FROM public.assignments a WHERE id = assignment_id;
    SELECT to_jsonb(r) INTO before_report FROM public.shot_reports r WHERE id = report_id;
    SELECT to_jsonb(d) INTO before_dump FROM public.data_dumps d WHERE id = dump_id;

    FOREACH actor IN ARRAY ARRAY[member_id, coordinator_id, pending_admin_id] LOOP
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      BEGIN
        PERFORM public.delete_assignment_safely(assignment_id);
        RAISE EXCEPTION 'FAIL: unauthorized RPC deletion succeeded';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      BEGIN
        UPDATE public.assignments SET deleted_at = now() WHERE id = assignment_id;
        IF FOUND THEN RAISE EXCEPTION 'FAIL: unauthorized direct deletion succeeded'; END IF;
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      EXECUTE 'RESET ROLE';
    END LOOP;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    result := public.delete_assignment_safely(assignment_id);
    IF result->>'deleted_at' IS NULL OR result->>'deleted_by' <> admin_id::text THEN
      RAISE EXCEPTION 'FAIL: deletion audit missing';
    END IF;
    IF result - 'deleted_at' - 'deleted_by' IS DISTINCT FROM before_assignment - 'deleted_at' - 'deleted_by' THEN
      RAISE EXCEPTION 'FAIL: assignment rating context changed';
    END IF;
    IF public.delete_assignment_safely(assignment_id) IS DISTINCT FROM result THEN
      RAISE EXCEPTION 'FAIL: repeated deletion not idempotent';
    END IF;
    BEGIN
      UPDATE public.assignments SET topics = '["tampered"]' WHERE id = assignment_id;
      RAISE EXCEPTION 'FAIL: historical assignment mutable';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM public.assignments WHERE id = assignment_id;
      IF FOUND THEN RAISE EXCEPTION 'FAIL: hard deletion succeeded'; END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    EXECUTE 'RESET ROLE';
    IF (SELECT to_jsonb(r) FROM public.shot_reports r WHERE id = report_id) IS DISTINCT FROM before_report THEN
      RAISE EXCEPTION 'FAIL: report, grade, stars or override changed';
    END IF;
    IF (SELECT to_jsonb(d) FROM public.data_dumps d WHERE id = dump_id) IS DISTINCT FROM before_dump THEN
      RAISE EXCEPTION 'FAIL: data dump history changed';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.assignment_notifications WHERE id = notification_id) THEN
      RAISE EXCEPTION 'FAIL: notification history lost';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', member_id, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    IF NOT EXISTS (SELECT 1 FROM public.assignments WHERE id = assignment_id AND deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'FAIL: member cannot read historical rating context';
    END IF;
    BEGIN
      PERFORM public.respond_to_assignment(assignment_id, 'accepted');
      RAISE EXCEPTION 'FAIL: deleted assignment accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    EXECUTE 'RESET ROLE';
    EXECUTE 'SET LOCAL ROLE anon';
    BEGIN
      PERFORM public.delete_assignment_safely(assignment_id);
      RAISE EXCEPTION 'FAIL: anonymous deletion allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION USING ERRCODE = 'P9999', MESSAGE = 'All checks passed; roll back fixtures';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN (admin_id, member_id, coordinator_id, pending_admin_id)) OR
     EXISTS (SELECT 1 FROM public.assignments WHERE id = assignment_id) THEN
    RAISE EXCEPTION 'FAIL: regression fixtures were not rolled back';
  END IF;
END;
$test$;
SELECT 'PASS: authorization, idempotency, immutable history, reports/grades/overrides/data dumps/notifications preserved, member history visible, deleted response rejected, anonymous denied; fixtures rolled back' AS result;
