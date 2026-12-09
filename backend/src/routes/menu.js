import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  handleRouteError,
  HttpError,
  parseNonNegativeNumber,
  parsePositiveInt,
  roundMoney,
  toNumber,
  writeAuditLog,
} from '../utils/helpers.js';

export function createMenuRouter({
  withTransactionFn = withTransaction,
  requireAuthMw = requireAuth,
  requireRoleMw = requireRole,
  writeAuditLogFn = writeAuditLog,
} = {}) {
  const router = Router();

function formatVariant(row) {
  return {
    id: row.id,
    variant_name: row.variant_name,
    price: toNumber(row.price),
    is_available: row.is_available,
  };
}

function formatDeal(row, items) {
  return {
    id: row.id,
    name: row.name,
    name_ur: row.name_ur,
    price: toNumber(row.price),
    is_available: row.is_available,
    items,
  };
}

async function loadMenuItemShape(client, itemId) {
  const { rows: itemRows } = await client.query(
    `SELECT id, category_id, name_en, name_ur, name_print, is_available
     FROM menu_items
     WHERE id = $1`,
    [itemId]
  );
  if (itemRows.length === 0) return null;

  const { rows: variantRows } = await client.query(
    `SELECT id, variant_name, price, is_available
     FROM menu_item_variants
     WHERE menu_item_id = $1
     ORDER BY id`,
    [itemId]
  );

  return {
    ...itemRows[0],
    variants: variantRows.map(formatVariant),
  };
}

async function loadCategoryShape(client, categoryId) {
  const { rows: catRows } = await client.query(
    'SELECT id, name FROM categories WHERE id = $1',
    [categoryId]
  );
  if (catRows.length === 0) return null;

  const { rows: itemRows } = await client.query(
    `SELECT id, category_id, name_en, name_ur, name_print, is_available
     FROM menu_items
     WHERE category_id = $1 AND is_archived = FALSE
     ORDER BY sort_order, id`,
    [categoryId]
  );

  const itemIds = itemRows.map((it) => it.id);
  const variantsByItem = new Map();
  if (itemIds.length > 0) {
    const { rows: variantRows } = await client.query(
      `SELECT id, menu_item_id, variant_name, price, is_available
       FROM menu_item_variants
       WHERE menu_item_id = ANY($1::int[])
       ORDER BY id`,
      [itemIds]
    );
    for (const v of variantRows) {
      if (!variantsByItem.has(v.menu_item_id)) variantsByItem.set(v.menu_item_id, []);
      variantsByItem.get(v.menu_item_id).push(formatVariant(v));
    }
  }

  return {
    id: catRows[0].id,
    name: catRows[0].name,
    items: itemRows.map((it) => ({
      ...it,
      variants: variantsByItem.get(it.id) || [],
    })),
  };
}

async function loadDealShape(client, dealId) {
  const { rows: dealRows } = await client.query(
    'SELECT id, name, name_ur, price, is_available FROM deals WHERE id = $1',
    [dealId]
  );
  if (dealRows.length === 0) return null;

  const { rows: itemRows } = await client.query(
    'SELECT item_text FROM deal_items WHERE deal_id = $1 ORDER BY sort_order, id',
    [dealId]
  );

  return formatDeal(
    dealRows[0],
    itemRows.map((r) => r.item_text)
  );
}

function parseOptionalPrice(price) {
  if (price === undefined) return undefined;
  if (price === null) return null;
  return roundMoney(parseNonNegativeNumber(price, 'price'));
}

function parseOptionalInt(value, label) {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean' || value === null || !Number.isInteger(Number(value))) {
    throw new HttpError(400, `${label} must be an integer`);
  }
  return Number(value);
}

