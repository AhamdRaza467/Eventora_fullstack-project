import { validateEnvironment } from './env.validation.js';

function createValidEnv(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const nodeEnv = overrides.NODE_ENV ?? 'development';
  const prodMailDefaults =
    nodeEnv === 'production'
      ? { SMTP_USER: 'smtp-user', SMTP_PASS: 'smtp-pass' }
      : {};

  return {
    NODE_ENV: 'development',
    PORT: '3000',
    TRUST_PROXY: 'false',
    FRONTEND_URL: 'http://localhost:5173',
    DATABASE_URL:
      'postgresql://eventora_app:dev_only_non_secret_pass_value@localhost:5432/eventora',
    DATABASE_MIGRATION_URL:
      'postgresql://eventora_owner:dev_only_non_secret_pass_value@localhost:5432/eventora',
    JWT_ACCESS_SECRET: 'a'.repeat(64),
    JWT_REFRESH_SECRET: 'b'.repeat(64),
    OTP_SECRET: 'c'.repeat(64),
    QR_SECRET: 'd'.repeat(64),
    PAYMENT_PROVIDER: 'mock',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_USER: '',
    SMTP_PASS: '',
    MAIL_FROM: 'noreply@eventora.local',
    ...prodMailDefaults,
    ...overrides,
  };
}

