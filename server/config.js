const e = process.env;
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  env: e.NODE_ENV || 'development',
  isProd: e.NODE_ENV === 'production',
  port: num(e.PORT, 3000),
  publicUrl: e.PUBLIC_URL || '',
  jwtSecret: e.JWT_SECRET || 'dev-only-secret-change-me',
  dbPath: e.DB_PATH || './data/skirell.db',
  uploadDir: e.UPLOAD_DIR || './data/uploads',
  razorpay: {
    keyId: e.RAZORPAY_KEY_ID || '',
    keySecret: e.RAZORPAY_KEY_SECRET || '',
    webhookSecret: e.RAZORPAY_WEBHOOK_SECRET || '',
  },
  otp: {
    provider: e.OTP_PROVIDER || 'dev',
    msg91AuthKey: e.MSG91_AUTH_KEY || '',
    msg91TemplateId: e.MSG91_TEMPLATE_ID || '',
  },
  ai: {
    provider: e.AI_PROVIDER || 'none', // 'anthropic' = Claude vision for face reports (needs user consent per upload)
    apiKey: e.ANTHROPIC_API_KEY || '',
    model: e.AI_MODEL || 'claude-sonnet-5-5',
  },
  pmuTtlMin: num(e.PMU_REQUEST_TTL_MIN, 1440),
  holdMin: 15, // unpaid slot hold
  orderHoldMin: 30, // unpaid shop order stock reservation
  seedSample: e.SEED_SAMPLE_DATA !== '0',
};

export function assertProductionConfig() {
  if (!config.isProd) return;
  const problems = [];
  if (config.jwtSecret === 'dev-only-secret-change-me' || config.jwtSecret.length < 32)
    problems.push('JWT_SECRET must be set to a random string of 32+ chars');
  if (config.otp.provider === 'dev') problems.push('OTP_PROVIDER=dev is not allowed in production');
  if (config.otp.provider === 'msg91' && (!config.otp.msg91AuthKey || !config.otp.msg91TemplateId))
    problems.push('MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required for OTP_PROVIDER=msg91');
  if (!config.razorpay.keyId || !config.razorpay.keySecret)
    problems.push('RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are required in production');
  if (problems.length) throw new Error('Invalid production config:\n - ' + problems.join('\n - '));
}