router.get('/menu', requireAuth, async (req, res) => {
  try {
    const [categoriesRes, itemsRes, variantsRes, dealsRes, dealItemsRes] = await Promise.all([
      query('SELECT id, name FROM categories ORDER BY sort_order, id'),
      query(
        `SELECT id, category_id, name_en, name_ur, name_print, is_available
         FROM menu_items
         WHERE is_archived = FALSE
         ORDER BY sort_order, id`
      ),
      query(
        `SELECT v.id, v.menu_item_id, v.variant_name, v.price, v.is_available
         FROM menu_item_variants v
         JOIN menu_items mi ON mi.id = v.menu_item_id
         WHERE mi.is_archived = FALSE
         ORDER BY v.id`
      ),
      query(
        `SELECT id, name, name_ur, price, is_available
         FROM deals
         ORDER BY sort_order, id`
      ),
      query(
        `SELECT deal_id, item_text
         FROM deal_items
         ORDER BY sort_order, id`
      ),
    ]);

    const variantsByItem = new Map();
    for (const v of variantsRes.rows) {
      if (!variantsByItem.has(v.menu_item_id)) {
        variantsByItem.set(v.menu_item_id, []);
      }
      variantsByItem.get(v.menu_item_id).push(formatVariant(v));
    }

    const itemsByCategory = new Map();
    for (const item of itemsRes.rows) {
      if (!itemsByCategory.has(item.category_id)) {
        itemsByCategory.set(item.category_id, []);
      }
      itemsByCategory.get(item.category_id).push({
        id: item.id,
        category_id: item.category_id,
        name_en: item.name_en,
        name_ur: item.name_ur,
        name_print: item.name_print,
        is_available: item.is_available,
        variants: variantsByItem.get(item.id) || [],
      });
    }

    const categories = categoriesRes.rows.map((cat) => ({
      id: cat.id,
      name: cat.name,
      items: itemsByCategory.get(cat.id) || [],
    }));

    const dealItemsByDeal = new Map();
    for (const di of dealItemsRes.rows) {
      if (!dealItemsByDeal.has(di.deal_id)) {
        dealItemsByDeal.set(di.deal_id, []);
      }
      dealItemsByDeal.get(di.deal_id).push(di.item_text);
    }

    const deals = dealsRes.rows.map((deal) =>
      formatDeal(deal, dealItemsByDeal.get(deal.id) || [])
    );

    return res.json({ categories, deals });
  } catch (err) {
    return handleRouteError(res, err, 'GET /menu');
  }
});

