const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');
const supportRbacService = require('./supportRbacService');

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function getErpRecordsPath() {
  return path.join(getDataDir(), 'erp_records.json');
}

function getErpRecords() {
  return db.readJson(getErpRecordsPath()) || [];
}

function saveErpRecords(records) {
  db.writeJson(getErpRecordsPath(), Array.isArray(records) ? records : []);
}

function belongsToTenant(rec, companyId, branchId) {
  if (!rec || typeof rec !== 'object') return false;
  if (!companyId || !rec.companyId || rec.companyId !== companyId) return false;
  if (branchId) {
    const bIds = Array.isArray(rec.branchIds) ? rec.branchIds : [];
    if (bIds.length > 0 && !bIds.includes(branchId)) return false;
    if (bIds.length === 0 && rec.branchId && rec.branchId !== branchId) return false;
  }
  return true;
}

function getFnbTaxConfig(companyId) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const comp = companies.find(c => c && c.id === companyId);
  const fnbTaxPct = Number(comp?.taxConfig?.fnbGstPct ?? 5);
  return { fnbTaxPct, cgstPct: round2(fnbTaxPct / 2), sgstPct: round2(fnbTaxPct / 2) };
}

function getFnbBootstrap({ companyId, branchId }) {
  if (!companyId) {
    return {
      ok: true,
      categories: [],
      products: [],
      combos: [],
      orders: [],
      ingredients: [],
      stockMovements: [],
      transactions: [],
      shifts: [],
      openShift: null,
      taxConfig: { fnbTaxPct: 5, cgstPct: 2.5, sgstPct: 2.5 },
      generatedAt: new Date().toISOString()
    };
  }
  const allProducts = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const products = allProducts.filter(p => belongsToTenant(p, companyId, branchId) && p.archived !== true).map(p => ({
    ...p,
    sku: p.sku || String(p.id || '').toUpperCase().slice(0, 10),
    description: p.description || '',
    costPrice: Number(p.costPrice ?? round2(Number(p.price || 0) * 0.45)),
    taxPct: Number(p.taxPct ?? 5),
    active: p.active !== false,
    variants: Array.isArray(p.variants) ? p.variants : [],
    recipe: Array.isArray(p.recipe) ? p.recipe : [],
    requiresPrep: p.requiresPrep !== false
  }));

  const erp = getErpRecords().filter(r => belongsToTenant(r, companyId, branchId));
  let categories = erp.filter(r => r.type === 'fnb_categories').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  // Seed category list from existing product categories if none explicitly saved yet
  if (categories.length === 0 && products.length > 0) {
    const seen = new Set();
    for (const p of products) {
      const cname = String(p.category || 'Snacks').trim();
      if (seen.has(cname.toLowerCase())) continue;
      seen.add(cname.toLowerCase());
      categories.push({
        id: 'cat_auto_' + cname.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: cname,
        description: `${cname} items`,
        icon: 'utensils',
        displayOrder: categories.length + 1,
        active: true,
        autoDerived: true
      });
    }
  }
  categories.sort((a, b) => Number(a.displayOrder || 99) - Number(b.displayOrder || 99));

  const combos = erp.filter(r => r.type === 'fnb_combos').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const ingredients = erp.filter(r => r.type === 'fnb_ingredients').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const stockMovements = erp.filter(r => r.type === 'fnb_stock_movements').slice(0, 120);
  const transactions = erp.filter(r => r.type === 'fnb_transactions').slice(0, 150);
  const shifts = erp.filter(r => r.type === 'fnb_shifts');
  const openShift = shifts.find(s => s.payload?.status === 'OPEN') || null;

  const allOrders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  const orders = allOrders.filter(o => belongsToTenant(o, companyId, branchId));

  return {
    ok: true,
    categories,
    products,
    combos,
    orders,
    ingredients,
    stockMovements,
    transactions,
    shifts,
    openShift,
    taxConfig: getFnbTaxConfig(companyId),
    generatedAt: new Date().toISOString()
  };
}