describe('validateEnvironment', () => {
  it.each(['development', 'test', 'production'] as const)(
    'accepts valid configuration in %s',
    (nodeEnv) => {
      const env = createValidEnv({ NODE_ENV: nodeEnv });
      expect(validateEnvironment(env)).toBe(env);
    },
  );

  it.each(['development', 'test', 'production'] as const)(
    'rejects missing or invalid DATABASE_MIGRATION_URL in %s',
    (nodeEnv) => {
      expect(() =>
        validateEnvironment(
          createValidEnv({ NODE_ENV: nodeEnv, DATABASE_MIGRATION_URL: '' }),
        ),
      ).toThrow(/DATABASE_MIGRATION_URL/);

      expect(() =>
        validateEnvironment(
          createValidEnv({
            NODE_ENV: nodeEnv,
            DATABASE_MIGRATION_URL: 'mysql://owner:pass@localhost:3306/eventora',
          }),
        ),
      ).toThrow(/DATABASE_MIGRATION_URL/);

      expect(() =>
        validateEnvironment(
          createValidEnv({
            NODE_ENV: nodeEnv,
            DATABASE_MIGRATION_URL:
              'postgresql://postgres:CHANGE_ME@localhost:5432/eventora',
          }),
        ),
      ).toThrow(/CHANGE_ME/);
    },
  );

  it.each(['development', 'test', 'production'] as const)(
    'rejects missing cryptographic secrets in %s',
    (nodeEnv) => {
      expect(() =>
        validateEnvironment(createValidEnv({ NODE_ENV: nodeEnv, JWT_ACCESS_SECRET: '' })),
      ).toThrow(/JWT_ACCESS_SECRET/);
    },
  );

  it('rejects short or placeholder secrets', () => {
    expect(() =>
      validateEnvironment(createValidEnv({ OTP_SECRET: 'too-short' })),
    ).toThrow(/at least 32/);

    expect(() =>
      validateEnvironment(createValidEnv({ QR_SECRET: `CHANGE_ME_${'x'.repeat(30)}` })),
    ).toThrow(/placeholder secret/);
  });

  it('rejects invalid DATABASE_URL or CHANGE_ME database password', () => {
    expect(() =>
      validateEnvironment(createValidEnv({ DATABASE_URL: 'not-a-url' })),
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      validateEnvironment(
        createValidEnv({
          DATABASE_URL: 'postgresql://postgres:CHANGE_ME@localhost:5432/eventora',
        }),
      ),
    ).toThrow(/CHANGE_ME/);
  });

  it('validates SMTP_HOST, SMTP_PORT, MAIL_FROM formats, and paired/production SMTP credentials', () => {
    expect(() =>
      validateEnvironment(createValidEnv({ SMTP_HOST: '' })),
    ).toThrow(/SMTP_HOST/);
    expect(() =>
      validateEnvironment(createValidEnv({ SMTP_PORT: '99999' })),
    ).toThrow(/SMTP_PORT/);

    // Valid plain and display-name MAIL_FROM formats
    expect(
      validateEnvironment(createValidEnv({ MAIL_FROM: 'noreply@eventora.com' })),
    ).toBeDefined();
    expect(
      validateEnvironment(
        createValidEnv({ MAIL_FROM: 'Eventora <noreply@eventora.com>' }),
      ),
    ).toBeDefined();
    expect(
      validateEnvironment(
        createValidEnv({ MAIL_FROM: '"Eventora Support" <support@eventora.local>' }),
      ),
    ).toBeDefined();

    // Malformed MAIL_FROM formats
    for (const badFrom of [
      '@',
      'invalid-from',
      'user@',
      '@domain.com',
      'user@localhost',
      'user@domain..com',
      '.user@domain.com',
      'Eventora <bad@>',
      '<noreply@eventora.com>',
      'Eventora noreply@eventora.com',
    ]) {
      expect(() =>
        validateEnvironment(createValidEnv({ MAIL_FROM: badFrom })),
      ).toThrow(/MAIL_FROM/);
    }

    expect(() =>
      validateEnvironment(createValidEnv({ SMTP_USER: 'only-user', SMTP_PASS: '' })),
    ).toThrow(/SMTP_USER and SMTP_PASS/);
    expect(() =>
      validateEnvironment(
        createValidEnv({ NODE_ENV: 'production', SMTP_USER: '', SMTP_PASS: '' }),
      ),
    ).toThrow(/required in production/);
  });

  it('rejects invalid FRONTEND_URL, PORT, NODE_ENV, and PAYMENT_PROVIDER', () => {
    expect(() =>
      validateEnvironment(createValidEnv({ FRONTEND_URL: 'ftp://localhost:5173' })),
    ).toThrow(/FRONTEND_URL/);
    expect(() => validateEnvironment(createValidEnv({ PORT: '70000' }))).toThrow(/PORT/);
    expect(() => validateEnvironment(createValidEnv({ NODE_ENV: 'staging' }))).toThrow(
      /NODE_ENV/,
    );
    expect(() =>
      validateEnvironment(createValidEnv({ PAYMENT_PROVIDER: 'stripe' })),
    ).toThrow(/PAYMENT_PROVIDER/);
  });

  it('requires JazzCash credentials and valid URLs when PAYMENT_PROVIDER=jazzcash in production', () => {
    expect(() =>
      validateEnvironment(
        createValidEnv({
          NODE_ENV: 'production',
          PAYMENT_PROVIDER: 'jazzcash',
        }),
      ),
    ).toThrow(/JAZZCASH_MERCHANT_ID/);

    expect(() =>
      validateEnvironment(
        createValidEnv({
          JAZZCASH_CHECKOUT_URL: 'ftp://invalid.jazzcash.test',
        }),
      ),
    ).toThrow(/JAZZCASH_CHECKOUT_URL/);

    const validProdJazzCash = createValidEnv({
      NODE_ENV: 'production',
      PAYMENT_PROVIDER: 'jazzcash',
      JAZZCASH_MERCHANT_ID: 'MC_PROD_01',
      JAZZCASH_PASSWORD: 'prod-gateway-password',
      JAZZCASH_INTEGRITY_SALT: 'prod-integrity-salt-secret',
      JAZZCASH_RETURN_URL: 'https://api.eventora.pk/api/v1/payments/jazzcash/return',
      JAZZCASH_CHECKOUT_URL:
        'https://payments.jazzcash.com.pk/CustomerPortal/transactionizer/DoTransaction',
      JAZZCASH_INQUIRY_URL:
        'https://payments.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire',
    });
    expect(validateEnvironment(validProdJazzCash)).toBe(validProdJazzCash);
  });
});
