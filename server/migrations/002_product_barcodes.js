// Increment 2: barcode column on the shop catalogue (ic_products already has one). Additive only.
export default {
  version: 2,
  name: 'product_barcodes',
  up(db) {
    const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
    if (!cols.includes('barcode')) db.exec('ALTER TABLE products ADD COLUMN barcode TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL');
  },
  down(db) {
    db.exec('DROP INDEX IF EXISTS idx_products_barcode');
    db.exec('ALTER TABLE products DROP COLUMN barcode');
  },
};
