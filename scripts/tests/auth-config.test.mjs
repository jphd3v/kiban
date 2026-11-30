import assert from 'node:assert/strict';
import { it } from 'node:test';
import { readFileSync } from 'node:fs';
import { SIGN_IN_REDIRECTS, authChanges, hasOwnMail, withCode } from '../lib/auth-config.mjs';

it('adds the code to an empty template and keeps the default link', () => {
  const t = withCode('', 'magic_link');
  assert.match(t, /\{\{ \.ConfirmationURL \}\}/);
  assert.match(t, /\{\{ \.Token \}\}/);
});

it("keeps another app's template and adds the code once", () => {
  const other = '<a href="{{ .ConfirmationURL }}">Other app</a>';
  const t = withCode(other, 'confirmation');
  assert.ok(t.startsWith(other));
  assert.equal(withCode(t, 'confirmation'), t);
  assert.equal(withCode('Code: {{.Token}}', 'confirmation'), 'Code: {{.Token}}');
});

it('changes only what drifted', () => {
  const ready = {
    external_anonymous_users_enabled: false,
    external_email_enabled: true,
    mailer_templates_magic_link_content: '{{ .Token }}',
    mailer_templates_confirmation_content: '{{ .Token }}',
    uri_allow_list: 'https://otherapp.example.com,kiban://sign-in',
  };
  assert.deepEqual(authChanges(ready), { patch: {}, changes: [] });
  const { patch, changes } = authChanges({ ...ready, external_anonymous_users_enabled: true, external_email_enabled: false });
  assert.deepEqual(patch, { external_anonymous_users_enabled: false, external_email_enabled: true });
  assert.equal(changes.length, 2);
});

it("adds each app's sign-in redirect and keeps another app's", () => {
  const { patch, changes } = authChanges({
    external_email_enabled: true,
    mailer_templates_magic_link_content: '{{ .Token }}',
    mailer_templates_confirmation_content: '{{ .Token }}',
    uri_allow_list: 'https://otherapp.example.com',
  });
  assert.equal(patch.uri_allow_list, 'https://otherapp.example.com,kiban://sign-in');
  assert.deepEqual(changes, ["allow the redirect kiban://sign-in that marks each app's sign-in e-mails"]);
  assert.equal(authChanges({ external_email_enabled: true, uri_allow_list: '' }).patch.uri_allow_list, 'kiban://sign-in');
});

it('allows the redirect of every app in BUILDS', () => {
  const schemes = [...readFileSync('app.config.ts', 'utf8').matchAll(/^ {4}scheme: '([a-z]+)',$/gm)].map((m) => m[1]);
  assert.deepEqual(schemes, ['kiban']);
  assert.deepEqual(
    SIGN_IN_REDIRECTS,
    schemes.map((s) => `${s}://sign-in`),
  );
});

it('knows whether the project sends its own mail', () => {
  assert.equal(hasOwnMail({ smtp_host: 'smtp.example.com' }), true);
  assert.equal(hasOwnMail({ smtp_host: null }), false);
});