router.post('/categories', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { name, sort_order = 0 } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      throw new HttpError(400, 'Category name is required');
    }
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');

    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO categories (name, sort_order)
         VALUES ($1, $2)
         RETURNING id, name, sort_order`,
        [name.trim(), sortOrder]
      );
      const cat = rows[0];
      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'category.create',
        entity: 'categories',
        entityId: cat.id,
        details: { name: cat.name, sort_order: cat.sort_order },
      });
      return { id: cat.id, name: cat.name, items: [] };
    });

    return res.status(201).json(created);
  } catch (err) {
    return handleRouteError(res, err, 'POST /categories', 'Category name already exists');
  }
});

router.put('/categories/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'category id');
    const { name, sort_order } = req.body || {};

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      throw new HttpError(400, 'Category name must be a non-empty string');
    }
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');

    const updated = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(
        'SELECT id, name, sort_order FROM categories WHERE id = $1',
        [id]
      );
      if (existingRows.length === 0) {
        throw new HttpError(404, 'Category not found');
      }
      const existing = existingRows[0];

      const nextName = name !== undefined ? name.trim() : existing.name;
      const nextSortOrder = sortOrder !== undefined ? sortOrder : existing.sort_order;

      await client.query(
        'UPDATE categories SET name = $1, sort_order = $2 WHERE id = $3',
        [nextName, nextSortOrder, id]
      );

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'category.update',
        entity: 'categories',
        entityId: id,
        details: {
          old: { name: existing.name, sort_order: existing.sort_order },
          new: { name: nextName, sort_order: nextSortOrder },
        },
      });

      return loadCategoryShape(client, id);
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PUT /categories/:id', 'Category name already exists');
  }
});

router.post('/menu-items', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const {
      category_id,
      name_en,
      name_ur = null,
      name_print,
      sort_order = 0,
      is_available = true,
      variants = [],
    } = req.body || {};

    const categoryId = parsePositiveInt(category_id, 'category_id');
    if (typeof name_en !== 'string' || !name_en.trim()) {
      throw new HttpError(400, 'name_en is required');
    }
    const trimmedNameEn = name_en.trim();

    let resolvedPrintName;
    if (name_print !== undefined && name_print !== null && name_print !== '') {
      if (typeof name_print !== 'string' || !name_print.trim()) {
        throw new HttpError(400, 'name_print must be a non-empty string');
      }
      resolvedPrintName = name_print.trim();
      if (resolvedPrintName.length > 32) {
        throw new HttpError(400, 'name_print must be at most 32 characters');
      }
    } else {
      resolvedPrintName = trimmedNameEn.slice(0, 32);
    }

    const resolvedNameUr =
      typeof name_ur === 'string' && name_ur.trim() ? name_ur.trim() : null;
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');
    if (typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }

    if (!Array.isArray(variants)) {
      throw new HttpError(400, 'variants must be an array');
    }

    const parsedVariants = variants.map((v, idx) => {
      if (!v || typeof v !== 'object') {
        throw new HttpError(400, `variants[${idx}] must be an object`);
      }
      if (typeof v.variant_name !== 'string' || !v.variant_name.trim()) {
        throw new HttpError(400, `variants[${idx}].variant_name is required`);
      }
      const vAvailable = v.is_available === undefined ? true : v.is_available;
      if (typeof vAvailable !== 'boolean') {
        throw new HttpError(400, `variants[${idx}].is_available must be a boolean`);
      }
      const price = v.price === undefined ? null : parseOptionalPrice(v.price);
      return {
        variant_name: v.variant_name.trim(),
        price,
        is_available: vAvailable,
      };
    });

    const created = await withTransaction(async (client) => {
      const { rows: catRows } = await client.query(
        'SELECT id FROM categories WHERE id = $1',
        [categoryId]
      );
      if (catRows.length === 0) {
        throw new HttpError(404, 'Category not found');
      }

      const { rows: itemRows } = await client.query(
        `INSERT INTO menu_items (category_id, name_en, name_ur, name_print, is_available, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [categoryId, trimmedNameEn, resolvedNameUr, resolvedPrintName, is_available, sortOrder]
      );
      const itemId = itemRows[0].id;

      for (const v of parsedVariants) {
        await client.query(
          `INSERT INTO menu_item_variants (menu_item_id, variant_name, price, is_available)
           VALUES ($1, $2, $3, $4)`,
          [itemId, v.variant_name, v.price, v.is_available]
        );
      }

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'menu_item.create',
        entity: 'menu_items',
        entityId: itemId,
        details: {
          category_id: categoryId,
          name_en: trimmedNameEn,
          name_print: resolvedPrintName,
          variants: parsedVariants,
        },
      });

      return loadMenuItemShape(client, itemId);
    });

    return res.status(201).json(created);
  } catch (err) {
    return handleRouteError(
      res,
      err,
      'POST /menu-items',
      'Duplicate item or variant name in this category'
    );
  }
});

function validateUpdateVariants(variants) {
  if (!Array.isArray(variants)) {
    throw new HttpError(400, 'variants must be an array');
  }

  const seenIds = new Set();
  const seenNames = new Set();

  return variants.map((v, idx) => {
    if (!v || typeof v !== 'object') {
      throw new HttpError(400, `variants[${idx}] must be an object`);
    }

    let id = null;
    if (v.id !== undefined && v.id !== null) {
      id = parsePositiveInt(v.id, `variants[${idx}].id`);
      if (seenIds.has(id)) {
        throw new HttpError(400, `Duplicate variant id: ${id}`);
      }
      seenIds.add(id);
    }

    if (typeof v.variant_name !== 'string' || !v.variant_name.trim()) {
      throw new HttpError(400, `variants[${idx}].variant_name is required`);
    }
    const variantName = v.variant_name.trim();
    if (seenNames.has(variantName)) {
      throw new HttpError(400, `Duplicate variant_name: ${variantName}`);
    }
    seenNames.add(variantName);

    if (v.is_available !== undefined && typeof v.is_available !== 'boolean') {
      throw new HttpError(400, `variants[${idx}].is_available must be a boolean`);
    }

    const price = v.price === undefined ? null : parseOptionalPrice(v.price);

    return {
      id,
      variant_name: variantName,
      price,
      is_available: v.is_available,
    };
  });
}

