import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../supabase/functions/send-operational-email/index.ts', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }, reportDiagnostics: true });
assert.equal(compiled.diagnostics.length, 0);
const changes = ['assignment_deleted', 'shot_report_submitted', 'shot_report_resubmitted', 'miqaat_response', 'sharaf_removed', 'member_access_updated', 'member_profile_updated'];
const admin = { id: 'admin-id', its_id: '11111111', full_name: 'Administrator', email: 'admin@example.invalid', status: 'approved', role: 'admin' };
const member = { id: 'member-id', its_id: '22222222', full_name: 'Member <test>', email: 'member@example.invalid', status: 'approved', role: 'photographer' };
function runtime({ failSmtp = false, assignment = null } = {}) {
  let handler;
  const mail = [];
  const env = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'test', REGISTRATION_WEBHOOK_SECRET: 'test-webhook', SMTP_USER: 'admin@almusawereen.com', SMTP_PASSWORD: 'test-password' };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: admin.id } } }) },
    from(table) {
      let filters = [];
      const query = {
        select() { return this; }, eq(key, value) { filters.push(row => row[key] === value); return this; },
        in(key, values) { filters.push(row => values.includes(row[key])); return this; },
        is(key, value) { filters.push(row => (row[key] ?? null) === value); return this; },
        rows() { return (table === 'members' ? [admin, member] : assignment ? [assignment] : []).filter(row => filters.every(fn => fn(row))); },
        maybeSingle: async function() { return { data: this.rows()[0] ?? null, error: null }; },
        then(resolve, reject) { return Promise.resolve({ data: this.rows(), error: null }).then(resolve, reject); }
      };
      return query;
    }
  };
  const context = vm.createContext({
    Deno: { env: { get: name => env[name] }, serve: fn => { handler = fn; } },
    createClient: () => client,
    nodemailer: { createTransport: () => ({ sendMail: async value => { if (failSmtp) throw new Error('mock failure'); mail.push(value); return { messageId: 'test-message' }; } }) },
    Request, Response, URL, console: { info() {}, error() {} }
  });
  vm.runInContext(compiled.outputText, context);
  return { handler, mail, context };
}
function request(type, headers = {}, data = {}) {
  return new Request('https://example.invalid', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ notificationType: type, recipientItsNumbers: [member.its_id], data }) });
}
for (const type of changes) {
  test(`${type}: verified webhook sends separate member/admin messages; direct calls rejected`, async () => {
    const { handler, mail } = runtime();
    for (const headers of [{}, { 'x-registration-webhook-secret': 'wrong' }, { Authorization: 'Bearer admin-test-token' }]) {
      assert.equal((await handler(request(type, headers))).status, 403);
      assert.equal(mail.length, 0);
    }
    const response = await handler(request(type, { 'x-registration-webhook-secret': 'test-webhook' }, { assignment: '<script>alert(1)</script>', response: 'declined', memberName: 'Member', changedFields: 'Profile photo', event: 'Test event' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 2);
    assert.equal(mail[0].to, member.email);
    assert.equal(mail[1].to, admin.email);
    assert.notEqual(mail[0].text, mail[1].text);
    assert.equal(mail[0].from.address, 'admin@almusawereen.com');
    assert(!mail[0].html.includes('<script>'));
  });
}

test('both assignment-created emails include saved details and use canonical recipients', async () => {
  const assignment = { id: 'assignment-id', miqaat_name: 'Test Miqaat', date: '2026-10-18', from_time: '02:00 PM', to_time: '04:00 PM', zone: 'Test Zone', topics: ['Topic A', 'Topic B'], data_copying_deadline_date: '2026-10-19', data_copying_deadline_time: '08:00 PM', notes: '<script>unsafe</script>', assigned_users: [member.its_id] };
  const { handler, mail } = runtime({ assignment });
  const response = await handler(request('assignment_created', { Authorization: 'Bearer admin-test-token' }, { assignmentId: assignment.id, assignment: 'untrusted client text' }));
  assert.equal(response.status, 200);
  assert.equal(mail[0].subject, 'New Al Musawareen Assignment');
  for (const message of mail) {
    for (const text of ['Test Miqaat', '2026-10-18', '02:00 PM', '04:00 PM', 'Test Zone', 'Topic A, Topic B', '2026-10-19 08:00 PM', 'unsafe']) {
      assert(message.text.includes(text), `${message.to}: ${text}`);
      assert(message.html.includes(text), `${message.to} HTML: ${text}`);
    }
    assert(!message.text.includes('untrusted client text'));
    assert(!message.html.includes('<script>'));
    assert(message.html.includes('&lt;script&gt;'));
  }
  const copy = mail[1];
  for (const text of ['Test Miqaat', '2026-10-18', '02:00 PM', '04:00 PM', 'Test Zone', 'Topic A, Topic B', '2026-10-19 08:00 PM', member.its_id]) assert(copy.text.includes(text), text);
  assert(!copy.text.includes('untrusted client text'));
  assert(!copy.html.includes('<script>'));
  assert(copy.html.includes('&lt;script&gt;'));
});

test('missing assignment ID cannot silently send an incomplete assignment-created email', async () => {
  const { handler, mail } = runtime();
  const response = await handler(request('assignment_created', { Authorization: 'Bearer admin-test-token' }, { assignment: 'Label only' }));
  assert.equal(response.status, 400);
  assert.equal(mail.length, 0);
});

test('registration webhook and localhost preflight remain intact', async () => {
  const { handler, mail } = runtime();
  const response = await handler(new Request('https://example.invalid', { method: 'OPTIONS', headers: { Origin: 'http://localhost:3000' } }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:3000');
  const pending = await handler(new Request('https://example.invalid', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-registration-webhook-secret': 'test-webhook' }, body: JSON.stringify({ notificationType: 'registration_pending_admin', memberId: 'missing' }) }));
  assert.equal(pending.status, 409); // Passed webhook auth and reached pending-member validation.
  assert.equal(mail.length, 0);
});

test('SMTP failures are reported as partial failure, not success', async () => {
  const { handler } = runtime({ failSmtp: true });
  const response = await handler(request('shot_report_submitted', { 'x-registration-webhook-secret': 'test-webhook' }));
  assert.equal(response.status, 207);
  const result = await response.json();
  assert.equal(result.ok, false);
  assert.equal(result.failed, 2);
});

for (const type of ['assignment_graded', 'sharaf_updated']) {
  test(`${type}: database webhook sends member/admin copies and blocks client sends`, async () => {
    const { handler, mail } = runtime();
    assert.equal((await handler(request(type, { Authorization: 'Bearer admin-test-token' }))).status, 403);
    const response = await handler(request(type, { 'x-registration-webhook-secret': 'test-webhook' }, { event: 'Test event', changeSummary: 'Location: Old → New' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 2);
    assert.equal(mail[0].to, member.email);
    assert.equal(mail[1].to, admin.email);
    if (type === 'sharaf_updated') assert(mail[0].text.includes('Location: Old → New'));
  });
}

test('public coverage request webhook emails administrators only', async () => {
  const { handler, mail } = runtime();
  for (const headers of [{}, { 'x-registration-webhook-secret': 'wrong' }, { Authorization: 'Bearer admin-test-token' }]) {
    assert.equal((await handler(request('coverage_request_received', headers))).status, 403);
  }
  const response = await handler(request('coverage_request_received', { 'x-registration-webhook-secret': 'test-webhook' }, { organization: 'Test <Organization>', event: 'Test Event' }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sent, 1);
  assert.equal(mail[0].to, admin.email);
  assert.equal(mail[0].subject, 'New Event Coverage Request');
  assert(mail[0].text.includes('Test <Organization>'));
  assert(mail[0].html.includes('Test &lt;Organization&gt;'));
  assert(!mail[0].html.includes('Test <Organization>'));
});