async function saveCategory({ companyId, branchId, body = {}, actor }) {
  const name = String(body.name || '').trim();
  if (!name) return { ok: false, statusCode: 400, error: 'Category name is required.' };
  const erp = getErpRecords();
  const actorName = actor?.name || actor?.username || 'Manager';
  const payload = {
    name,
    description: String(body.description || '').trim(),
    icon: String(body.icon || 'utensils').trim(),
    displayOrder: Number(body.displayOrder || 1),
    active: body.active !== false
  };
  let saved;
  if (body.id && !String(body.id).startsWith('cat_auto_')) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'fnb_categories');
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Category not found.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    erp[idx].updatedAt = new Date().toISOString();
    saved = erp[idx];
  } else {
    saved = {
      id: 'cat_' + Date.now().toString(36),
      type: 'fnb_categories',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actorName,
      createdAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: 'FNB_CATEGORY_SAVED', targetResource: saved.id, details: payload });
  return { ok: true, category: { id: saved.id, ...saved.payload } };
}

async function deleteCategory({ companyId, id, actor }) {
  if (!companyId) return { ok: false, statusCode: 403, error: 'Tenant company context is required.' };
  const erp = getErpRecords();
  const anyIdx = erp.findIndex(r => r.id === id && r.type === 'fnb_categories');
  if (anyIdx === -1) return { ok: false, statusCode: 404, error: 'Category not found.' };
  if (erp[anyIdx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: Cross-tenant category deletion denied.' };
  }
  const idx = anyIdx;
  const catName = String(erp[idx].payload?.name || '').toLowerCase();
  const products = (db.getFoodProducts() || []).filter(p => p.companyId === companyId);
  if (products.some(p => String(p.category || '').toLowerCase() === catName)) {
    return { ok: false, statusCode: 400, error: 'Cannot delete category while products are assigned to it. Reassign or deactivate instead.' };
  }
  erp.splice(idx, 1);
  saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'FNB_CATEGORY_DELETED', targetResource: id, details: { catName } });
  return { ok: true };
}

async function saveProduct({ companyId, branchId, body = {}, actor }) {
  if (!companyId) return { ok: false, statusCode: 403, error: 'Tenant company context is required.' };
  const name = String(body.name || '').trim();
  const price = Number(body.price);
  const costPrice = Number(body.costPrice ?? 0);
  const stock = Number(body.stock ?? 0);
  if (!name || Number.isNaN(price) || price < 0 || Number.isNaN(stock) || stock < 0) {
    return { ok: false, statusCode: 400, error: 'Valid product name, non-negative price, and non-negative stock are required.' };
  }

  const variants = Array.isArray(body.variants)
    ? body.variants.filter(v => v && String(v.name || '').trim()).map(v => ({
        name: String(v.name).trim(),
        price: Math.max(0, Number(v.price ?? price)),
        costPrice: Math.max(0, Number(v.costPrice ?? costPrice)),
        stock: Math.max(0, Number(v.stock ?? stock))
      }))
    : [];

  const recipe = Array.isArray(body.recipe)
    ? body.recipe.filter(r => r && r.ingredientId && Number(r.qty) > 0).map(r => ({
        ingredientId: String(r.ingredientId),
        variantName: r.variantName ? String(r.variantName) : 'ALL',
        qty: Number(r.qty)
      }))
    : [];

  const all = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const now = new Date().toISOString();
  let saved;
  if (body.id) {
    const anyIdx = all.findIndex(p => p.id === body.id);
    if (anyIdx === -1) return { ok: false, statusCode: 404, error: 'Product not found.' };
    if (all[anyIdx].companyId !== companyId) {
      return { ok: false, statusCode: 403, error: 'Forbidden: Cross-tenant product access denied.' };
    }
    const idx = anyIdx;
    all[idx] = {
      ...all[idx],
      name,
      sku: String(body.sku || all[idx].sku || '').trim(),
      description: String(body.description || all[idx].description || '').trim(),
      category: String(body.category || all[idx].category || 'Snacks').trim(),
      price,
      costPrice: Math.max(0, costPrice),
      stock,
      reorderLevel: Math.max(0, Number(body.reorderLevel ?? all[idx].reorderLevel ?? 10)),
      taxPct: Math.max(0, Number(body.taxPct ?? all[idx].taxPct ?? 5)),
      image: body.image !== undefined ? String(body.image).trim() : (all[idx].image || ''),
      variants,
      recipe,
      requiresPrep: body.requiresPrep !== false,
      active: body.active !== false,
      available: body.available !== false,
      archived: Boolean(body.archived),
      featured: Boolean(body.featured),
      displayOrder: Number(body.displayOrder ?? all[idx].displayOrder ?? 0),
      branchIds: Array.isArray(body.branchIds) ? body.branchIds.filter(Boolean) : (all[idx].branchIds || []),
      updatedAt: now
    };
    saved = all[idx];
  } else {
    saved = {
      id: 'fm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      companyId: companyId || null,
      branchId: branchId || null,
      branchIds: Array.isArray(body.branchIds) ? body.branchIds.filter(Boolean) : (branchId ? [branchId] : []),
      name,
      sku: String(body.sku || ('SKU-' + Date.now().toString().slice(-5))).trim(),
      description: String(body.description || '').trim(),
      category: String(body.category || 'Snacks').trim(),
      price,
      costPrice: Math.max(0, costPrice),
      stock,
      reorderLevel: Math.max(0, Number(body.reorderLevel ?? 10)),
      taxPct: Math.max(0, Number(body.taxPct ?? 5)),
      image: String(body.image || '').trim(),
      variants,
      recipe,
      requiresPrep: body.requiresPrep !== false,
      active: body.active !== false,
      available: body.available !== false,
      archived: false,
      featured: Boolean(body.featured),
      displayOrder: Number(body.displayOrder ?? 0),
      createdAt: now,
      updatedAt: now
    };
    all.unshift(saved);
  }
  db.saveFoodProducts(all);
  await db.flushWrites();
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Manager',
    action: body.id ? 'FNB_PRODUCT_UPDATED' : 'FNB_PRODUCT_CREATED',
    targetResource: saved.id,
    details: { name: saved.name, price: saved.price, stock: saved.stock }
  });
  return { ok: true, item: saved };
}