router.put('/menu-items/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'menu item id');
    const {
      category_id,
      name_en,
      name_ur,
      name_print,
      sort_order,
      is_available,
      variants,
    } = req.body || {};

    const nextCategoryIdInput =
      category_id !== undefined ? parsePositiveInt(category_id, 'category_id') : undefined;

    if (name_en !== undefined && (typeof name_en !== 'string' || !name_en.trim())) {
      throw new HttpError(400, 'name_en must be a non-empty string');
    }
    if (name_print !== undefined) {
      if (typeof name_print !== 'string' || !name_print.trim()) {
        throw new HttpError(400, 'name_print must be a non-empty string');
      }
      if (name_print.trim().length > 32) {
        throw new HttpError(400, 'name_print must be at most 32 characters');
      }
    }
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');
    if (is_available !== undefined && typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }
    const parsedVariants = variants !== undefined ? validateUpdateVariants(variants) : undefined;

    const updated = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT id, category_id, name_en, name_ur, name_print, is_available, sort_order
         FROM menu_items
         WHERE id = $1 AND is_archived = FALSE`,
        [id]
      );
      if (existingRows.length === 0) {
        throw new HttpError(404, 'Menu item not found');
      }
      const existing = existingRows[0];

      if (nextCategoryIdInput !== undefined) {
        const { rows: catRows } = await client.query(
          'SELECT id FROM categories WHERE id = $1',
          [nextCategoryIdInput]
        );
        if (catRows.length === 0) {
          throw new HttpError(404, 'Category not found');
        }
      }

      const nextCategoryId = nextCategoryIdInput ?? existing.category_id;
      const nextNameEn = name_en !== undefined ? name_en.trim() : existing.name_en;
      const nextNameUr =
        name_ur !== undefined
          ? typeof name_ur === 'string' && name_ur.trim()
            ? name_ur.trim()
            : null
          : existing.name_ur;
      const nextNamePrint =
        name_print !== undefined ? name_print.trim() : existing.name_print;
      const nextSortOrder = sortOrder !== undefined ? sortOrder : existing.sort_order;
      const nextAvailable = is_available !== undefined ? is_available : existing.is_available;

      await client.query(
        `UPDATE menu_items
         SET category_id = $1, name_en = $2, name_ur = $3, name_print = $4,
             is_available = $5, sort_order = $6
         WHERE id = $7`,
        [nextCategoryId, nextNameEn, nextNameUr, nextNamePrint, nextAvailable, nextSortOrder, id]
      );

      if (parsedVariants !== undefined) {
        const { rows: existingVariantRows } = await client.query(
          `SELECT id, variant_name, price, is_available
           FROM menu_item_variants
           WHERE menu_item_id = $1
           ORDER BY id
           FOR UPDATE`,
          [id]
        );
        const existingById = new Map(existingVariantRows.map((v) => [v.id, v]));
        const incomingIds = new Set();

        for (const v of parsedVariants) {
          if (v.id !== null) {
            if (!existingById.has(v.id)) {
              throw new HttpError(400, `Variant ${v.id} does not belong to menu item ${id}`);
            }
            incomingIds.add(v.id);
          }
        }

        const missingIds = existingVariantRows
          .filter((v) => !incomingIds.has(v.id))
          .map((v) => v.id);
        if (missingIds.length > 0) {
          await client.query(
            `UPDATE menu_item_variants
             SET is_available = FALSE
             WHERE id = ANY($1::int[])`,
            [missingIds]
          );
        }

        for (const v of parsedVariants) {
          try {
            if (v.id !== null) {
              const prev = existingById.get(v.id);
              const nextVarAvailable =
                v.is_available !== undefined ? v.is_available : prev.is_available;
              await client.query(
                `UPDATE menu_item_variants
                 SET variant_name = $1, price = $2, is_available = $3
                 WHERE id = $4`,
                [v.variant_name, v.price, nextVarAvailable, v.id]
              );

              const oldPrice = toNumber(prev.price);
              if (oldPrice !== v.price) {
                await writeAuditLog(client, {
                  userId: req.user.id,
                  action: 'menu.price_change',
                  entity: 'menu_item_variants',
                  entityId: v.id,
                  details: {
                    item_name: nextNameEn,
                    old: { variant_name: prev.variant_name, price: oldPrice },
                    new: { variant_name: v.variant_name, price: v.price },
                  },
                });
              }
            } else {
              const nextVarAvailable = v.is_available !== undefined ? v.is_available : true;
              await client.query(
                `INSERT INTO menu_item_variants (menu_item_id, variant_name, price, is_available)
                 VALUES ($1, $2, $3, $4)`,
                [id, v.variant_name, v.price, nextVarAvailable]
              );
            }
          } catch (variantErr) {
            if (variantErr?.code === '23505') {
              throw new HttpError(400, `Duplicate variant_name: ${v.variant_name}`);
            }
            throw variantErr;
          }
        }
      }

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'menu_item.update',
        entity: 'menu_items',
        entityId: id,
        details: {
          old: existing,
          new: {
            category_id: nextCategoryId,
            name_en: nextNameEn,
            name_ur: nextNameUr,
            name_print: nextNamePrint,
            is_available: nextAvailable,
            sort_order: nextSortOrder,
          },
        },
      });

      return loadMenuItemShape(client, id);
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PUT /menu-items/:id', 'Item already exists in category');
  }
});

router.delete('/menu-items/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'menu item id');

    const result = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT id, name_en, is_archived
         FROM menu_items
         WHERE id = $1
         FOR UPDATE`,
        [id]
      );
      if (existingRows.length === 0 || existingRows[0].is_archived) {
        throw new HttpError(404, 'Menu item not found');
      }
      const existing = existingRows[0];

      const { rows: refRows } = await client.query(
        `SELECT 1
         FROM order_items oi
         JOIN menu_item_variants v ON v.id = oi.variant_id
         WHERE v.menu_item_id = $1
         LIMIT 1`,
        [id]
      );

      if (refRows.length > 0) {
        const archivedName = `${existing.name_en} [archived ${id}]`;
        await client.query(
          `UPDATE menu_items
           SET is_archived = TRUE, is_available = FALSE, name_en = $1
           WHERE id = $2`,
          [archivedName, id]
        );

        await writeAuditLog(client, {
          userId: req.user.id,
          action: 'menu_item.archive',
          entity: 'menu_items',
          entityId: id,
          details: { name_en: existing.name_en, archived_name_en: archivedName },
        });

        return { ok: true, id, archived: true };
      }

      await client.query('DELETE FROM menu_items WHERE id = $1', [id]);

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'menu_item.delete',
        entity: 'menu_items',
        entityId: id,
        details: { name_en: existing.name_en },
      });

      return { ok: true, id, archived: false };
    });

    return res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'DELETE /menu-items/:id');
  }
});

