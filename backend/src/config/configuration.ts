export interface AppConfiguration {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  trustProxy: boolean;
  frontendUrl: string;
  database: {
    url: string;
    migrationUrl: string;
  };
  auth: {
    jwtAccessSecret: string;
    jwtRefreshSecret: string;
    otpSecret: string;
    qrSecret: string;
  };
  payment: {
    provider: 'mock' | 'jazzcash';
    jazzcashMerchantId: string;
    jazzcashPassword: string;
    jazzcashIntegritySalt: string;
    jazzcashReturnUrl: string;
    jazzcashCheckoutUrl: string;
    jazzcashInquiryUrl: string;
    jazzcashVersion: string;
    ingressThrottleLimit: number;
  };
  mail: {
    provider: 'smtp' | 'resend';
    resendApiKey: string;
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
  };
}

export default (): AppConfiguration => ({
  nodeEnv:
    (process.env.NODE_ENV as AppConfiguration['nodeEnv'] | undefined) ??
    'development',
  port: Number.parseInt(process.env.PORT ?? '3000', 10),
  trustProxy: process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  database: {
    url: process.env.DATABASE_URL ?? '',
    migrationUrl:
      process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL ?? '',
  },
  auth: {
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? '',
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
    otpSecret: process.env.OTP_SECRET ?? '',
    qrSecret: process.env.QR_SECRET ?? '',
  },
  payment: {
    provider:
      process.env.PAYMENT_PROVIDER === 'jazzcash' ? 'jazzcash' : 'mock',
    jazzcashMerchantId: process.env.JAZZCASH_MERCHANT_ID ?? '',
    jazzcashPassword: process.env.JAZZCASH_PASSWORD ?? '',
    jazzcashIntegritySalt: process.env.JAZZCASH_INTEGRITY_SALT ?? '',
    jazzcashReturnUrl: process.env.JAZZCASH_RETURN_URL ?? '',
    jazzcashCheckoutUrl:
      process.env.JAZZCASH_CHECKOUT_URL?.trim() ||
      'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionizer/DoTransaction',
    jazzcashInquiryUrl:
      process.env.JAZZCASH_INQUIRY_URL?.trim() ||
      'https://sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire',
    jazzcashVersion: process.env.JAZZCASH_VERSION?.trim() || '1.1',
    ingressThrottleLimit: Number.parseInt(
      process.env.PROVIDER_INGRESS_THROTTLE_LIMIT ?? '60',
      10,
    ),
  },
  mail: {
    provider: (() => {
      const explicit = (process.env.MAIL_PROVIDER ?? '').trim().toLowerCase();
      if (explicit === 'resend' || explicit === 'smtp') {
        return explicit;
      }
      return (process.env.RESEND_API_KEY ?? '').trim() ? 'resend' : 'smtp';
    })(),
    resendApiKey: (process.env.RESEND_API_KEY ?? '').trim(),
    host: process.env.SMTP_HOST ?? 'localhost',
    port: Number.parseInt(process.env.SMTP_PORT ?? '1025', 10),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.MAIL_FROM ?? 'noreply@eventora.local',
  },
});
