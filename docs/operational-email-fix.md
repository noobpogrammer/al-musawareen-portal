# Operational email and safe assignment deletion

For the subsequent notification additions and expanded assignment-created email,
see [Additional operational emails](additional-operational-emails.md).

Verified October 18, 2026 on `phase4a-operational-email`, Supabase project
`ceudhwrdplcumvojcrvp`, and `http://localhost:3000`. Existing uncommitted work was
preserved. The frontend was not deployed, no commits were pushed, and main was
not modified.

## Email: both recipients confirmed receipt

The old code required and sent from `admin@theelmserver.com`. A protected runtime
check established that the actual stored Titan account is
**admin@almusawereen.com**. This differs in spelling from the initial request;
the user explicitly confirmed using this verified account.

The function reads `OPERATIONAL_FROM_EMAIL`, defaulting to the confirmed address,
validates a bare mailbox, and requires it to match trimmed `SMTP_USER` ignoring
case. Nodemailer uses the same address in its structured From field, with display
name Al Musawareen. Invalid configuration fails closed. Passwords remain verbatim.
Existing CORS, user authentication, recipient routing, templates and registration
webhook handling are preserved.

CLI deployment:

```sh
supabase secrets set OPERATIONAL_FROM_EMAIL=admin@almusawereen.com --project-ref ceudhwrdplcumvojcrvp
supabase functions deploy send-operational-email --project-ref ceudhwrdplcumvojcrvp --use-api
```

The final function is **version 13, ACTIVE**. Existing `verify_jwt=false` remains;
the function still validates user tokens and administrator membership internally,
or the registration webhook secret for the existing registration path.

A temporary token-protected diagnostic ran Nodemailer's `transporter.verify()`
against the deployed credentials. Titan authentication succeeded. Only the
account name was exposed to resolve the spelling discrepancy; the password was
not printed or changed. The diagnostic function was deleted afterward.

Actual `assignment_created` test:

- Dedicated assignment: `127b624c-003a-4558-a86d-1251a4b49629`, safely deleted after sending.
- The test used a photographer account and an approved administrator account.
- Response: `ok: true, attempted: 2, sent: 2, failed: 0`.
- Supabase logs: HTTP 200 at **11:52:06 AM Pakistan time** (06:52:06 UTC).
- The user confirmed **both received** their respective member/admin notifications.

Only `OPERATIONAL_FROM_EMAIL` was set; SMTP username/password were not overwritten.
Deployed checks returned localhost preflight 204, untrusted-origin preflight 403
without Allow-Origin, and unauthenticated POST 401 with localhost CORS headers.

## Safe deletion and rating preservation

Delete Assignment is inside the existing administrator Edit Assignment modal.
Confirmation identifies the assignment and explains retained history. Cancel
leaves it unchanged; action buttons disable during deletion. Failures show an
error and keep the editor open. Success closes it and updates React state
immediately. Supabase Realtime updates connected authorized dashboards; window
focus also reloads assignments.

Deletion is an audited **soft deletion in Supabase**, recording `deleted_at` and
`deleted_by`. Deleted assignments leave coverage lists, counts, submission choices
and data-dump work queues. Historical report/rating views retain the original
assignment context. No report, grade, override or performance field is rewritten.

This is necessary because `calculateStarRating` uses assignment topics and copying
deadlines. A physical delete would null report/data-dump assignment links and
cascade-delete assignment notifications. Soft deletion preserves all those links
and records, including the inputs needed for previously earned gold/red stars.

Deployed CLI migrations:

- `20261018063558_safe_assignment_deletion.sql`: audit fields, invoker RPC,
  immutable-history trigger, administrator update policy, Realtime publication.
- `20261018064214_assignment_history_admin_visibility.sql`: administrator SELECT
  policy supporting both the primary role and roles array.

`delete_assignment_safely(uuid)` requires an authenticated, approved administrator
and remains subject to RLS. The trigger rejects unauthorized direct marking,
physical deletion, edits/restoration of deleted history, and changes to assignment
details while marking deletion. Repeated deletion is idempotent. The existing
assignment-response RPC cannot update a deleted assignment. RLS remains enabled.

The unchanged registration migration was renamed locally from timestamp
`20261007170000` to its already-applied remote timestamp `20261007121922`. No SQL
changed, no migration history was rewritten, and the registration migration was
not rerun.

## Verification

- `npm run lint`: passed.
- `npm run build`: passed; the existing large-bundle warning remains.
- `node --import tsx --test tests/assignmentHistory.test.ts`: 3 passed. Covers
  computed stars, overrides, averages, deadline penalties and audit-field mapping.
- `supabase/tests/safe_assignment_deletion.sql`: passed against the deployed DB.
  Tests approved-admin and roles-array admin deletion, denial for photographers,
  coordinators, pending admins and anonymous callers, direct-write protection,
  idempotency, immutable context, member history visibility, and unchanged reports,
  grades, overrides, flags, data dumps and notifications. All regression fixtures
  and queued registration hooks are rolled back by the test.
- Headless Chrome with two isolated test accounts: confirmation cancel, simulated
  API failure, real RPC success, immediate admin removal, and separate member
  removal through Realtime without refresh all passed. The retained report showed
  **1 gold star, 2 red stars and 2/4 touch points** in submission history afterward.
  SQL confirmed its grade A and assignment link. Unit/DB tests compare rating
  inputs before and after deletion.

Browser fixture assignment `47e6a753-8489-4a0f-a874-0e594a8617fd` and its graded
report remain as archived test history. Test auth accounts were removed. Their
test data-dump fixture was removed by the existing member-deletion cascade during
account cleanup; assignment deletion itself preserved dumps, as the transactional
regression test confirms.

### Browser test incident and recovery

An incorrect selector in the first browser test soft-deleted existing assignment
`a83aa48a-6491-4421-afa9-84c379a2397e` (Chehlum Imam Husain 1448H). It was restored
by clearing only its deletion fields in a locked transaction, briefly disabling
and re-enabling the history guard within that transaction. RLS was never disabled.
Its report/rating context was never removed or modified. Final SQL confirmed both
deletion fields NULL and the guard enabled. The corrected test selected the
dedicated record by explicit ID and blocked network requests for any other ID;
that run passed.

## Remaining issues

No known blocker remains for the requested flows. Frontend changes are local and
require the normal frontend release process.

Supabase security advisors report existing warnings on other functions (mutable
search paths and callable SECURITY DEFINER functions) and disabled leaked-password
protection. None names the new invoker functions; these unrelated settings were
left unchanged. The existing member-deletion cascade is separate from assignment
deletion and merits consideration before implementing member deletion.

References: [Function secrets](https://supabase.com/docs/guides/functions/secrets),
[Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes).
