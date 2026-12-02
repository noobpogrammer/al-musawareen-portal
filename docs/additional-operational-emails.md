# Additional operational email notifications

October 18, 2026. Implements the requested notifications for items 1–5, excluding
Safar Mode. Public coverage notifications were subsequently connected; see
[Connected remaining templates](connected-email-templates.md) for the current behavior.

## Recipients and content

All new notifications send a member message to the affected approved member and
a separate administrator message to all approved administrators. Saved profile
email addresses are used. Duplicate addresses receive one message per invocation.
The sender remains `Al Musawareen <admin@almusawereen.com>`.

| Action | Subject | Included details |
|---|---|---|
| Assignment soft deletion | Assignment Deleted — Al Musawareen | Assignment, date, zone, and confirmation that reports/grades/stars/history are preserved |
| Shot-report insert | Shot Report Submitted — Al Musawareen | Assignment, submission method, submitted timestamp |
| Shot-report content update/resubmission | Shot Report Resubmitted — Al Musawareen | Assignment, method, submitted timestamp |
| Miqaat request accepted/declined | Miqaat Request Response — Al Musawareen | Miqaat, date range, response, and decline reason when present |
| Sharaf allocation removed | Sharaf Allocation Removed — Al Musawareen | Event, date, location from the removed row |
| Roles or permissions changed | Roles and Permissions Updated — Al Musawareen | Current roles and enabled permissions |
| Approved member profile changed | Profile Updated — Al Musawareen | Names of changed fields, without reproducing contact details or photo URLs |

Report-grade, override, and red-flag-only edits do not trigger resubmission emails.
No-op profile/access changes and repeated identical Miqaat statuses do not trigger
extra messages. Pending/rejected profile edits do not generate the new approved-
member notifications. A single update changing access and profile fields creates
one notification for each category. Reports logged from physical-card ingestion
also generate report notifications.

## Detailed assignment-created member and administrator emails

The existing administrator subject remains `Assignment Created — Al Musawareen`.
Its body now includes Miqaat, date, start/end time, zone, touch points, data-copying
deadline, notes, and assigned member names with ITS numbers. The frontend passes
the saved assignment ID; the function retrieves canonical details and recipients
from Supabase. Missing times/zone/deadline show `Not specified`; missing notes show
`None`. Both member and administrator emails now share the full assignment details; the administrator copy additionally lists assigned members and ITS numbers.

The updated frontend is needed to pass the assignment ID. Requests without the assignment ID are rejected with HTTP 400, preventing silently incomplete assignment-created messages.

## Implementation and security

Migration `20261018072622_additional_operational_email_notifications.sql` adds
AFTER-change triggers on assignments, shot_reports, miqaat_requests,
sharaf_allocations, and members. The pg_net requests dispatch after commit; rolled-
back transactions send no messages. No historical rows or rating calculations
are changed, and no new notification call is made from the browser.

Private trigger functions use a fixed empty search path and have EXECUTE revoked
from PUBLIC, anon, and authenticated. The trigger needs SECURITY DEFINER to read
the existing Vault secret and enqueue the webhook after an RLS-authorized write.
The Edge Function accepts the seven new types only with the matching existing
registration webhook secret. This handles member actions and administrator self-
demotion without trusting browser-supplied notification text. Existing registration
webhooks and user-token checks for older notification types are preserved. RLS is
not disabled or broadened by this migration.

A missing webhook secret or enqueue failure raises a database warning without
undoing the operational change. This uses the existing asynchronous notification
pattern; there is no automatic retry or durable email outbox. SMTP partial failures
are returned as HTTP 207. Delivery result logs include notification type and
attempted/sent/failed counts, without credentials or message contents.

## Public coverage-request form explanation

The form stores an external organization's request in `coverage_requests` for
administrator review. Its `coverage_request_received` template is now connected
by the subsequent migration and tells approved administrators:

- Subject: `New Event Coverage Request`
- Body: `A new external coverage request has been received.`
- Details: organization name and event/Miqaat name.

This email does not confirm receipt to the requester or allocate a photographer.
See [Connected remaining templates](connected-email-templates.md) for deployment and test results.

## Checks

- `node --test tests/operationalEmail.test.mjs`: 11 passed. Checks every new
  notification's member/admin routing, webhook-only authorization, sender,
  escaping, detailed assignment data, retained registration/CORS behavior, and
  SMTP failure responses. SMTP is mocked in these tests.
- `supabase/tests/additional_operational_emails.sql`: passed against Supabase,
  first with the migration rolled back and then after CLI deployment. Checks all
  seven types and both Miqaat responses, no-op/grade exclusions, deletion
  snapshots, history preservation, and function permissions. All fixtures and
  queued HTTP requests are rolled back; this test sends no messages.
- Existing assignment-history tests, frontend lint, and build pass.
- Security advisors show the pre-existing warnings on other functions and Auth
  settings; neither new private function is flagged.

Safar Mode emails remain disabled. The frontend has not been deployed or pushed.

## Deployed/live verification

- Edge Function version **14, ACTIVE**, deployed through Supabase CLI.
- Migration deployed through `supabase db push`; only the reviewed migration was pending.
- A dedicated administrator and photographer identity were created for the live
  test. The test photographer used the previously authorized photographer inbox;
  no existing member's roles, profile, or performance records were changed.
- Detailed assignment-created request: HTTP 200, `attempted: 2, sent: 2, failed: 0`.
- Database-triggered `shot_report_submitted`: webhook response HTTP 200,
  `attempted: 2, sent: 2, failed: 0` (pg_net request 33).
- Database-triggered `assignment_deleted`: webhook response HTTP 200,
  `attempted: 2, sent: 2, failed: 0` (pg_net request 34).
- Test assignment was safely deleted; its report and assignment link were
  preserved. Test auth accounts and temporary credential files were removed.
- The two test-registration webhook calls returned expected HTTP 409 because the
  test profiles were already approved when the asynchronous webhook ran. They
  sent no pending-registration emails.

These results establish SMTP acceptance for both recipients in the three live
workflows. Inbox receipt and visual formatting of the new messages require the
recipient's confirmation. The other new workflows were verified with rolled-back
database tests and mocked transport tests, not real inbox delivery tests.

## Follow-up: missing details in the photographer email

The recipient confirmed receiving the deletion and shot-report emails, but reported
no details in assignment creation. The earlier change had expanded only the
administrator template; the photographer template still contained its original
short text. Both templates now use the same assignment-detail rows in HTML and
plain text. Tests assert full details in both, and a request missing assignmentId
is rejected instead of sending a short fallback. A fresh controlled email was
sent to the photographer and administrator for visual confirmation.

The follow-up fix is deployed as Edge Function version **15, ACTIVE**. The fresh
assignment-created request returned `attempted: 2, sent: 2, failed: 0`. Its dedicated
assignment was safely deleted and the temporary administrator account removed.
