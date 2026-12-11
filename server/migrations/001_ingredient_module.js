// Ingredient Check module. All tables are prefixed ic_ (the shop already owns `products`).
// Review states: test_data (sample, never shown as verified) · unverified · approved · outdated
const REVIEW = "('test_data','unverified','approved','outdated')";
const VERIF = "('unverified','user_entered','retailer_entered','verified','outdated')";

export default {
  version: 1,
  name: 'ingredient_module',
  up(db) {
    db.exec(`
CREATE TABLE ic_ingredients(
  id INTEGER PRIMARY KEY, inci_name TEXT NOT NULL, normalized_name TEXT NOT NULL UNIQUE,
  ingredient_category TEXT, cosmetic_function TEXT NOT NULL DEFAULT '[]', description TEXT,
  review_status TEXT NOT NULL DEFAULT 'unverified' CHECK(review_status IN ${REVIEW}),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_reviewed_at INTEGER
);
CREATE TABLE ic_ingredient_aliases(
  id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL REFERENCES ic_ingredients(id) ON DELETE CASCADE,
  alias TEXT NOT NULL, normalized_alias TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_ic_alias_ing ON ic_ingredient_aliases(ingredient_id);
CREATE TABLE ic_ingredient_evidence(
  id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL REFERENCES ic_ingredients(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL, source_url TEXT, evidence_summary TEXT NOT NULL,
  applicable_jurisdiction TEXT, applicable_product_type TEXT, concentration_restrictions TEXT,
  evidence_quality TEXT NOT NULL DEFAULT 'unknown' CHECK(evidence_quality IN ('high','moderate','low','unknown')),
  publication_date TEXT, review_status TEXT NOT NULL DEFAULT 'unverified' CHECK(review_status IN ${REVIEW}),
  last_reviewed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_ic_evidence_ing ON ic_ingredient_evidence(ingredient_id, review_status);
CREATE TABLE ic_products(
  id INTEGER PRIMARY KEY, product_name TEXT NOT NULL, brand_name TEXT, barcode TEXT, product_category TEXT,
  source TEXT NOT NULL, verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK(verification_status IN ${VERIF}),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_ic_products_barcode ON ic_products(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX idx_ic_products_name ON ic_products(product_name);
CREATE TABLE ic_product_formulations(
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES ic_products(id) ON DELETE CASCADE,
  formulation_version INTEGER NOT NULL DEFAULT 1, formulation_hash TEXT NOT NULL, country_or_region TEXT, source TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK(verification_status IN ${VERIF}), last_verified_at INTEGER,
  UNIQUE(product_id, formulation_version)
);
CREATE INDEX idx_ic_form_hash ON ic_product_formulations(formulation_hash);
CREATE TABLE ic_product_ingredients(
  id INTEGER PRIMARY KEY, formulation_id INTEGER NOT NULL REFERENCES ic_product_formulations(id) ON DELETE CASCADE,
  ingredient_id INTEGER REFERENCES ic_ingredients(id), ingredient_position INTEGER NOT NULL,
  original_label_text TEXT NOT NULL, concentration_if_verified TEXT,
  UNIQUE(formulation_id, ingredient_position)
);
CREATE TABLE ic_assessment_rules(
  id INTEGER PRIMARY KEY, rule_name TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK(rule_type IN ('sensitivity_note','restriction','professional_review')),
  ingredient_id INTEGER NOT NULL REFERENCES ic_ingredients(id) ON DELETE CASCADE,
  conditions TEXT NOT NULL DEFAULT '{}',
  evidence_id INTEGER NOT NULL REFERENCES ic_ingredient_evidence(id),   -- a rule can never exist without traceable evidence
  warning_message TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'unverified' CHECK(review_status IN ${REVIEW}),
  rule_version INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 0,
  reviewed_by TEXT, reviewed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_ic_rules_ing ON ic_assessment_rules(ingredient_id, active, review_status);
CREATE TABLE ic_checks(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  formulation_id INTEGER REFERENCES ic_product_formulations(id) ON DELETE SET NULL,
  input_method TEXT NOT NULL CHECK(input_method IN ('manual','product','label_photo','barcode')),
  product_label TEXT, formulation_hash TEXT, assessment_result TEXT NOT NULL, assessment_version TEXT NOT NULL,
  identified_count INTEGER NOT NULL DEFAULT 0, unidentified_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX idx_ic_checks_user ON ic_checks(user_id, id DESC);
CREATE TABLE ic_saved_products(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_source TEXT NOT NULL, product_ref TEXT NOT NULL, product_name TEXT NOT NULL, brand_name TEXT,
  ingredients_text TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(user_id, product_source, product_ref)
);
CREATE TABLE ic_analysis_cache(
  cache_key TEXT PRIMARY KEY, result TEXT NOT NULL, created_at INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ic_ai_usage_logs(
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, subject_key TEXT, request_id TEXT NOT NULL,
  provider TEXT NOT NULL, model TEXT, purpose TEXT, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
  image_usage INTEGER NOT NULL DEFAULT 0, estimated_cost REAL NOT NULL DEFAULT 0, reported_cost_if_available REAL,
  request_status TEXT NOT NULL, cache_status TEXT, latency_ms INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX idx_ic_ai_usage_day ON ic_ai_usage_logs(created_at);
CREATE TABLE ic_usage_quotas(
  id INTEGER PRIMARY KEY, subject_key TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  usage_period TEXT NOT NULL, kind TEXT NOT NULL, scan_count INTEGER NOT NULL DEFAULT 0, token_usage INTEGER NOT NULL DEFAULT 0,
  estimated_cost REAL NOT NULL DEFAULT 0, quota_limit INTEGER, updated_at INTEGER NOT NULL,
  UNIQUE(subject_key, usage_period, kind)
);
CREATE TABLE ic_rate_counters(
  key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(key, window_start)
);
CREATE TABLE ic_idempotency(
  user_id INTEGER NOT NULL, key TEXT NOT NULL, endpoint TEXT NOT NULL, status INTEGER, response TEXT, created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, key, endpoint)
);
CREATE TABLE ic_security_events(
  id INTEGER PRIMARY KEY, event_type TEXT NOT NULL, request_id TEXT, sanitized_metadata TEXT,
  severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info','warning','critical')), created_at INTEGER NOT NULL
);
CREATE INDEX idx_ic_sec_time ON ic_security_events(created_at);
CREATE TABLE ic_reports(
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, ingredient_id INTEGER REFERENCES ic_ingredients(id) ON DELETE SET NULL,
  product_ref TEXT, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','rejected','fixed')), created_at INTEGER NOT NULL
);
CREATE TABLE ic_config(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT);
`);
  },
  // Destructive rollback (drops all module data). Back up first – see docs/INGREDIENT_CHECK.md.
  down(db) {
    for (const t of ['ic_config', 'ic_reports', 'ic_security_events', 'ic_idempotency', 'ic_rate_counters', 'ic_usage_quotas', 'ic_ai_usage_logs', 'ic_analysis_cache', 'ic_saved_products', 'ic_checks', 'ic_assessment_rules', 'ic_product_ingredients', 'ic_product_formulations', 'ic_products', 'ic_ingredient_evidence', 'ic_ingredient_aliases', 'ic_ingredients']) db.exec(`DROP TABLE IF EXISTS ${t}`);
  },
};
