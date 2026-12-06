import { describe, expect, it } from 'vitest';
import { safeSeedError, validateBackendConfig } from '../scripts/lib/backend-config.mjs';

const projectRef = 'abcdefghijklmnopqrst';
const base = () => ({
  SUPABASE_URL: `https://${projectRef}.supabase.co`,
  SUPABASE_ANON_KEY: 'sb_publishable_test_public',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_private',
  GM_EMAIL: 'test@example.invalid',
  GM_PASSWORD: 'test-private-password',
});
const jwt = (role: string, ref = projectRef) =>
  `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ role, ref })).toString('base64url')}.signature`;

describe('backend setup configuration', () => {
  it('accepts a Supabase API origin with modern keys and explicit loopback development', () => {
    expect(validateBackendConfig(base()).url).toBe(`https://${projectRef}.supabase.co`);
    for (const url of ['http://127.0.0.1:54321', 'http://localhost:54321/', 'http://[::1]:54321']) {
      expect(validateBackendConfig({ ...base(), SUPABASE_URL: url }).url).toBe(new URL(url).origin);
    }
  });

  it('rejects website, dashboard and misleading URL destinations before any API call', () => {
    for (const url of [
      'https://olivierlclerc.github.io/murder_party/',
      'https://supabase.com/dashboard/project/example',
      `http://${projectRef}.supabase.co`,
      `https://${projectRef}.supabase.co/rest/v1`,
      `https://${projectRef}.supabase.co/?key=private-value`,
      `https://${projectRef}.supabase.co/#fragment`,
      `https://private:password@${projectRef}.supabase.co`,
      `https://${projectRef}.supabase.co.evil.example`,
      'not-a-url-with-private-value',
    ]) {
      expect(() => validateBackendConfig({ ...base(), SUPABASE_URL: url })).toThrow('SUPABASE_URL');
      try {
        validateBackendConfig({ ...base(), SUPABASE_URL: url });
      } catch (error) {
        expect((error as Error).message).not.toContain(url);
      }
    }
  });

  it('accepts the corresponding legacy roles and rejects swapped or different-project keys', () => {
    expect(
      validateBackendConfig({
        ...base(),
        SUPABASE_ANON_KEY: jwt('anon'),
        SUPABASE_SERVICE_ROLE_KEY: jwt('service_role'),
      }).url,
    ).toBe(base().SUPABASE_URL);
    for (const key of ['sb_secret_wrong_key', jwt('service_role'), jwt('anon', 'other-project')]) {
      expect(() => validateBackendConfig({ ...base(), SUPABASE_ANON_KEY: key })).toThrow(
        'SUPABASE_ANON_KEY',
      );
    }
    expect(() =>
      validateBackendConfig({ ...base(), SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_wrong_key' }),
    ).toThrow('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('does not disclose credential values in validation or server error messages', () => {
    const env = base();
    for (const name of ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'] as const) {
      const bad = { ...env, [name]: `invalid-secret-${name}` };
      try {
        validateBackendConfig(bad);
      } catch (error) {
        expect((error as Error).message).not.toContain(bad[name]);
      }
    }
    const message = safeSeedError(new Error(Object.values(env).join(' ')), env);
    expect(message).not.toContain(env.SUPABASE_ANON_KEY);
    expect(message).not.toContain(env.SUPABASE_SERVICE_ROLE_KEY);
    expect(message).not.toContain(env.GM_PASSWORD);
    expect(
      safeSeedError(
        new Error('Unexpected token \'<\', "<!DOCTYPE private-response" is not valid JSON'),
        env,
      ),
    ).not.toContain('private-response');
  });
});
