const configurationHint =
  'SUPABASE_URL doit être l’origine API du projet (https://<référence>.supabase.co), sans chemin. N’utilisez pas l’URL GitHub Pages ni celle du tableau de bord Supabase.';

/** Validate destinations before a privileged key can be sent over the network. */
export function validateBackendConfig(env) {
  for (const name of [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'GM_EMAIL',
    'GM_PASSWORD',
  ]) {
    if (typeof env[name] !== 'string' || !env[name].trim()) {
      throw new Error(`Variable manquante : ${name}`);
    }
  }
  let url;
  try {
    url = new URL(env.SUPABASE_URL.trim());
  } catch {
    throw new Error(configurationHint);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const hosted = /^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname);
  if (
    (!local && !hosted) ||
    (hosted && (url.protocol !== 'https:' || url.port)) ||
    (local && !['http:', 'https:'].includes(url.protocol)) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error(configurationHint);
  }
  validateKey(
    env.SUPABASE_ANON_KEY,
    'anon',
    'SUPABASE_ANON_KEY',
    hosted ? url.hostname.split('.')[0] : null,
  );
  validateKey(
    env.SUPABASE_SERVICE_ROLE_KEY,
    'service_role',
    'SUPABASE_SERVICE_ROLE_KEY',
    hosted ? url.hostname.split('.')[0] : null,
  );
  if (env.GM_PASSWORD.length < 12) {
    throw new Error('Choisissez un mot de passe MJ de 12 caractères minimum.');
  }
  return {
    url: url.origin,
    publicKey: env.SUPABASE_ANON_KEY,
    serverKey: env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

function validateKey(value, role, name, projectRef) {
  const prefix = role === 'anon' ? 'sb_publishable_' : 'sb_secret_';
  if (value.startsWith(prefix) && /^[A-Za-z0-9_-]+$/.test(value.slice(prefix.length))) return;
  try {
    const parts = value.split('.');
    if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part)))
      throw new Error();
    // This checks the configured key type, not its signature. Supabase verifies authenticity.
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (payload.role !== role || (projectRef && payload.ref && payload.ref !== projectRef))
      throw new Error();
    return;
  } catch {
    throw new Error(
      `${name} doit contenir la clé ${role === 'anon' ? 'publique (publishable ou anon)' : 'serveur (secret ou service_role)'} du même projet Supabase.`,
    );
  }
}

export function safeSeedError(error, env) {
  let message = error instanceof Error ? error.message : 'Initialisation impossible.';
  if (/Unexpected token.*<|<!DOCTYPE|not valid JSON/i.test(message)) {
    message =
      'Le serveur a renvoyé une page HTML au lieu de JSON. Vérifiez SUPABASE_URL et la connexion au projet Supabase.';
  }
  for (const name of ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GM_PASSWORD']) {
    if (env[name]) message = message.replaceAll(env[name], '[masqué]');
  }
  return message;
}