async function saveCombo({ companyId, branchId, body = {}, actor }) {
  const name = String(body.name || '').trim();
  const comboPrice = Number(body.comboPrice);
  const items = Array.isArray(body.items) ? body.items.filter(i => i && i.productId && Number(i.qty) > 0) : [];
  if (!name || Number.isNaN(comboPrice) || comboPrice < 0 || !items.length) {
    return { ok: false, statusCode: 400, error: 'Combo name, valid price, and at least one included product are required.' };
  }
  const erp = getErpRecords();
  const payload = {
    name,
    image: String(body.image || '').trim(),
    comboPrice,
    items,
    startDate: body.startDate || '',
    endDate: body.endDate || '',
    active: body.active !== false
  };
  let saved;
  if (body.id) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'fnb_combos');
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Combo not found.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    erp[idx].updatedAt = new Date().toISOString();
    saved = erp[idx];
  } else {
    saved = {
      id: 'cmb_' + Date.now().toString(36),
      type: 'fnb_combos',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actor?.name || 'Manager',
      createdAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  saveErpRecords(erp);
  await db.flushWrites();
  return { ok: true, combo: { id: saved.id, ...saved.payload } };
}

function calculateFnbCart({ companyId, branchId, items = [], discountPct = 0, promoCode = '', role = 'MANAGER' }) {
  const boot = getFnbBootstrap({ companyId, branchId });
  const prodMap = new Map(boot.products.map(p => [p.id, p]));
  const comboMap = new Map(boot.combos.map(c => [c.id, c]));

  const lineItems = [];
  let subtotal = 0;

  for (const raw of (Array.isArray(items) ? items : [])) {
    const qty = Math.max(0, Number(raw.qty || 0));
    if (qty <= 0) continue;

    if (raw.isCombo || comboMap.has(raw.id)) {
      const cmb = comboMap.get(raw.id);
      if (!cmb || cmb.active === false) {
        return { ok: false, statusCode: 400, error: `Combo "${raw.name || raw.id}" is unavailable.` };
      }
      const unitPrice = Number(cmb.comboPrice || 0);
      const lineTotal = round2(unitPrice * qty);
      subtotal += lineTotal;
      lineItems.push({
        id: cmb.id,
        isCombo: true,
        name: cmb.name,
        variantName: 'Combo',
        qty,
        unitPrice,
        lineTotal,
        notes: String(raw.notes || '').trim(),
        requiresPrep: true,
        comboItems: cmb.items
      });
      continue;
    }

    const prod = prodMap.get(raw.id);
    if (!prod || prod.active === false) {
      return { ok: false, statusCode: 400, error: `Product "${raw.name || raw.id}" is unavailable.` };
    }
    let unitPrice = Number(prod.price || 0);
    let availStock = Number(prod.stock ?? 0);
    let variantName = raw.variantName ? String(raw.variantName) : '';
    if (Array.isArray(prod.variants) && prod.variants.length > 0) {
      const v = prod.variants.find(x => x.name === variantName) || prod.variants[0];
      variantName = v.name;
      unitPrice = Number(v.price ?? unitPrice);
      if (v.stock !== undefined) availStock = Number(v.stock);
    }
    if (availStock < qty) {
      return { ok: false, statusCode: 409, error: `Insufficient stock for ${prod.name}${variantName ? ' (' + variantName + ')' : ''}. Available: ${availStock}` };
    }
    const lineTotal = round2(unitPrice * qty);
    subtotal += lineTotal;
    lineItems.push({
      id: prod.id,
      isCombo: false,
      name: prod.name,
      category: prod.category,
      variantName,
      qty,
      unitPrice,
      costPrice: Number(prod.costPrice || 0),
      lineTotal,
      notes: String(raw.notes || '').trim(),
      requiresPrep: prod.requiresPrep !== false
    });
  }

  let reqDisc = Math.max(0, Math.min(100, Number(discountPct || 0)));
  if (promoCode && String(promoCode).trim().toUpperCase() === 'SNACK10' && reqDisc === 0) reqDisc = 10;
  const isCashierOnly = String(role || '').toUpperCase() === 'CASHIER' || String(role || '').toUpperCase() === 'FOOD_PROVIDER';
  const appliedDiscountPct = isCashierOnly ? Math.min(reqDisc, 10) : reqDisc;

  const discountAmount = round2((subtotal * appliedDiscountPct) / 100);
  const netSubtotal = Math.max(0, round2(subtotal - discountAmount));
  const taxCfg = boot.taxConfig;
  const cgst = round2((netSubtotal * taxCfg.cgstPct) / 100);
  const sgst = round2((netSubtotal * taxCfg.sgstPct) / 100);
  const totalPayable = round2(netSubtotal + cgst + sgst);

  return {
    ok: true,
    items: lineItems,
    subtotal: round2(subtotal),
    discountPct: appliedDiscountPct,
    discountAmount,
    netSubtotal,
    taxPct: taxCfg.fnbTaxPct,
    cgst,
    sgst,
    totalPayable
  };
}

async function checkoutFnbOrder({ companyId, branchId, body = {}, authSession }) {
  const operatorName = authSession?.name || authSession?.username || 'F&B Cashier';
  const idempotencyKey = String(body.idempotencyKey || '').trim();
  const erp = getErpRecords();

  if (idempotencyKey) {
    const dup = erp.find(r => r.type === 'fnb_transactions' && r.payload?.idempotencyKey === idempotencyKey && r.payload?.status === 'SUCCESS');
    if (dup) {
      const existingOrder = (db.getFoodOrders() || []).find(o => o.orderId === dup.payload.orderId || o.id === dup.payload.orderId);
      return { ok: true, duplicatePrevented: true, order: existingOrder || null, transaction: dup };
    }
  }

  const calc = calculateFnbCart({
    companyId,
    branchId,
    items: body.items,
    discountPct: body.discountPct,
    promoCode: body.promoCode,
    role: authSession?.role || 'MANAGER'
  });
  if (!calc.ok) return calc;
  if (!calc.items.length) return { ok: false, statusCode: 400, error: 'Cart is empty.' };

  const paymentMethod = String(body.paymentMethod || 'CASH').toUpperCase();
  const paymentRef = String(body.paymentRef || ('FNB' + Date.now().toString().slice(-8))).trim();
  const simulateFailure = Boolean(body.simulateFailure) || String(body.paymentStatus || '').toUpperCase() === 'FAILED';
  const amountReceived = Number(body.amountReceived ?? calc.totalPayable);

  if (!simulateFailure && paymentMethod === 'CASH' && amountReceived < calc.totalPayable) {
    return { ok: false, statusCode: 400, error: `Insufficient cash received. Payable: ₹${calc.totalPayable}` };
  }

  if (simulateFailure) {
    const failTx = {
      id: 'ftx_' + Date.now().toString(36),
      type: 'fnb_transactions',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: operatorName,
      createdAt: new Date().toISOString(),
      payload: {
        idempotencyKey: idempotencyKey || null,
        orderId: null,
        paymentMethod,
        paymentRef,
        amount: calc.totalPayable,
        status: 'FAILED',
        reason: body.failureReason || 'Payment declined at F&B terminal'
      }
    };
    erp.unshift(failTx);
    saveErpRecords(erp);
    await db.flushWrites();
    return { ok: false, statusCode: 402, error: 'Payment verification failed; order not placed and stock untouched.', transaction: failTx };
  }

  // Deduct finished product stock & configured recipe ingredients atomically
  const products = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const movementsToAdd = [];
  const deductProductStock = (prodId, variantName, qty) => {
    const p = products.find(x => x.id === prodId && (!companyId || x.companyId === companyId));
    if (!p) return;
    p.stock = Math.max(0, Number(p.stock || 0) - qty);
    if (Array.isArray(p.variants) && variantName) {
      const v = p.variants.find(vx => vx.name === variantName);
      if (v && v.stock !== undefined) v.stock = Math.max(0, Number(v.stock) - qty);
    }
    movementsToAdd.push({
      id: 'mov_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      type: 'fnb_stock_movements',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: operatorName,
      createdAt: new Date().toISOString(),
      payload: { targetType: 'PRODUCT', targetId: p.id, targetName: p.name, movementType: 'SALE_DEDUCTION', delta: -qty, newStock: p.stock }
    });
    // Deduct recipe ingredients
    if (Array.isArray(p.recipe)) {
      for (const rec of p.recipe) {
        if (rec.variantName && rec.variantName !== 'ALL' && rec.variantName !== variantName) continue;
        const ing = erp.find(r => r.id === rec.ingredientId && r.type === 'fnb_ingredients');
        if (ing) {
          const used = round2(Number(rec.qty || 0) * qty);
          ing.payload.stock = Math.max(0, round2(Number(ing.payload.stock || 0) - used));
          movementsToAdd.push({
            id: 'mov_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
            type: 'fnb_stock_movements',
            companyId: companyId || null,
            branchId: branchId || null,
            createdBy: operatorName,
            createdAt: new Date().toISOString(),
            payload: { targetType: 'INGREDIENT', targetId: ing.id, targetName: ing.payload.name, movementType: 'RECIPE_DEDUCTION', delta: -used, newStock: ing.payload.stock }
          });
        }
      }
    }
  };

  for (const li of calc.items) {
    if (li.isCombo && Array.isArray(li.comboItems)) {
      for (const ci of li.comboItems) {
        deductProductStock(ci.productId, ci.variantName, Number(ci.qty || 1) * li.qty);
      }
    } else {
      deductProductStock(li.id, li.variantName, li.qty);
    }
  }
  db.saveFoodProducts(products);

  const hasPrepItems = calc.items.some(i => i.requiresPrep !== false);
  const orderId = 'FNB-' + Date.now().toString().slice(-7);
  const kotId = 'KOT-' + Math.floor(100 + Math.random() * 900);
  const pickupCode = String(Math.floor(1000 + Math.random() * 9000));
  const now = new Date().toISOString();

  const newOrder = {
    id: orderId,
    orderId,
    kotId,
    pickupCode,
    companyId: companyId || null,
    branchId: branchId || null,
    customerName: String(body.customerName || 'Counter Guest').trim(),
    seatLabel: String(body.seatLabel || body.orderMode || 'Counter Pickup').trim(),
    counterName: String(body.counterName || 'F&B Counter #01').trim(),
    cashierName: operatorName,
    items: calc.items,
    orderNotes: String(body.orderNotes || '').trim(),
    subtotal: calc.netSubtotal,
    discountAmount: calc.discountAmount,
    cgst: calc.cgst,
    sgst: calc.sgst,
    totalAmount: calc.totalPayable,
    paymentMethod,
    paymentRef,
    paymentStatus: 'PAID',
    kdsStatus: hasPrepItems ? 'NEW' : 'READY',
    status: 'CONFIRMED',
    amountReceived: round2(amountReceived),
    changeDue: paymentMethod === 'CASH' ? round2(Math.max(0, amountReceived - calc.totalPayable)) : 0,
    createdAt: now
  };

  const orders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  orders.unshift(newOrder);
  db.saveFoodOrders(orders);

  const txRecord = {
    id: 'ftx_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
    type: 'fnb_transactions',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: operatorName,
    createdAt: now,
    payload: {
      idempotencyKey: idempotencyKey || null,
      orderId,
      kotId,
      paymentMethod,
      paymentRef,
      amount: calc.totalPayable,
      status: 'SUCCESS'
    }
  };
  erp.unshift(txRecord, ...movementsToAdd);
  saveErpRecords(erp);
  await db.flushWrites();

  supportRbacService.recordAuditLog({
    actorName: operatorName,
    action: 'FNB_ORDER_CONFIRMED',
    targetResource: orderId,
    details: { totalAmount: calc.totalPayable, paymentMethod, itemCount: calc.items.length }
  });

  return { ok: true, order: newOrder, transaction: txRecord };
}

async function updateKitchenStatus({ companyId, branchId, orderId, nextStatus, actor }) {
  if (!companyId) return { ok: false, statusCode: 403, error: 'Tenant company context is required.' };
  const allowed = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'];
  const statusUpper = String(nextStatus || '').toUpperCase();
  if (!allowed.includes(statusUpper)) {
    return { ok: false, statusCode: 400, error: 'Invalid kitchen status.' };
  }
  const orders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  const anyIdx = orders.findIndex(o => o.orderId === orderId || o.id === orderId);
  if (anyIdx === -1) return { ok: false, statusCode: 404, error: 'Order not found.' };
  if (!belongsToTenant(orders[anyIdx], companyId, branchId)) {
    return { ok: false, statusCode: 403, error: 'Forbidden: Cross-tenant order update denied.' };
  }
  const idx = anyIdx;
  orders[idx].kdsStatus = statusUpper;
  orders[idx].kdsUpdatedAt = new Date().toISOString();
  if (statusUpper === 'SERVED') orders[idx].deliveredAt = new Date().toISOString();
  db.saveFoodOrders(orders);
  await db.flushWrites();
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Kitchen Staff',
    action: 'FNB_KDS_STATUS_UPDATED',
    targetResource: orderId,
    details: { kdsStatus: statusUpper }
  });
  return { ok: true, order: orders[idx] };
}

