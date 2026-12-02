-- Every fixture and pg_net request is rolled back: this test sends no email.
DO $test$
DECLARE
  first_user uuid := gen_random_uuid();
  second_user uuid := gen_random_uuid();
  report_id uuid := gen_random_uuid();
  allocation_id uuid := gen_random_uuid();
  coverage_id uuid := gen_random_uuid();
  amount integer;
BEGIN
  BEGIN
    INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT id,id::text || '@example.invalid',jsonb_build_object('its_id',its,'full_name','Remaining templates regression','mobile','test')
      FROM (VALUES(first_user,'99185001'),(second_user,'99185002')) AS f(id,its);
    UPDATE public.members SET status='approved' WHERE id IN(first_user,second_user);
    INSERT INTO public.shot_reports(id,its_number,user_name,assignment_title,grade)
      VALUES(report_id,'99185001','Remaining templates regression','REMAINING TEMPLATES TEST','Pending');
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',first_user,'role','authenticated')::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      UPDATE public.shot_reports SET grade='A-Excellent' WHERE id=report_id;
      RAISE EXCEPTION 'FAIL: member graded their own report';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    EXECUTE 'RESET ROLE';
    UPDATE public.shot_reports SET grade='A-Excellent' WHERE id=report_id;
    UPDATE public.shot_reports SET grade='A-Excellent' WHERE id=report_id;
    UPDATE public.shot_reports SET grade='Pending' WHERE id=report_id;
    UPDATE public.shot_reports SET grade='B-Good' WHERE id=report_id;
    SELECT count(*) INTO amount FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='assignment_graded'
      AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99185001"]';
    IF amount<>2 THEN RAISE EXCEPTION 'FAIL: expected exactly two review notifications, got %',amount; END IF;
    SELECT count(*) INTO amount FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='shot_report_resubmitted'
      AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99185001"]';
    IF amount<>0 THEN RAISE EXCEPTION 'FAIL: grading must not count as resubmission'; END IF;
    INSERT INTO public.sharaf_allocations(id,its_number,event_type,location,date)
      VALUES(allocation_id,'99185001','REMAINING TEMPLATES TEST','Old location','2026-10-18');
    UPDATE public.sharaf_allocations SET location='New location' WHERE id=allocation_id;
    UPDATE public.sharaf_allocations SET location=location WHERE id=allocation_id;
    UPDATE public.sharaf_allocations SET its_number='99185002' WHERE id=allocation_id;
    SELECT count(*) INTO amount FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='sharaf_updated'
      AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99185001"]';
    IF amount<>2 THEN RAISE EXCEPTION 'FAIL: expected two real Sharaf changes, got %',amount; END IF;
    IF NOT EXISTS(SELECT 1 FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='sharaf_updated'
      AND convert_from(body,'UTF8')::jsonb->'recipientItsNumbers' @> '["99185001","99185002"]') THEN
      RAISE EXCEPTION 'FAIL: reassignment must notify old and new member';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='sharaf_updated'
      AND convert_from(body,'UTF8')::jsonb->'data'->>'changeSummary'='Location: Old location → New location') THEN
      RAISE EXCEPTION 'FAIL: concrete Sharaf change summary missing';
    END IF;
    EXECUTE 'SET LOCAL ROLE anon';
    INSERT INTO public.coverage_requests(id,organization_name,contact_person,email,event_name,coverage_type)
      VALUES(coverage_id,'REGRESSION ORGANIZATION','Test','test@example.invalid','REGRESSION EVENT','both');
    EXECUTE 'RESET ROLE';
    UPDATE public.coverage_requests SET status='contacted' WHERE id=coverage_id;
    SELECT count(*) INTO amount FROM net.http_request_queue WHERE
      convert_from(body,'UTF8')::jsonb->>'notificationType'='coverage_request_received'
      AND convert_from(body,'UTF8')::jsonb->'data'->>'organization'='REGRESSION ORGANIZATION';
    IF amount<>1 THEN RAISE EXCEPTION 'FAIL: public insert must enqueue one admin notification, got %',amount; END IF;
    IF has_function_privilege('anon','private.notify_review_allocation_coverage()','EXECUTE') OR
       has_function_privilege('authenticated','private.notify_review_allocation_coverage()','EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: private trigger function exposed to clients';
    END IF;
    RAISE EXCEPTION USING ERRCODE='P9999', MESSAGE='All checks passed; rollback fixtures';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN(first_user,second_user)) OR
     EXISTS(SELECT 1 FROM public.coverage_requests WHERE id=coverage_id) THEN
    RAISE EXCEPTION 'FAIL: test fixtures not rolled back';
  END IF;
END $test$;
SELECT 'PASS: grade changes, Pending/no-op exclusions, Sharaf changes/reassignment, anonymous coverage insert, status-update exclusion and private permissions; fixtures/requests rolled back' AS result;
