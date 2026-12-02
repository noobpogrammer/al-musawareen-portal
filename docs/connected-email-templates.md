# Connected review, Sharaf-update, and coverage-request emails

October 18, 2026. Connects the three previously unused template paths while
preserving the existing subjects and message wording.

| Event | Recipients | Subject |
|---|---|---|
| Report grade changes from Pending to a reviewed grade, or one reviewed grade to another | Affected approved member and all approved administrators | Member: Al Musawareen Assignment Reviewed; admin: Assignment Reviewed — Al Musawareen |
| Sharaf allocation details change | Affected approved member(s), plus all approved administrators | Sharaf Allocation Updated — Al Musawareen |
| Public coverage request is inserted | Approved administrators only | New Event Coverage Request |

## Behavior

Review emails fire only when the saved grade changes to a nonempty, non-Pending
value. Saving the same grade, resetting to Pending, or editing unrelated report
fields does not send a review email. Grading does not send a resubmission email.
The administrator Shot Report Submissions view now provides a grade selector and
Save Grade button connected to the existing save handler. The browser no longer
sends a second review-email request. Failed saves retain the draft and display an
error; successful saves update the current UI. Review-only coordinators do not
receive this new grading control. The database also requires an approved admin
for API grade changes or inserting an already-graded report; privileged database
maintenance remains available. Report resubmissions retaining the same grade are
not blocked.

Sharaf update notifications include the event and a concrete before/after summary
for member ITS, event type, location, zone, date, start/end time, and copying
deadline. Reassignment notifies the previous and new member, with one admin copy
per administrator address. No-op updates send nothing. This connects saved
allocation updates; it does not add a new Sharaf editing interface.

The public coverage form already inserts into `coverage_requests`. Its committed
insert now sends the administrator the organization and event name. No user login
is required to submit the form. No secret is exposed to the browser. Updating the
request's status does not send another new-request message. The external requester
receives no confirmation email and no photographer is assigned automatically.

Safar Mode remains unchanged. Grade labels do not overwrite calculated stars or
existing star overrides. RLS remains enabled and its policies are unchanged.

## Implementation

Migration: `20261018074714_connect_remaining_email_templates.sql`.

The private trigger function uses the existing Vault-protected dispatcher and
pg_net, dispatching after commit. It has a fixed search path and EXECUTE revoked
from PUBLIC, anon and authenticated. The grading guard is SECURITY INVOKER.
The Edge Function accepts these three types through the authenticated internal
webhook only. Direct browser calls are rejected; the old grading-handler call
was removed. Existing member/admin templates, sender, CORS and registration
webhook flow are preserved.

As with the other current notifications, email failures do not roll back saved
operational changes; automatic retries are not implemented.

## Verification

- 14 mocked-transport email tests pass, including separate member/admin routing,
  administrator-only public-request routing, webhook authentication and escaping.
- `supabase/tests/remaining_email_templates.sql` verifies grading/regrading,
  unchanged/Pending exclusions, member self-grading rejection, Sharaf updates and
  reassignment, actual anonymous-role coverage insertion, status-update exclusion,
  and private function permissions. All fixtures/requests are rolled back.
- Migration was tested inside a rolled-back transaction before CLI deployment.
- Frontend type checking and production build pass; existing bundle-size warning
  remains. Security advisors report the same pre-existing warnings, with no new
  private functions flagged.

Frontend changes remain local. No frontend deployment, commit push or main-branch
change was performed.

## Deployment and live results

Edge Function **version 16, ACTIVE** and the migration were deployed through the
Supabase CLI. Live tests used dedicated admin/member identities and a dedicated
report/allocation/public request; no real member performance record was changed.

- `assignment_graded`: HTTP 200, 2 sent, 0 failed. The test also exercised regrading.
- `sharaf_updated`: HTTP 200, 2 sent, 0 failed.
- `coverage_request_received`: anonymous insert returned HTTP 201; its webhook
  returned HTTP 200, 1 administrator email sent, 0 failed.
- Delivery result logs and pg_net response records confirm these counts. Inbox
  receipt of these new templates has not been independently confirmed.
- Headless Chrome verified the administrator grade control, a simulated failed
  save with a visible error and retained selection, and a successful real regrade
  with immediate UI update. Requests were guarded to modify only the test report.
- Test accounts and the test coverage request were removed. The isolated test
  report remains as graded history. Removing the temporary member also cascades
  its test Sharaf allocation and triggers the existing removal notification.
- The deployed database regression test passed again after deployment, with all
  of its fixtures and queued HTTP calls rolled back.
