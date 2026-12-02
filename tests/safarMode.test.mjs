import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    contents: `
      export { default as SubmissionPortal } from './src/components/SubmissionPortal';
      export { default as AdminDashboard } from './src/components/AdminDashboard';
      export { readSafarModeStatus } from './src/utils/safarMode';
    `,
  },
  bundle: true,
  jsx: 'automatic',
  platform: 'node',
  format: 'cjs',
  external: ['react'],
  write: false,
  plugins: [{
    name: 'stub-supabase',
    setup(builder) {
      builder.onResolve({ filter: /supabaseClient$/ }, () => ({ path: 'supabaseClient', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const supabase = { storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://example.invalid/" } }) }) } };',
      }));
    },
  }],
});
const compiled = { exports: {} };
new Function('require', 'module', 'exports', outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
const { SubmissionPortal, AdminDashboard, readSafarModeStatus } = compiled.exports;

const member = {
  itsNumber: '99182850', fullName: 'Test Member', role: 'photographer', status: 'approved',
  sharafStatus: 'none', createdAt: '', mobile: '', email: '', cityRaza: '',
};
const portalProps = { lang: 'en', currentUser: member, assignments: [], submissions: [], onSubmitReport() {} };

test('member portal waits for Safar Mode before offering Sharaf seating', () => {
  const render = props => renderToStaticMarkup(createElement(SubmissionPortal, { ...portalProps, ...props }));
  const initial = render({ initialTab: 'sharaf' });
  assert.match(initial, /Checking Safar Mode/);
  assert.doesNotMatch(initial, /Safar Mode (?:active|inactive)|Sharaf seating tab is unlocked/i);
  assert.match(initial, /Your Assigned Coverage Schedules/);

  const inactive = render({ safarModeStatus: 'inactive' });
  assert.match(inactive, /Safar Mode Inactive/i);
  assert.doesNotMatch(inactive, /Sharaf seating tab is unlocked/);

  const active = render({ safarModeStatus: 'active' });
  assert.match(active, /Safar Mode Active/i);
  assert.match(active, /Sharaf seating tab is unlocked/);

  const unavailable = render({ safarModeStatus: 'unavailable', onRetrySafarMode() {} });
  assert.match(unavailable, /Safar Mode unavailable/);
  assert.match(unavailable, />Retry<\/button>/);
  assert.doesNotMatch(unavailable, /Safar Mode (?:active|inactive)/i);
});

test('admin switch appears only after Supabase has confirmed the setting', () => {
  const render = safarModeStatus => renderToStaticMarkup(createElement(AdminDashboard, {
    ...portalProps, currentUser: { ...member, role: 'admin' }, users: [], zones: [], topics: [],
    safarModeStatus, onToggleSafarMode() {},
  }));
  assert.doesNotMatch(render('loading'), /role="switch"/);
  assert.doesNotMatch(render('unavailable'), /role="switch"/);
  assert.match(render('inactive'), /role="switch"[^>]*aria-checked="false"/);
  assert.match(render('active'), /role="switch"[^>]*aria-checked="true"/);
});

test('Safar Mode only enables for an explicit true value', () => {
  for (const value of [false, 'false', { enabled: false }]) assert.equal(readSafarModeStatus(value), 'inactive');
  for (const value of [true, 'true', { enabled: true }]) assert.equal(readSafarModeStatus(value), 'active');
  for (const value of [undefined, null, {}, 'on']) assert.equal(readSafarModeStatus(value), 'unavailable');
});
