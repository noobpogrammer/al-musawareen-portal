-- Owner-only integration test. Fixtures and pg_net requests roll back together;
-- no email is sent, no real member/assignment is changed, and no secret is output.
DO $test$
DECLARE
  admin_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  assignment_id uuid := gen_random_uuid();
  report_id uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  allocation_id uuid := gen_random_uuid();
  kind text;
  queued integer;
  report_before jsonb;
BEGIN
  BEGIN
    INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT id,id::text || '@example.invalid',jsonb_build_object('its_id',its,'full_name','Operational email regression','mobile','test')
      FROM (VALUES (admin_id,'99182001'),(member_id,'99182002')) f(id,its);
    UPDATE public.members SET status='approved',role='admin',roles=ARRAY['admin'] WHERE id=admin_id;
    UPDATE public.members SET status='approved' WHERE id=member_id;
    INSERT INTO public.assignments(id,date,miqaat_name,zone,topics,assigned_users)
      VALUES(assignment_id,'2026-10-18','EMAIL REGRESSION','Test','["A","B"]',ARRAY['99182002']);
    INSERT INTO public.shot_reports(id,assignment_id,its_number,user_name,assignment_title,notes)
      VALUES(report_id,assignment_id,'99182002','Operational email regression','EMAIL REGRESSION','First submission');
    UPDATE public.shot_reports SET notes='Resubmitted content' WHERE id=report_id;
    -- Grading, flags, and star overrides must not be mistaken for resubmission.
    UPDATE public.shot_reports SET grade='A',admin_override='{"goldStars":3,"redStars":0,"isOverride":true}' WHERE id=report_id;
    SELECT to_jsonb(r) INTO report_before FROM public.shot_reports r WHERE id=report_id;
    INSERT INTO public.miqaat_requests(id,miqaat_name,from_date,to_date,member_responses)
      VALUES(request_id,'EMAIL REGRESSION','2026-10-18','2026-10-19','{"99182002":{"status":"pending"}}');
    UPDATE public.miqaat_requests SET member_responses='{"99182002":{"status":"accepted"}}' WHERE id=request_id;
    UPDATE public.miqaat_requests SET member_responses='{"99182002":{"status":"declined","declineReason":"Test conflict"}}' WHERE id=request_id;
    -- Same status with a refreshed timestamp must not send another response email.
    UPDATE public.miqaat_requests SET member_responses='{"99182002":{"status":"declined","declineReason":"Test conflict","respondedAt":"later"}}' WHERE id=request_id;
    INSERT INTO public.sharaf_allocations(id,its_number,event_type,location,date)
      VALUES(allocation_id,'99182002','EMAIL REGRESSION','Test location','2026-10-18');
    DELETE FROM public.sharaf_allocations WHERE id=allocation_id;
    UPDATE public.members SET roles=ARRAY['photographer','coordinator'],hr_permissions='{"viewAssignments":true}' WHERE id=member_id;
    UPDATE public.members SET dp_url='https://example.invalid/test-avatar.png' WHERE id=member_id;
    -- A no-op profile update must not send another email.
    UPDATE public.members SET dp_url=dp_url WHERE id=member_id;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
    PERFORM public.delete_assignment_safely(assignment_id);
    FOREACH kind IN ARRAY ARRAY['assignment_deleted','shot_report_submitted','shot_report_resubmitted','miqaat_response','sharaf_removed','member_access_updated','member_profile_updated'] LOOP
      SELECT count(*) INTO queued FROM net.http_request_queue
        WHERE convert_from(body,'UTF8')::jsonb->>'notificationType'=kind
          AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99182002"]';
      IF queued <> (CASE WHEN kind='miqaat_response' THEN 2 ELSE 1 END) THEN
        RAISE EXCEPTION 'FAIL: % expected count differs, got %',kind,queued;
      END IF;
    END LOOP;
    IF (SELECT to_jsonb(r) FROM public.shot_reports r WHERE id=report_id) IS DISTINCT FROM report_before THEN
      RAISE EXCEPTION 'FAIL: deletion changed historical report';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='sharaf_removed'
      AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99182002"]'
      AND convert_from(body,'UTF8')::jsonb->'data'->>'event'='EMAIL REGRESSION') THEN
      RAISE EXCEPTION 'FAIL: removed Sharaf event snapshot missing';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='miqaat_response'
      AND convert_from(body,'UTF8')::jsonb->'data'->>'declineReason'='Test conflict') THEN
      RAISE EXCEPTION 'FAIL: Miqaat decline reason missing';
    END IF;
    IF has_function_privilege('authenticated','private.dispatch_change_email(text,text[],jsonb)','EXECUTE') OR
       has_function_privilege('anon','private.notify_operational_change()','EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: private webhook functions callable by clients';
    END IF;
    RAISE EXCEPTION USING ERRCODE='P9999',MESSAGE='PASS; roll back all fixtures and requests';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM public.assignments WHERE id=assignment_id) OR
     EXISTS(SELECT 1 FROM auth.users WHERE id IN(admin_id,member_id)) THEN
    RAISE EXCEPTION 'FAIL: test fixtures not rolled back';
  END IF;
END $test$;
SELECT 'PASS: all seven notification types enqueued; accepted/declined responses and deletion snapshots correct; grades/no-op changes ignored; history preserved; private functions protected; fixtures and requests rolled back' AS result;