async function refundFnbOrder({ companyId, branchId, orderId, refundAmount, reason, actor }) {
  if (!companyId) return { ok: false, statusCode: 403, error: 'Tenant company context is required.' };
  const orders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  const anyIdx = orders.findIndex(o => o.orderId === orderId || o.id === orderId);
  if (anyIdx === -1) return { ok: false, statusCode: 404, error: 'Order not found.' };
  if (!belongsToTenant(orders[anyIdx], companyId, branchId)) {
    return { ok: false, statusCode: 403, error: 'Forbidden: Cross-tenant refund denied.' };
  }
  const idx = anyIdx;
  const order = orders[idx];
  if (String(order.status || '').toUpperCase() === 'REFUNDED') {
    return { ok: false, statusCode: 400, error: 'Order is already refunded.' };
  }
  const maxAmt = Number(order.totalAmount || 0);
  const amt = refundAmount !== undefined ? Math.min(maxAmt, Math.max(0, Number(refundAmount))) : maxAmt;
  const actorName = actor?.name || actor?.username || 'Manager';
  // Policy: prepared/served/consumed food is NOT automatically restored to stock
  order.status = amt < maxAmt ? 'PARTIAL_REFUND' : 'REFUNDED';
  order.refundAmount = round2(amt);
  order.refundReason = String(reason || 'Counter Refund').trim();
  order.refundedBy = actorName;
  order.refundedAt = new Date().toISOString();
  if (order.kdsStatus === 'NEW') order.kdsStatus = 'CANCELLED';

  db.saveFoodOrders(orders);
  const erp = getErpRecords();
  erp.unshift({
    id: 'ftx_ref_' + Date.now().toString(36),
    type: 'fnb_transactions',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    payload: { orderId: order.orderId, paymentMethod: order.paymentMethod || 'CASH', paymentRef: 'REF-' + Date.now().toString().slice(-6), amount: -round2(amt), status: 'REFUNDED', reason: order.refundReason }
  });
  saveErpRecords(erp);
  await db.flushWrites();

  supportRbacService.recordAuditLog({
    actorName,
    action: 'FNB_ORDER_REFUNDED',
    targetResource: order.orderId,
    details: { refundAmount: order.refundAmount, reason: order.refundReason, stockRestored: false }
  });
  return { ok: true, order };
}

