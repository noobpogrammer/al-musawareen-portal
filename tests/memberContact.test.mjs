import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../supabase/functions/member-contact/index.ts', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.length, 0);

function runtime({ it = false, failSmtp = false } = {}) {
  let handler;
  const calls = [];
  const mail = [];
  const updates = [];
  const env = {
    SUPABASE_URL: 'https://project.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    FRONTEND_ORIGIN: 'https://portal.example.invalid', SMTP_USER: 'admin@almusawereen.com', SMTP_PASSWORD: 'test-password',
  };
  const client = {
    auth: {
      getUser: async token => ({ data: { user: token === 'valid' ? { id: 'signed-in-member', app_metadata: { it_support: it } } : null } }),
      admin: { updateUserById: async (id, attrs) => { updates.push({ id, ...attrs }); return {}; } },
    },
    async rpc(name, args) {
      calls.push({ name, ...args });
      if (name === 'request_member_contact_code') {
        return { data: { status: 'issued', recipient: args.p_kind === 'mobile' ? 'existing@example.invalid' : args.p_value } };
      }
      const issued = calls.find(call => call.name === 'request_member_contact_code' && call.p_challenge === args.p_challenge);
      if (issued?.p_digest !== args.p_digest) return { data: { status: 'invalid_code' } };
      return args.p_kind === 'mobile'
        ? { data: { status: 'saved', mobile: issued.p_value } }
        : { data: { status: 'authorized', member_id: 'target-member', email: issued.p_value } };
    },
  };
  vm.runInNewContext(compiled.outputText, {
    Deno: { env: { get: key => env[key] }, serve: callback => { handler = callback; } },
    createClient: () => client,
    nodemailer: { createTransport: () => ({ sendMail: async message => {
      if (failSmtp) throw new Error('mock SMTP error');
      mail.push(message);
      return { accepted: [message.to.address] };
    } }) },
    crypto: webcrypto, TextEncoder, Request, Response, Headers, console: { error() {} },
  });
  async function send(body, token = 'valid') {
    return handler(new Request(env.FRONTEND_ORIGIN, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: env.FRONTEND_ORIGIN }, body: JSON.stringify(body),
    }));
  }
  return { send, mail, calls, updates };
}

test('mobile verification uses the signed-in account and its existing Auth email', async () => {
  const { send, calls, mail, updates } = runtime();
  const response = await send({ action: 'request', kind: 'mobile', its: '99182791', value: '+92 300 1112222', email: 'untrusted@example.invalid', actor: 'untrusted' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://portal.example.invalid');
  const { challenge, ...other } = await response.json();
  assert.deepEqual(other, {});
  const [call] = calls;
  assert.equal(call.p_actor, 'signed-in-member');
  assert.equal(call.p_its_id, null);
  assert.equal(call.p_value, '+923001112222');
  assert.equal(mail[0].envelope.to.join(','), 'existing@example.invalid');
  const code = mail[0].text.match(/code is (\d{6})/)[1];
  assert.match(call.p_digest, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(calls).includes(`"${code}"`));
  const saved = await send({ action: 'verify', kind: 'mobile', challenge, code });
  assert.deepEqual(await saved.json(), { value: '+923001112222' });
  assert.equal(updates.length, 0);
});

test('only signed-in IT staff can start and complete new-inbox email recovery', async () => {
  const request = { action: 'request', kind: 'email', its: '99182791', value: 'New.Email@example.invalid' };
  const member = runtime();
  assert.equal((await member.send({ ...request, it_support: true })).status, 403);
  assert.equal((await member.send(request, 'not-valid')).status, 401);
  assert.equal(member.calls.length, 0);

  const operator = runtime({ it: true });
  const { challenge } = await (await operator.send(request)).json();
  assert.equal(operator.mail[0].envelope.to.join(','), 'new.email@example.invalid');
  const code = operator.mail[0].text.match(/code is (\d{6})/)[1];
  const wrongCode = code === '999999' ? '000000' : '999999';
  assert.equal((await operator.send({ action: 'verify', kind: 'email', challenge, code: wrongCode })).status, 400);
  assert.equal(operator.updates.length, 0);
  const recovered = await operator.send({ action: 'verify', kind: 'email', challenge, code, value: 'another@example.invalid' });
  assert.deepEqual(await recovered.json(), { value: 'new.email@example.invalid' });
  assert.deepEqual(operator.updates, [{ id: 'target-member', email: 'new.email@example.invalid', email_confirm: true }]);
});

test('SMTP failure does not return a challenge as if the email was sent', async () => {
  const { send, mail } = runtime({ failSmtp: true });
  const response = await send({ action: 'request', kind: 'mobile', value: '03001112222' });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).challenge, undefined);
  assert.equal(mail.length, 0);
});