router.patch(
  '/menu-items/:id/availability',
  requireAuthMw,
  requireRoleMw('admin'),
  async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'menu item id');
      const { is_available } = req.body || {};
      if (typeof is_available !== 'boolean') {
        throw new HttpError(400, 'is_available must be a boolean');
      }

      const updated = await withTransactionFn(async (client) => {
        const { rows: existingRows } = await client.query(
          'SELECT id, name_en, is_available FROM menu_items WHERE id = $1 AND is_archived = FALSE',
          [id]
        );
        if (existingRows.length === 0) {
          throw new HttpError(404, 'Menu item not found');
        }
        const existing = existingRows[0];

        await client.query('UPDATE menu_items SET is_available = $1 WHERE id = $2', [
          is_available,
          id,
        ]);

        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: 'menu_item.availability',
          entity: 'menu_items',
          entityId: id,
          details: {
            name_en: existing.name_en,
            old: existing.is_available,
            new: is_available,
          },
        });

        return loadMenuItemShape(client, id);
      });

      return res.json(updated);
    } catch (err) {
      return handleRouteError(res, err, 'PATCH /menu-items/:id/availability');
    }
  }
);

router.post('/menu-items/:id/variants', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const itemId = parsePositiveInt(req.params.id, 'menu item id');
    const { variant_name, price = null, is_available = true } = req.body || {};

    if (typeof variant_name !== 'string' || !variant_name.trim()) {
      throw new HttpError(400, 'variant_name is required');
    }
    if (typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }
    const parsedPrice = parseOptionalPrice(price);

    const created = await withTransaction(async (client) => {
      const { rows: itemRows } = await client.query(
        'SELECT id, name_en FROM menu_items WHERE id = $1 AND is_archived = FALSE',
        [itemId]
      );
      if (itemRows.length === 0) {
        throw new HttpError(404, 'Menu item not found');
      }

      const { rows } = await client.query(
        `INSERT INTO menu_item_variants (menu_item_id, variant_name, price, is_available)
         VALUES ($1, $2, $3, $4)
         RETURNING id, variant_name, price, is_available`,
        [itemId, variant_name.trim(), parsedPrice, is_available]
      );
      const variant = formatVariant(rows[0]);

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'variant.create',
        entity: 'menu_item_variants',
        entityId: variant.id,
        details: {
          menu_item_id: itemId,
          item_name: itemRows[0].name_en,
          variant_name: variant.variant_name,
          price: variant.price,
        },
      });

      return variant;
    });

    return res.status(201).json(created);
  } catch (err) {
    return handleRouteError(
      res,
      err,
      'POST /menu-items/:id/variants',
      'Variant already exists for this item'
    );
  }
});

