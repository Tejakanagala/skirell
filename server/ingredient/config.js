// All tunables for the Ingredient Check module in ONE place (env-overridable). Values marked EXAMPLE need business approval.
const e = process.env;
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const isProd = e.NODE_ENV === 'production';

export const ic = {
  // Feature flag: module is OFF in production until explicitly approved.
  enabled: e.IC_FEATURE_ENABLED !== undefined ? e.IC_FEATURE_ENABLED === '1' : !isProd,
  // AI operating mode. mock = no external calls/no spend (default) · live_test = real calls under strict caps · production = refused until approved
  aiMode: ['mock', 'live_test', 'production'].includes(e.IC_AI_MODE) ? e.IC_AI_MODE : 'mock',
  productionApproved: e.IC_PRODUCTION_APPROVED === '1',
  aiKillSwitch: e.IC_AI_DISABLED === '1',            // emergency disable for all paid AI
  assessmentVersion: '1',                              // bump when assessment logic changes (invalidates cache)
  limits: {                                            // EXAMPLE defaults – engineering starting points, not business decisions
    maxItems: num(e.IC_MAX_INGREDIENTS, 150), maxItemLen: 120, maxTextChars: num(e.IC_MAX_TEXT_CHARS, 6000),
    maxAllergies: 20, maxReportChars: 1000,
    guestAiScansPerDay: num(e.IC_GUEST_AI_SCANS_PER_DAY, 1),
    freeAiScansPerDay: num(e.IC_FREE_AI_SCANS_PER_DAY, 3),
    manualChecksPerDay: num(e.IC_MANUAL_CHECKS_PER_DAY, 20),          // authenticated
    guestManualChecksPerDay: num(e.IC_GUEST_MANUAL_CHECKS_PER_DAY, 10),
    guestManualChecksPerDayPerIp: num(e.IC_GUEST_MANUAL_CHECKS_PER_DAY_IP, 40), // shared IPs exist: higher than per-token
    productSearchPerMin: num(e.IC_SEARCH_PER_MIN, 30), barcodePerMin: num(e.IC_BARCODE_PER_MIN, 15),
    aiConcurrentPerUser: num(e.IC_AI_CONCURRENCY, 2), reportsPerDay: 10,
    uploadMaxBytes: num(e.IC_UPLOAD_MAX_BYTES, 5 * 1024 * 1024),
    freeExplainsPerDay: num(e.IC_FREE_EXPLAINS_PER_DAY, 10), guestExplainsPerDay: num(e.IC_GUEST_EXPLAINS_PER_DAY, 2),
    extractPerMin: num(e.IC_EXTRACT_PER_MIN, 6),
    maxImageSide: num(e.IC_MAX_IMAGE_SIDE, 12000), maxImagePixels: num(e.IC_MAX_IMAGE_PIXELS, 40e6), minImageSide: 32,
    extractTimeoutMs: num(e.IC_EXTRACT_TIMEOUT_MS, 15000),
  },
  // External barcode database. 'none' until a source's licence/ToS/rate limits have been reviewed and approved (see docs).
  barcodeExternal: {
    source: e.IC_BARCODE_EXTERNAL_SOURCE || 'none',
    timeoutMs: num(e.IC_BARCODE_TIMEOUT_MS, 3000), retries: num(e.IC_BARCODE_RETRIES, 2), backoffMs: num(e.IC_BARCODE_BACKOFF_MS, 200),
    breakerFailures: num(e.IC_BARCODE_BREAKER_FAILURES, 5), breakerCooldownMs: num(e.IC_BARCODE_BREAKER_COOLDOWN_MS, 30000),
  },
  retention: { historyDays: num(e.IC_HISTORY_RETENTION_DAYS, 365), securityEventDays: 90, idempotencyHours: 24, rateCounterHours: 48 },
};
// Paid-AI settings. Nothing here is used while aiMode === 'mock'. Prices are NEVER defaulted: they must be copied from the provider's
// official price page by the owner (IC_AI_PRICE_*), otherwise live calls are refused. Amounts are USD. Caps below are EXAMPLES needing business approval.
ic.ai = {
  apiKey: e.IC_AI_API_KEY || '',                       // deliberately NOT falling back to the face-report key (ANTHROPIC_API_KEY): separate keys, separate budgets
  model: e.IC_AI_MODEL || 'claude-haiku-5-5',
  host: 'api.anthropic.com',                           // fixed, never user-supplied
  price: { inPerMTok: num(e.IC_AI_PRICE_IN_PER_MTOK, NaN), outPerMTok: num(e.IC_AI_PRICE_OUT_PER_MTOK, NaN), source: e.IC_AI_PRICE_SOURCE || '' },
  caps: { dailyGlobal: num(e.IC_AI_DAILY_BUDGET, 1), monthlyGlobal: num(e.IC_AI_MONTHLY_BUDGET, 10), dailyPerSubject: num(e.IC_AI_DAILY_PER_USER, 0.1), warnPct: num(e.IC_AI_WARN_PCT, 80),
    maxInputTokens: num(e.IC_AI_MAX_INPUT_TOKENS, 3000), maxOutputTokens: num(e.IC_AI_MAX_OUTPUT_TOKENS, 600), reserveTtlMs: 5 * 60e3, estimateMargin: 1.5 },
  timeoutMs: num(e.IC_AI_TIMEOUT_MS, 20000),
};
export const IC_ERRORS = { rate_limited: 429, validation_failed: 422, feature_disabled: 503 };
