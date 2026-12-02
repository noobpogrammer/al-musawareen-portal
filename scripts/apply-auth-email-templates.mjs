import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const project = 'ceudhwrdplcumvojcrvp';
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) throw new Error('Set SUPABASE_ACCESS_TOKEN securely in your environment; never commit or paste it into chat.');
const apply = process.argv.includes('--apply');
const root = new URL('../', import.meta.url);
const patch = {
  mailer_subjects_confirmation: 'Confirm Your Al Musawareen Signup',
  mailer_templates_confirmation_content: await readFile(new URL('supabase/templates/confirmation.html', root), 'utf8'),
  mailer_subjects_recovery: 'Reset Your Al Musawareen Password',
  mailer_templates_recovery_content: await readFile(new URL('supabase/templates/recovery.html', root), 'utf8'),
  mailer_notifications_password_changed_enabled: true,
  mailer_subjects_password_changed_notification: 'Your Al Musawareen Password Has Been Changed',
  mailer_templates_password_changed_notification_content: await readFile(new URL('supabase/templates/password-changed.html', root), 'utf8'),
};
const endpoint = `https://api.supabase.com/v1/projects/${project}/config/auth`;
async function config(method = 'GET', body) {
  const response = await fetch(endpoint, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Supabase Auth settings request failed (HTTP ${response.status}); no credentials were logged.`);
  return response.json();
}
const before = await config();
if (apply) {
  const backup = Object.fromEntries(Object.keys(patch).map(key => [key, before[key]]));
  const backupPath = join(tmpdir(), `al-musawareen-auth-email-backup-${Date.now()}.json`);
  await writeFile(backupPath, JSON.stringify(backup, null, 2), { mode: 0o600, flag: 'wx' });
  await config('PATCH', patch);
  console.log('Previous template fields backed up privately:', backupPath);
}
const after = apply ? await config() : before;
const checks = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, after[key] === value]));
const protectedKeys = Object.keys(before).filter(key => key.startsWith('smtp_') || ['site_url', 'uri_allow_list', 'disable_signup', 'external_email_enabled', 'mailer_autoconfirm', 'security_captcha_enabled', 'password_min_length'].includes(key));
const preserved = protectedKeys.every(key => JSON.stringify(before[key]) === JSON.stringify(after[key]));
console.log(JSON.stringify({ mode: apply ? 'applied' : 'check', project, matches: checks, smtpAndSignInSettingsPreserved: preserved }, null, 2));
if (apply && (!preserved || Object.values(checks).some(value => !value))) throw new Error('Auth template verification did not match the expected configuration. Review the private backup before retrying.');
