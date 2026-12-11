// Product lookup. Database first: Skirell's own shop catalogue, then ic_products. (External barcode sources arrive in a later increment.)
import { q } from '../db.js';

const esc = (s) => s.replace(/[\\%_]/g, (m) => '\\' + m);
const shopRow = (p) => ({ source: 'shop', ref: String(p.id), name: p.name, brand: p.brand, category: p.category, size: p.size, verification: 'retailer_entered', hasIngredients: !!p.ingredients });
const icRow = (p) => ({ source: 'ic', ref: String(p.id), name: p.product_name, brand: p.brand_name, category: p.product_category, size: null, verification: p.fv || p.verification_status, hasIngredients: !!p.fid });

export function searchProducts(term, limit = 10, offset = 0) {
  const t = String(term).trim().toLowerCase();
  if (t.length < 2) return { items: [], nextCursor: null };
  const like = `%${esc(t)}%`, take = offset + limit + 1;
  const shop = q.all("SELECT id,brand,name,category,size,ingredients FROM products WHERE active=1 AND (lower(name) LIKE ? ESCAPE '\\' OR lower(brand) LIKE ? ESCAPE '\\') ORDER BY name LIMIT ?", like, like, take).map(shopRow);
  const own = q.all(`SELECT p.*, f.id fid, f.verification_status fv FROM ic_products p
    LEFT JOIN ic_product_formulations f ON f.product_id=p.id AND f.formulation_version=(SELECT MAX(formulation_version) FROM ic_product_formulations WHERE product_id=p.id)
    WHERE lower(p.product_name) LIKE ? ESCAPE '\\' OR lower(p.brand_name) LIKE ? ESCAPE '\\' ORDER BY p.product_name LIMIT ?`, like, like, take).map(icRow);
  const all = [...shop, ...own];
  const page = all.slice(offset, offset + limit);
  return { items: page, nextCursor: all.length > offset + limit ? offset + limit : null };
}

export function getProduct(source, ref) {
  if (source === 'shop') {
    const p = q.get('SELECT * FROM products WHERE id=? AND active=1', Number(ref));
    return p && { ...shopRow(p), ingredientsText: p.ingredients || '' };
  }
  const p = q.get('SELECT * FROM ic_products WHERE id=?', Number(ref));
  if (!p) return null;
  const f = q.get('SELECT * FROM ic_product_formulations WHERE product_id=? ORDER BY formulation_version DESC LIMIT 1', p.id);
  const lines = f ? q.all('SELECT original_label_text t FROM ic_product_ingredients WHERE formulation_id=? ORDER BY ingredient_position', f.id).map((r) => r.t) : [];
  return { source: 'ic', ref: String(p.id), name: p.product_name, brand: p.brand_name, category: p.product_category, size: null, verification: f?.verification_status || p.verification_status, hasIngredients: lines.length > 0, ingredientsText: lines.join(', '), lastVerifiedAt: f?.last_verified_at || null };
}
