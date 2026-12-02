# Signup confirmation and password emails

Three matching Al Musawareen HTML templates are active:

| When | Subject | Source |
|---|---|---|
| Member signs up and needs to confirm their email | Confirm Your Al Musawareen Signup | `supabase/templates/confirmation.html` |
| Member selects Forgot Password | Reset Your Al Musawareen Password | `supabase/templates/recovery.html` |
| Member successfully changes/resets their password | Your Al Musawareen Password Has Been Changed | `supabase/templates/password-changed.html` |

These are native Supabase Auth templates, separate from operational email Edge
Functions. They go only to the account holder, without administrator copies.

Recovery uses the native `{{ .ConfirmationURL }}` in both its button and fallback
link, preserving Supabase verification, expiry, and the app's recovery redirect.
It displays the account email and explains how to handle an unrequested reset.
The password-changed security notification uses `{{ .Email }}` and `{{ .SiteURL }}`;
it does not contain a reset token, recovery link, or password. It also fires for
password changes outside the Forgot Password flow. All three use the confirmed support
address `admin@almusawereen.com`.

The existing frontend already calls `resetPasswordForEmail` with
`http://localhost:3000/?auth=recovery` (derived from the current origin), followed
by `auth.updateUser({ password })` on the reset page. No additional frontend email
call or operational database trigger is needed. Supabase must have that redirect
allowed in the hosted Auth configuration.

## Local configuration

`supabase/config.toml` references all three files and enables the native
`auth.email.notification.password_changed` notification for local Supabase.
These settings do not activate hosted templates by themselves.

## Targeted hosted deployment

Use the existing Supabase Auth SMTP account. Edge Function SMTP secrets do not
configure Supabase Auth SMTP. No SMTP credentials are included in these files.

With a Supabase management token supplied securely in your environment:

```sh
node scripts/apply-auth-email-templates.mjs
node scripts/apply-auth-email-templates.mjs --apply
```

The first command checks only. The second backs up the seven affected fields
privately, patches only those fields through the Management API, then reads them
back and verifies that SMTP, site URL, redirect URLs, and sign-in settings remain
unchanged. It enables the password-changed security notification. It never prints
credentials. Do not commit a token or paste one into chat.

Alternatively, in the hosted project's Authentication → Email Templates settings:

1. Select Reset Password, set the recovery subject above, and paste `recovery.html`.
2. Select Password Changed, enable it, set its subject above, and paste
   `password-changed.html`.
3. Keep the existing Auth SMTP and redirect settings.

Do not run a broad `supabase config push` against this minimal repository config
just to deploy the templates: it proposes unrelated project defaults as well.

## Verification and previews

Both templates were rendered in isolated Chrome at 760px and 390px widths. There
was no horizontal overflow, and the intended secure link destinations were
checked with harmless preview values. Desktop recovery and mobile confirmation
screenshots were visually inspected.

- [Recovery — desktop](email-previews/recovery-desktop.png)
- [Recovery — mobile](email-previews/recovery-mobile.png)
- [Password changed — desktop](email-previews/password-changed-desktop.png)
- [Password changed — mobile](email-previews/password-changed-mobile.png)

All three templates are now applied to hosted Supabase Auth. After the user approved
macOS Keychain access to the existing CLI login, the targeted Management API
script patched only the seven template fields and read them back successfully.
Password-changed notifications are enabled. SMTP, site URL, redirect URLs, and
sign-in settings were verified unchanged. The previous seven field values were
backed up privately outside the repository. The Auth changes from the broad CLI
push were declined; it was not used to deploy these templates.

Desktop/mobile rendering and secure-link placeholders are verified. A real
forgot-password-to-password-change flow and inbox delivery were not exercised
in this template task; no existing member password was changed.

References: https://supabase.com/docs/guides/auth/auth-email-templates and
https://supabase.com/docs/guides/local-development/customizing-email-templates.

## Signup confirmation update

The hosted confirmation template now uses the same branding and native
`{{ .ConfirmationURL }}` for its verification button and fallback link. Its note says:

> Approval required: You will be able to sign in once the Al Musawareen administration approves your registration. We will notify you by email when it is approved.

Only template fields were updated; SMTP, confirmation requirements, redirects,
and sign-in settings were verified unchanged by the targeted deployment script.
The confirmation template was rendered at desktop and mobile widths, with no
horizontal overflow; its confirmation link and approval note were checked.
The mobile preview was visually inspected. `npm run lint` passed.
No real signup or inbox delivery test was performed for this copy update.

- [Signup confirmation — desktop](email-previews/confirmation-desktop.png)
- [Signup confirmation — mobile](email-previews/confirmation-mobile.png)
