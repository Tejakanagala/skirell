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
export const IC_ERRORS = { rate_limited: 429, validation_failed: 422, feature_disabled: 503 };