async function saveIngredient({ companyId, branchId, body = {}, actor }) {
  const name = String(body.name || '').trim();
  if (!name) return { ok: false, statusCode: 400, error: 'Ingredient name is required.' };
  const erp = getErpRecords();
  const payload = {
    name,
    unit: String(body.unit || 'g').trim(),
    stock: Math.max(0, Number(body.stock || 0)),
    reorderLevel: Math.max(0, Number(body.reorderLevel || 500)),
    costPerUnit: Math.max(0, Number(body.costPerUnit || 0))
  };
  let saved;
  if (body.id) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'fnb_ingredients');
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Ingredient not found.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    saved = erp[idx];
  } else {
    saved = {
      id: 'ing_' + Date.now().toString(36),
      type: 'fnb_ingredients',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actor?.name || 'Manager',
      createdAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  saveErpRecords(erp);
  await db.flushWrites();
  return { ok: true, ingredient: { id: saved.id, ...saved.payload } };
}

async function adjustInventory({ companyId, branchId, targetType, targetId, delta, movementType, notes, actor }) {
  const d = Number(delta || 0);
  const erp = getErpRecords();
  const actorName = actor?.name || actor?.username || 'Manager';
  let targetName = targetId;
  let newStock = 0;

  if (targetType === 'INGREDIENT') {
    const ing = erp.find(r => r.id === targetId && r.type === 'fnb_ingredients');
    if (!ing) return { ok: false, statusCode: 404, error: 'Ingredient not found.' };
    ing.payload.stock = Math.max(0, round2(Number(ing.payload.stock || 0) + d));
    targetName = ing.payload.name;
    newStock = ing.payload.stock;
  } else {
    const products = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
    const prod = products.find(p => p.id === targetId && (!companyId || p.companyId === companyId));
    if (!prod) return { ok: false, statusCode: 404, error: 'Product not found.' };
    prod.stock = Math.max(0, Number(prod.stock || 0) + d);
    targetName = prod.name;
    newStock = prod.stock;
    db.saveFoodProducts(products);
  }

  erp.unshift({
    id: 'mov_' + Date.now().toString(36),
    type: 'fnb_stock_movements',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    payload: { targetType, targetId, targetName, movementType: String(movementType || 'ADJUSTMENT'), delta: d, newStock, notes: String(notes || '').trim() }
  });
  saveErpRecords(erp);
  await db.flushWrites();
  return { ok: true, newStock };
}

async function openFnbShift({ companyId, branchId, counterName, openingCash, actor }) {
  const erp = getErpRecords();
  const existing = erp.find(r => r.type === 'fnb_shifts' && belongsToTenant(r, companyId, branchId) && r.payload?.status === 'OPEN');
  if (existing) return { ok: false, statusCode: 400, error: 'An F&B shift is already open.', shift: existing };
  const actorName = actor?.name || actor?.username || 'F&B Cashier';
  const shift = {
    id: 'fsh_' + Date.now().toString(36),
    type: 'fnb_shifts',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    payload: { cashier: actorName, counterName: String(counterName || 'F&B Counter #01').trim(), openingCash: round2(openingCash || 0), startTime: new Date().toISOString(), status: 'OPEN' }
  };
  erp.unshift(shift);
  saveErpRecords(erp);
  await db.flushWrites();
  return { ok: true, shift };
}

async function closeFnbShift({ companyId, branchId, shiftId, actualCash, handoverTo, notes, managerApproval, actor }) {
  const erp = getErpRecords();
  const idx = erp.findIndex(r => r.id === shiftId && r.type === 'fnb_shifts');
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Open F&B shift not found.' };
  const shift = erp[idx];
  const startMs = new Date(shift.payload?.startTime || shift.createdAt).getTime();
  const orders = (db.getFoodOrders ? (db.getFoodOrders() || []) : []).filter(o => belongsToTenant(o, companyId, branchId));

  let cashSales = 0; let upiSales = 0; let cardSales = 0; let refunds = 0;
  for (const o of orders) {
    if (new Date(o.createdAt || 0).getTime() < startMs) continue;
    const amt = Number(o.totalAmount || 0);
    if (o.status === 'REFUNDED' || o.status === 'PARTIAL_REFUND') refunds += Number(o.refundAmount || amt);
    if (o.status === 'REFUNDED') continue;
    const pm = String(o.paymentMethod || 'CASH').toUpperCase();
    if (pm.includes('UPI')) upiSales += amt;
    else if (pm.includes('CARD')) cardSales += amt;
    else cashSales += amt;
  }
  const openingCash = Number(shift.payload?.openingCash || 0);
  const expectedCash = round2(openingCash + cashSales - refunds);
  const actual = round2(actualCash || 0);
  const variance = round2(actual - expectedCash);
  const actorName = actor?.name || actor?.username || 'F&B Cashier';

  shift.payload = {
    ...shift.payload,
    status: 'CLOSED',
    endTime: new Date().toISOString(),
    cashSales: round2(cashSales),
    upiSales: round2(upiSales),
    cardSales: round2(cardSales),
    totalSales: round2(cashSales + upiSales + cardSales),
    refunds: round2(refunds),
    expectedCash,
    actualCash: actual,
    variance,
    handoverTo: String(handoverTo || '').trim(),
    notes: String(notes || '').trim(),
    managerApproval: Boolean(managerApproval),
    closedBy: actorName
  };
  saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: 'FNB_SHIFT_CLOSED', targetResource: shift.id, details: { expectedCash, actualCash: actual, variance } });
  return { ok: true, shift };
}

