const SECRET_KEYS = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'OTP_SECRET',
  'QR_SECRET',
] as const;

const MIN_SECRET_LENGTH = 32;

function readString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function assertNonEmptyString(config: Record<string, unknown>, key: string): string {
  const val = config[key];
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val.trim();
}

function validateDatabaseUrl(rawUrl: string, keyName: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid ${keyName}: must be a valid PostgreSQL URL`);
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`Invalid ${keyName}: protocol must be postgresql or postgres`);
  }
  if (!parsed.hostname || !parsed.pathname || parsed.pathname === '/') {
    throw new Error(`Invalid ${keyName}: host and database name are required`);
  }
  if (parsed.password === 'CHANGE_ME') {
    throw new Error(`Invalid ${keyName}: placeholder password CHANGE_ME is not allowed`);
  }
}

function validateFrontendOrigins(rawOrigins: string): void {
  const origins = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error('FRONTEND_URL must contain at least one origin URL');
  }

  for (const origin of origins) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`Invalid FRONTEND_URL origin: ${origin}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid FRONTEND_URL protocol for origin: ${origin}`);
    }
  }
}

const EMAIL_ADDRESS_REGEX =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function isValidEmailAddress(address: string): boolean {
  if (!EMAIL_ADDRESS_REGEX.test(address)) {
    return false;
  }
  const [local, domain] = address.split('@');
  if (!local || !domain || local.length > 64 || domain.length > 253) {
    return false;
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';
  return /^[A-Za-z]{2,}$/.test(tld);
}

function isValidMailFrom(value: string): boolean {
  if (/[\r\n]/.test(value)) {
    return false;
  }
  const displayMatch = /^(.+?)\s*<([^<>]+)>$/.exec(value);
  if (displayMatch) {
    const displayName = displayMatch[1]?.trim() ?? '';
    const address = displayMatch[2]?.trim() ?? '';
    return displayName.length > 0 && isValidEmailAddress(address);
  }
  return isValidEmailAddress(value);
}

function validateMailConfig(
  config: Record<string, unknown>,
  nodeEnv: string,
): void {
  const resendApiKey = readString(config.RESEND_API_KEY).trim();
  const explicitProvider = readString(config.MAIL_PROVIDER).trim().toLowerCase();
  if (explicitProvider && !['smtp', 'resend'].includes(explicitProvider)) {
    throw new Error(`Invalid MAIL_PROVIDER: ${explicitProvider}`);
  }
  const mailProvider: 'smtp' | 'resend' =
    explicitProvider === 'resend' || explicitProvider === 'smtp'
      ? (explicitProvider as 'smtp' | 'resend')
      : resendApiKey
        ? 'resend'
        : 'smtp';

  const mailFrom = assertNonEmptyString(config, 'MAIL_FROM');
  if (!isValidMailFrom(mailFrom)) {
    throw new Error(
      'Invalid MAIL_FROM: must be a valid email address or "Display Name <email>"',
    );
  }

  if (mailProvider === 'resend') {
    const key = assertNonEmptyString(config, 'RESEND_API_KEY');
    if (key.startsWith('CHANGE_ME') || key.length < 10 || /\s/.test(key)) {
      throw new Error('Invalid RESEND_API_KEY: must be a valid non-placeholder API key');
    }
    return;
  }

  assertNonEmptyString(config, 'SMTP_HOST');

  const smtpPortRaw = assertNonEmptyString(config, 'SMTP_PORT');
  const smtpPort = Number(smtpPortRaw);
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error(`Invalid SMTP_PORT: ${smtpPortRaw}`);
  }

  const smtpUser = readString(config.SMTP_USER).trim();
  const smtpPass = readString(config.SMTP_PASS).trim();

  if (Boolean(smtpUser) !== Boolean(smtpPass)) {
    throw new Error('SMTP_USER and SMTP_PASS must both be set or both be empty');
  }

  if (nodeEnv === 'production' && (!smtpUser || !smtpPass)) {
    throw new Error('SMTP_USER and SMTP_PASS are required in production');
  }
}

export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const nodeEnv = readString(config.NODE_ENV, 'development');
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error(`Invalid NODE_ENV: ${nodeEnv}`);
  }

  const portRaw = config.PORT;
  if (portRaw !== undefined && portRaw !== '') {
    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid PORT: ${readString(portRaw, 'unknown')}`);
    }
  }

  const trustProxyRaw = config.TRUST_PROXY;
  if (trustProxyRaw !== undefined && trustProxyRaw !== '') {
    const normalized = readString(trustProxyRaw).toLowerCase();
    if (!['true', 'false', '1', '0'].includes(normalized)) {
      throw new Error(`Invalid TRUST_PROXY: ${normalized}`);
    }
  }

  const paymentProvider = readString(config.PAYMENT_PROVIDER, 'mock').trim() || 'mock';
  if (!['mock', 'jazzcash'].includes(paymentProvider)) {
    throw new Error(`Invalid PAYMENT_PROVIDER: ${paymentProvider}`);
  }
  if (nodeEnv === 'production' && paymentProvider === 'mock') {
    throw new Error(
      'PAYMENT_PROVIDER=mock is not allowed in production; configure PAYMENT_PROVIDER=jazzcash',
    );
  }

  for (const urlKey of [
    'JAZZCASH_CHECKOUT_URL',
    'JAZZCASH_INQUIRY_URL',
    'JAZZCASH_RETURN_URL',
  ] as const) {
    const rawUrl = readString(config[urlKey]).trim();
    if (!rawUrl) continue;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error(`Invalid ${urlKey}: must be a valid URL`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Invalid ${urlKey}: protocol must be http or https`);
    }
  }

  if (nodeEnv === 'production' && paymentProvider === 'jazzcash') {
    assertNonEmptyString(config, 'JAZZCASH_MERCHANT_ID');
    assertNonEmptyString(config, 'JAZZCASH_PASSWORD');
    assertNonEmptyString(config, 'JAZZCASH_INTEGRITY_SALT');
    assertNonEmptyString(config, 'JAZZCASH_RETURN_URL');
    assertNonEmptyString(config, 'JAZZCASH_CHECKOUT_URL');
    assertNonEmptyString(config, 'JAZZCASH_INQUIRY_URL');
  }

  const databaseUrl = assertNonEmptyString(config, 'DATABASE_URL');
  validateDatabaseUrl(databaseUrl, 'DATABASE_URL');

  const migrationUrl = assertNonEmptyString(config, 'DATABASE_MIGRATION_URL');
  validateDatabaseUrl(migrationUrl, 'DATABASE_MIGRATION_URL');

  const frontendUrl = assertNonEmptyString(config, 'FRONTEND_URL');
  validateFrontendOrigins(frontendUrl);

  for (const key of SECRET_KEYS) {
    const secret = assertNonEmptyString(config, key);
    if (secret.startsWith('CHANGE_ME')) {
      throw new Error(`Invalid ${key}: placeholder secret is not allowed`);
    }
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `Invalid ${key}: must be at least ${MIN_SECRET_LENGTH} characters`,
      );
    }
  }

  validateMailConfig(config, nodeEnv);

  return config;
}
