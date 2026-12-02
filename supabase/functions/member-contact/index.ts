import { createClient } from 'npm:@supabase/supabase-js@2.112.2';
import nodemailer from 'npm:nodemailer@10.6.2';

const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  Deno.env.get('FRONTEND_ORIGIN')?.trim(),
]);

const failures: Record<string, [number, string]> = {
  forbidden: [403, 'You do not have permission to make this change.'],
  invalid_value: [400, 'Enter a valid mobile number, or an ITS number and new email address.'],
  not_found: [404, 'No eligible member was found with that ITS number.'],
  unconfirmed: [409, 'Confirm your current sign-in email before changing your mobile number.'],
  unchanged: [409, 'That contact detail is already on the account.'],
  email_in_use: [409, 'That email address is already in use.'],
  rate_limited: [429, 'You can request one code per minute, up to five per hour. Try again later.'],
  expired: [400, 'This code expired or reached the attempt limit. Request a new code.'],
  invalid_code: [400, 'The code is incorrect. Check the email and try again.'],
};

type ContactKind = 'mobile' | 'email';

function verificationCode() {
  const random = new Uint32Array(1);
  do {
    crypto.getRandomValues(random);
  } while (random[0] >= 4_294_000_000);
  return String(random[0] % 1_000_000).padStart(6, '0');
}

async function codeDigest(secret: string, challenge: string, code: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`member-contact-v1:${challenge}:${code}`));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function sendCode(recipient: string, kind: ContactKind, code: string) {
  const user = Deno.env.get('SMTP_USER')?.trim();
  const pass = Deno.env.get('SMTP_PASSWORD');
  const from = (Deno.env.get('OPERATIONAL_FROM_EMAIL') ?? 'admin@almusawereen.com').trim().toLowerCase();
  const port = Number(Deno.env.get('SMTP_PORT') || '587');
  if (!user || !pass || user.toLowerCase() !== from || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Mail service configuration is invalid');
  }

  const transport = nodemailer.createTransport({
    host: Deno.env.get('SMTP_HOST') || 'smtp.titan.email',
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const message = kind === 'mobile'
    ? 'Enter this code on My profile to save your new mobile number. If you did not request this change, ignore this email.'
    : 'Give this code to the Al Musawareen IT person who is helping you recover your account. If you did not request recovery, ignore this email.';
  // Use an explicit SMTP envelope to keep delivery scoped to the validated address.
  const result = await transport.sendMail({
    from: { name: 'Al Musawareen', address: from },
    to: { name: '', address: recipient },
    envelope: { from, to: [recipient] },
    subject: 'Your Al Musawareen verification code',
    text: `Your verification code is ${code}. It expires in 10 minutes.\n\n${message}`,
  });
  if (!result.accepted.length) throw new Error('Mail service did not accept the message');
}

Deno.serve(async request => {
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  });
  const origin = request.headers.get('Origin');
  if (origin && allowedOrigins.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  const respond = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers });
  const failure = (status: string) => {
    const [http, error] = failures[status] ?? [500, 'Could not complete your request. Please try again.'];
    return respond(http, { error });
  };

  try {
    if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return respond(401, { error: 'Sign in again to continue.' });

    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) throw new Error('Supabase service configuration is missing');
    const secret = Deno.env.get('CONTACT_OTP_SECRET') || serviceKey;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return respond(401, { error: 'Sign in again to continue.' });

    const body = await request.json().catch(() => null);
    const kind = body?.kind;
    if (kind !== 'mobile' && kind !== 'email') return respond(400, { error: 'Invalid contact request.' });
    if (kind === 'email' && user.app_metadata.it_support !== true) return failure('forbidden');

    if (body.action === 'request') {
      if (typeof body.value !== 'string' || body.value.length > 254) return failure('invalid_value');
      const value = kind === 'mobile'
        ? body.value.replace(/[\s().-]/g, '')
        : body.value.trim().toLowerCase();
      const its = kind === 'email' && typeof body.its === 'string' ? body.its.trim() : null;
      const challenge = crypto.randomUUID();
      const code = verificationCode();
      const digest = await codeDigest(secret, challenge, code);
      const { data, error } = await admin.rpc('request_member_contact_code', {
        p_actor: user.id, p_kind: kind, p_its_id: its, p_value: value, p_challenge: challenge, p_digest: digest,
      });
      if (error || !data) throw new Error('Could not issue member contact code');
      if (data.status !== 'issued') return failure(data.status);

      try {
        await sendCode(data.recipient, kind, code);
      } catch {
        console.error('Member contact verification email delivery failed.');
        return respond(502, { error: 'Could not send the verification email. Please wait a minute and try again.' });
      }
      return respond(200, { challenge });
    }

    if (body.action !== 'verify' || typeof body.challenge !== 'string' || typeof body.code !== 'string'
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.challenge)
      || !/^\d{6}$/.test(body.code)) {
      return respond(400, { error: 'Enter the six-digit code from the verification email.' });
    }

    const digest = await codeDigest(secret, body.challenge, body.code);
    const { data, error } = await admin.rpc('verify_member_contact_code', {
      p_actor: user.id, p_kind: kind, p_challenge: body.challenge, p_digest: digest,
    });
    if (error || !data) throw new Error('Could not verify member contact code');
    if (kind === 'mobile' && data.status === 'saved') return respond(200, { value: data.mobile });
    if (kind !== 'email' || data.status !== 'authorized') return failure(data.status);

    const { error: updateError } = await admin.auth.admin.updateUserById(data.member_id, {
      email: data.email, email_confirm: true,
    });
    if (updateError) {
      if (updateError.code === 'email_exists') return failure('email_in_use');
      console.error('Verified IT email update failed.');
      return respond(502, { error: 'Could not update the sign-in address. Request a new code and try again.' });
    }
    return respond(200, { value: data.email });
  } catch {
    console.error('Member contact request failed.');
    return failure('internal_error');
  }
});