async function archiveOrDeleteProduct({ companyId, id, actor }) {
  if (!companyId) return { ok: false, statusCode: 403, error: 'Tenant company context is required.' };
  const cleanId = String(id || '').trim();
  if (!cleanId) return { ok: false, statusCode: 400, error: 'Product id is required.' };
  const all = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const anyIdx = all.findIndex(p => p.id === cleanId);
  if (anyIdx === -1) return { ok: false, statusCode: 404, error: 'Product not found.' };
  if (all[anyIdx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: Cross-tenant product deletion denied.' };
  }
  const idx = anyIdx;
  all[idx] = {
    ...all[idx],
    active: false,
    available: false,
    archived: true,
    archivedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.saveFoodProducts(all);
  await db.flushWrites();
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Manager',
    action: 'FNB_PRODUCT_ARCHIVED',
    targetResource: cleanId,
    details: { name: all[idx].name, companyId }
  });
  return { ok: true, item: all[idx] };
}

function getTenantMenu({ companyId = null, branchId = null } = {}) {
  if (!companyId) {
    return { ok: true, companyId: null, branchId: branchId || null, products: [], combos: [] };
  }
  const allProducts = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const filtered = allProducts.filter(p => {
    if (!p || p.companyId !== companyId) return false;
    if (p.archived === true || p.active === false || p.available === false) return false;
    if (branchId) {
      const bIds = Array.isArray(p.branchIds) ? p.branchIds : [];
      if (bIds.length > 0 && !bIds.includes(branchId)) return false;
      if (bIds.length === 0 && p.branchId && p.branchId !== branchId) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
    const da = Number(a.displayOrder ?? 0);
    const dbOrd = Number(b.displayOrder ?? 0);
    if (da !== dbOrd) return da - dbOrd;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  const products = filtered.map(p => ({
    id: p.id,
    companyId: p.companyId || null,
    branchId: p.branchId || null,
    branchIds: Array.isArray(p.branchIds) ? p.branchIds : [],
    name: p.name,
    sku: p.sku || '',
    description: p.description || '',
    category: p.category || 'Snacks',
    price: Number(p.price || 0),
    taxPct: Number(p.taxPct ?? 5),
    stock: Number(p.stock ?? 0),
    available: Number(p.stock ?? 0) > 0 && p.active !== false && p.available !== false,
    featured: Boolean(p.featured),
    displayOrder: Number(p.displayOrder ?? 0),
    variants: Array.isArray(p.variants) ? p.variants : [],
    image: p.image || p.image_url || ''
  }));

  const erp = getErpRecords();
  const combos = companyId
    ? erp
        .filter(r => r.module === 'FNB' && r.type === 'COMBO' && belongsToTenant(r, companyId, branchId) && r.payload?.active !== false)
        .map(r => ({ id: r.id, ...r.payload }))
    : [];

  return { ok: true, companyId: companyId || null, branchId: branchId || null, products, combos };
}

module.exports = {
  getFnbBootstrap,
  saveCategory,
  deleteCategory,
  saveProduct,
  archiveOrDeleteProduct,
  getTenantMenu,
  saveCombo,
  calculateFnbCart,
  checkoutFnbOrder,
  updateKitchenStatus,
  refundFnbOrder,
  saveIngredient,
  adjustInventory,
  openFnbShift,
  closeFnbShift
};