router.put('/variants/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'variant id');
    const { variant_name, price, is_available } = req.body || {};

    if (variant_name !== undefined && (typeof variant_name !== 'string' || !variant_name.trim())) {
      throw new HttpError(400, 'variant_name must be a non-empty string');
    }
    if (is_available !== undefined && typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }
    const parsedPrice = parseOptionalPrice(price);

    const updated = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT v.id, v.menu_item_id, v.variant_name, v.price, v.is_available, mi.name_en
         FROM menu_item_variants v
         JOIN menu_items mi ON mi.id = v.menu_item_id
         WHERE v.id = $1 AND mi.is_archived = FALSE`,
        [id]
      );
      if (existingRows.length === 0) {
        throw new HttpError(404, 'Variant not found');
      }
      const existing = existingRows[0];

      const nextName = variant_name !== undefined ? variant_name.trim() : existing.variant_name;
      const nextPrice = parsedPrice !== undefined ? parsedPrice : toNumber(existing.price);
      const nextAvailable = is_available !== undefined ? is_available : existing.is_available;

      const { rows } = await client.query(
        `UPDATE menu_item_variants
         SET variant_name = $1, price = $2, is_available = $3
         WHERE id = $4
         RETURNING id, variant_name, price, is_available`,
        [nextName, nextPrice, nextAvailable, id]
      );

      const oldPrice = toNumber(existing.price);
      const priceChanged = parsedPrice !== undefined && oldPrice !== nextPrice;

      await writeAuditLog(client, {
        userId: req.user.id,
        action: priceChanged ? 'menu.price_change' : 'variant.update',
        entity: 'menu_item_variants',
        entityId: id,
        details: {
          item_name: existing.name_en,
          old: {
            variant_name: existing.variant_name,
            price: oldPrice,
            is_available: existing.is_available,
          },
          new: {
            variant_name: nextName,
            price: nextPrice,
            is_available: nextAvailable,
          },
        },
      });

      return formatVariant(rows[0]);
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PUT /variants/:id', 'Variant already exists for this item');
  }
});

router.get('/deals', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const [dealsRes, dealItemsRes] = await Promise.all([
      query('SELECT id, name, name_ur, price, is_available FROM deals ORDER BY sort_order, id'),
      query('SELECT deal_id, item_text FROM deal_items ORDER BY sort_order, id'),
    ]);

    const itemsByDeal = new Map();
    for (const row of dealItemsRes.rows) {
      if (!itemsByDeal.has(row.deal_id)) itemsByDeal.set(row.deal_id, []);
      itemsByDeal.get(row.deal_id).push(row.item_text);
    }

    return res.json(dealsRes.rows.map((d) => formatDeal(d, itemsByDeal.get(d.id) || [])));
  } catch (err) {
    return handleRouteError(res, err, 'GET /deals');
  }
});

function validateDealItems(items) {
  if (!Array.isArray(items)) {
    throw new HttpError(400, 'items must be an array of strings');
  }
  return items.map((text, idx) => {
    if (typeof text !== 'string' || !text.trim()) {
      throw new HttpError(400, `items[${idx}] must be a non-empty string`);
    }
    return text.trim();
  });
}

router.post('/deals', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const {
      name,
      price,
      name_ur = null,
      is_available = true,
      sort_order = 0,
      items = [],
    } = req.body || {};

    if (typeof name !== 'string' || !name.trim()) {
      throw new HttpError(400, 'Deal name is required');
    }
    const parsedPrice = roundMoney(parseNonNegativeNumber(price, 'price'));
    if (typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');
    const cleanItems = validateDealItems(items);
    const resolvedNameUr =
      typeof name_ur === 'string' && name_ur.trim() ? name_ur.trim() : null;

    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO deals (name, name_ur, price, is_available, sort_order)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [name.trim(), resolvedNameUr, parsedPrice, is_available, sortOrder]
      );
      const dealId = rows[0].id;

      for (let i = 0; i < cleanItems.length; i += 1) {
        await client.query(
          `INSERT INTO deal_items (deal_id, item_text, sort_order)
           VALUES ($1, $2, $3)`,
          [dealId, cleanItems[i], i + 1]
        );
      }

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'deal.create',
        entity: 'deals',
        entityId: dealId,
        details: { name: name.trim(), price: parsedPrice, items: cleanItems },
      });

      return loadDealShape(client, dealId);
    });

    return res.status(201).json(created);
  } catch (err) {
    return handleRouteError(res, err, 'POST /deals', 'Deal name already exists');
  }
});

router.put('/deals/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'deal id');
    const { name, price, name_ur, is_available, sort_order, items } = req.body || {};

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      throw new HttpError(400, 'Deal name must be a non-empty string');
    }
    const parsedPrice =
      price !== undefined ? roundMoney(parseNonNegativeNumber(price, 'price')) : undefined;
    if (is_available !== undefined && typeof is_available !== 'boolean') {
      throw new HttpError(400, 'is_available must be a boolean');
    }
    const sortOrder = parseOptionalInt(sort_order, 'sort_order');
    const cleanItems = items !== undefined ? validateDealItems(items) : undefined;

    const updated = await withTransaction(async (client) => {
      const { rows: existingRows } = await client.query(
        'SELECT id, name, name_ur, price, is_available, sort_order FROM deals WHERE id = $1',
        [id]
      );
      if (existingRows.length === 0) {
        throw new HttpError(404, 'Deal not found');
      }
      const existing = existingRows[0];

      const nextName = name !== undefined ? name.trim() : existing.name;
      const nextNameUr =
        name_ur !== undefined
          ? typeof name_ur === 'string' && name_ur.trim()
            ? name_ur.trim()
            : null
          : existing.name_ur;
      const nextPrice = parsedPrice !== undefined ? parsedPrice : toNumber(existing.price);
      const nextAvailable = is_available !== undefined ? is_available : existing.is_available;
      const nextSortOrder = sortOrder !== undefined ? sortOrder : existing.sort_order;

      await client.query(
        `UPDATE deals
         SET name = $1, name_ur = $2, price = $3, is_available = $4, sort_order = $5
         WHERE id = $6`,
        [nextName, nextNameUr, nextPrice, nextAvailable, nextSortOrder, id]
      );

      if (cleanItems !== undefined) {
        await client.query('DELETE FROM deal_items WHERE deal_id = $1', [id]);
        for (let i = 0; i < cleanItems.length; i += 1) {
          await client.query(
            `INSERT INTO deal_items (deal_id, item_text, sort_order)
             VALUES ($1, $2, $3)`,
            [id, cleanItems[i], i + 1]
          );
        }
      }

      const oldPrice = toNumber(existing.price);
      const priceChanged = parsedPrice !== undefined && oldPrice !== nextPrice;

      await writeAuditLog(client, {
        userId: req.user.id,
        action: priceChanged ? 'menu.price_change' : 'deal.update',
        entity: 'deals',
        entityId: id,
        details: {
          old: { name: existing.name, price: oldPrice, is_available: existing.is_available },
          new: {
            name: nextName,
            price: nextPrice,
            is_available: nextAvailable,
            ...(cleanItems !== undefined ? { items: cleanItems } : {}),
          },
        },
      });

      return loadDealShape(client, id);
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PUT /deals/:id', 'Deal name already exists');
  }
});

  return router;
}

export default createMenuRouter();
