/* ============================================================
 * app-calc.js - Change / Upsell / Return refund calculators
 *
 * Mirrors the "TEST 2.0" tab of the product price sheet exactly:
 *
 *   CHANGE MAIN ITEM   item refund = originalPrice - newPrice + newPrice*tax
 *                      shipping part = sfDeduction + sfDeduction*tax
 *                      total refund  = SUM(item refunds) + shipping part
 *                      new order     = orderTotal - total refund
 *
 *   UPSELL REFUND      refund = price + price*tax
 *                      total  = SUM(refunds); new order = orderTotal - total
 *
 *   RETURN REFUND      cost = price + price*tax  (per deducted item)
 *                      shipping = fee + fee*tax
 *                      total refund = orderTotal - (SUM(costs) + shipping + restocking)
 *
 *   ORDER TOTAL        total = SUM(costs) + shipping(with tax)
 *
 * Prices / lists are baked hourly from ProductList (DATA.calcProducts) so the
 * page never calls Google and always matches the sheet prices.
 * ============================================================ */

var CALC_TAB = 'change';
var CALC_ROWS = { change: [{}], upsell: [{}], ret: [{}], order: [{}] };
var CALC_VALS = {
  change: { tax: '', sf: '', orderTotal: '' },
  upsell: { tax: '', orderTotal: '' },
  ret:    { tax: '', orderTotal: '', shipping: '', restock: '' },
  order:  { tax: '', shipping: '' }
};
var CALC_DEFAULTS = {
  change: { tax: '', sf: '', orderTotal: '' },
  upsell: { tax: '', orderTotal: '' },
  ret:    { tax: '', orderTotal: '', shipping: '', restock: '' },
  order:  { tax: '', shipping: '' }
};

/* ---------- helpers ---------- */
function calcEl(tag, cls, txt) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined && txt !== null) e.textContent = txt;
  return e;
}
function calcNum(v) {
  if (v === '' || v === null || v === undefined) return 0;
  var n = Number(String(v).replace(/[$,%\s]/g, ''));
  return isFinite(n) ? n : 0;
}
function calcMoney(n) {
  if (n === null || n === undefined || !isFinite(n)) return '\u2014';
  var neg = n < 0;
  return (neg ? '-\u0024' : '\u0024') + Math.abs(n).toFixed(2);
}
function calcSet(id, txt) {
  var e = document.getElementById(id);
  if (e) e.textContent = txt;
}
function calcProducts(kind) {
  return ((DATA && DATA.calcProducts) || []).filter(function (p) { return p.list === kind; });
}
function calcFind(kind, name) {
  var arr = (DATA && DATA.calcProducts) || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].list === kind && arr[i].name === name) return arr[i];
  }
  return null;
}
function calcPrice(kind, name) {
  var p = calcFind(kind, name);
  return p ? Number(p.price) : null;
}
function calcRestockPrice(label) {
  var arr = (DATA && DATA.calcRefs && DATA.calcRefs.restocking) || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].label === label) return Number(arr[i].price);
  }
  return 0;
}

/* ---------- row rendering ---------- */
function calcFillSelect(sel, kind, selected) {
  var blank = new Option('\u2014 select item \u2014', '');
  sel.appendChild(blank);
  calcProducts(kind).forEach(function (p) {
    var o = new Option(p.name + '  (' + calcMoney(p.price) + ')', p.name);
    if (p.name === selected) o.selected = true;
    sel.appendChild(o);
  });
}

function calcRowEl(opts) {
  // opts: {index, kind, twoFields:boolean, row:{orig,item}}
  var row = calcEl('div', 'calc-row' + (opts.twoFields ? '' : ' wide'));
  row.setAttribute('data-row', opts.index);

  if (!opts.twoFields) {
    var l1 = calcEl('label', 'calc-f');
    l1.appendChild(calcEl('span', null, 'Item original price'));
    var inp = document.createElement('input');
    inp.type = 'number';
    inp.step = '0.01';
    inp.min = '0';
    inp.placeholder = '0.00';
    inp.setAttribute('data-k', 'orig');
    inp.value = opts.row.orig || '';
    l1.appendChild(inp);
    row.appendChild(l1);
  }

  var l2 = calcEl('label', 'calc-f');
  l2.appendChild(calcEl('span', null, opts.twoFields ? 'Item' : 'Requested item'));
  var sel = document.createElement('select');
  sel.setAttribute('data-k', 'item');
  calcFillSelect(sel, opts.kind, opts.row.item || '');
  l2.appendChild(sel);
  row.appendChild(l2);

  var del = calcEl('button', 'calc-x', '\u00d7');
  del.type = 'button';
  del.setAttribute('data-del', opts.index);
  del.title = 'Remove this item';
  row.appendChild(del);

  return row;
}

function calcRenderRows(containerId, opts) {
  var box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = '';
  var rows = CALC_ROWS[CALC_TAB];
  rows.forEach(function (r, i) {
    box.appendChild(calcRowEl({ index: i, kind: opts.kind, twoFields: opts.twoFields, row: r }));
  });
}

function calcAddBtn(id) {
  var b = calcEl('button', 'calc-add', '\u002b Add another item');
  b.type = 'button';
  b.setAttribute('data-add', '1');
  b.id = id;
  return b;
}

function calcResetBtn() {
  var b = calcEl('button', 'calc-reset', 'Reset');
  b.type = 'button';
  b.setAttribute('data-reset', '1');
  return b;
}

/* ---------- tab bodies ---------- */
function calcBodyChange() {
  var wrap = calcEl('div', 'calc-grid');

  var left = calcEl('div', 'calc-form');
  left.appendChild(calcEl('div', 'sec-head', 'Items being changed'));
  var rows = calcEl('div', null);
  rows.id = 'calcRows';
  left.appendChild(rows);
  left.appendChild(calcAddBtn('calcAdd'));

  var extra = calcEl('div', 'calc-extra');
  extra.appendChild(calcEl('div', 'sec-head', 'Order details'));

  var sf = calcEl('label', 'calc-f');
  sf.appendChild(calcEl('span', null, 'Shipping deduction (SF)'));
  var sfSel = document.createElement('select');
  sfSel.id = 'calcSf';
  var sfOpts = (DATA && DATA.calcRefs && DATA.calcRefs.shippingDeductions) || [0, 2, 4, 6, 8];
  sfOpts.forEach(function (v) {
    var o = new Option(calcMoney(v), String(v));
    if (String(CALC_VALS.change.sf) === String(v)) o.selected = true;
    sfSel.appendChild(o);
  });
  sf.appendChild(sfSel);
  extra.appendChild(sf);

  var tax = calcEl('label', 'calc-f');
  tax.appendChild(calcEl('span', null, 'Order sales tax (%)'));
  var taxIn = document.createElement('input');
  taxIn.type = 'number'; taxIn.step = '0.01'; taxIn.id = 'calcTax';
  taxIn.placeholder = 'e.g. 6.62';
  taxIn.value = CALC_VALS.change.tax;
  tax.appendChild(taxIn);
  extra.appendChild(tax);

  var ot = calcEl('label', 'calc-f');
  ot.appendChild(calcEl('span', null, 'Order total'));
  var otIn = document.createElement('input');
  otIn.type = 'number'; otIn.step = '0.01'; otIn.id = 'calcOrderTotal';
  otIn.placeholder = '0.00';
  otIn.value = CALC_VALS.change.orderTotal;
  ot.appendChild(otIn);
  extra.appendChild(ot);
  left.appendChild(extra);

  wrap.appendChild(left);

  var sum = calcEl('div', 'calc-sum');
  var hero = calcEl('div', 'calc-hero');
  hero.appendChild(calcEl('div', 'lbl', 'Total refund'));
  var v = calcEl('div', 'val', calcMoney(0)); v.id = 'calcTotal';
  hero.appendChild(v);
  hero.appendChild(calcEl('div', 'sub', 'Refund owed to the customer'));
  sum.appendChild(hero);

  var lines = calcEl('div', 'calc-lines');
  lines.innerHTML =
    '<div class="calc-line"><span>New order total</span><b id="calcNewTotal">&mdash;</b></div>' +
    '<div class="calc-line"><span>Shipping deduction</span><b id="calcSfLine">&mdash;</b></div>';
  sum.appendChild(lines);
  sum.appendChild(calcResetBtn());
  wrap.appendChild(sum);

  return wrap;
}

function calcBodyUpsell() {
  var wrap = calcEl('div', 'calc-grid');
  var left = calcEl('div', 'calc-form');
  left.appendChild(calcEl('div', 'sec-head', 'Upsell items to cancel'));
  var rows = calcEl('div', null); rows.id = 'calcRows';
  left.appendChild(rows);
  left.appendChild(calcAddBtn('calcAdd'));

  var extra = calcEl('div', 'calc-extra');
  extra.appendChild(calcEl('div', 'sec-head', 'Order details'));

  var tax = calcEl('label', 'calc-f');
  tax.appendChild(calcEl('span', null, 'Order sales tax (%)'));
  var taxIn = document.createElement('input');
  taxIn.type = 'number'; taxIn.step = '0.01'; taxIn.id = 'calcTax';
  taxIn.placeholder = 'e.g. 6.62'; taxIn.value = CALC_VALS.upsell.tax;
  tax.appendChild(taxIn); extra.appendChild(tax);

  var ot = calcEl('label', 'calc-f');
  ot.appendChild(calcEl('span', null, 'Order total'));
  var otIn = document.createElement('input');
  otIn.type = 'number'; otIn.step = '0.01'; otIn.id = 'calcOrderTotal';
  otIn.placeholder = '0.00'; otIn.value = CALC_VALS.upsell.orderTotal;
  ot.appendChild(otIn); extra.appendChild(ot);
  left.appendChild(extra);
  wrap.appendChild(left);

  var sum = calcEl('div', 'calc-sum');
  var hero = calcEl('div', 'calc-hero');
  hero.appendChild(calcEl('div', 'lbl', 'Total refund'));
  var v = calcEl('div', 'val', calcMoney(0)); v.id = 'calcTotal';
  hero.appendChild(v);
  hero.appendChild(calcEl('div', 'sub', 'Refund for the cancelled upsells'));
  sum.appendChild(hero);
  var lines = calcEl('div', 'calc-lines');
  lines.innerHTML = '<div class="calc-line"><span>New order total</span><b id="calcNewTotal">&mdash;</b></div>';
  sum.appendChild(lines);
  sum.appendChild(calcResetBtn());
  wrap.appendChild(sum);
  return wrap;
}

function calcBodyReturn() {
  var wrap = calcEl('div', 'calc-grid');
  var left = calcEl('div', 'calc-form');
  left.appendChild(calcEl('div', 'sec-head', 'Items to deduct from the refund'));
  var rows = calcEl('div', null); rows.id = 'calcRows';
  left.appendChild(rows);
  left.appendChild(calcAddBtn('calcAdd'));

  var extra = calcEl('div', 'calc-extra');
  extra.appendChild(calcEl('div', 'sec-head', 'Order details'));

  var ot = calcEl('label', 'calc-f');
  ot.appendChild(calcEl('span', null, 'Order total'));
  var otIn = document.createElement('input');
  otIn.type = 'number'; otIn.step = '0.01'; otIn.id = 'calcOrderTotal';
  otIn.placeholder = '0.00'; otIn.value = CALC_VALS.ret.orderTotal;
  ot.appendChild(otIn); extra.appendChild(ot);

  var ship = calcEl('label', 'calc-f');
  ship.appendChild(calcEl('span', null, 'Shipping fee'));
  var shipSel = document.createElement('select');
  shipSel.id = 'calcShip';
  var fees = (DATA && DATA.calcRefs && DATA.calcRefs.shippingFees) || [];
  shipSel.appendChild(new Option('\u2014 none \u2014', '0'));
  fees.forEach(function (f) {
    var o = new Option(calcMoney(f), String(f));
    if (String(CALC_VALS.ret.shipping) === String(f)) o.selected = true;
    shipSel.appendChild(o);
  });
  ship.appendChild(shipSel); extra.appendChild(ship);

  var rest = calcEl('label', 'calc-f');
  rest.appendChild(calcEl('span', null, 'Restocking'));
  var restSel = document.createElement('select');
  restSel.id = 'calcRestock';
  var ropts = (DATA && DATA.calcRefs && DATA.calcRefs.restocking) || [];
  if (!CALC_VALS.ret.restock) {
    var preferred = ropts.filter(function (r) { return r.label === 'Restocking Charged'; })[0] || ropts[0];
    CALC_VALS.ret.restock = preferred ? preferred.label : '';
  }
  var defRest = CALC_VALS.ret.restock;
  ropts.forEach(function (r) {
    var o = new Option(r.label + '  (' + calcMoney(r.price) + ')', r.label);
    if (r.label === defRest) o.selected = true;
    restSel.appendChild(o);
  });
  rest.appendChild(restSel); extra.appendChild(rest);

  var tax = calcEl('label', 'calc-f');
  tax.appendChild(calcEl('span', null, 'Order sales tax (%)'));
  var taxIn = document.createElement('input');
  taxIn.type = 'number'; taxIn.step = '0.01'; taxIn.id = 'calcTax';
  taxIn.placeholder = 'e.g. 6.62'; taxIn.value = CALC_VALS.ret.tax;
  tax.appendChild(taxIn); extra.appendChild(tax);
  left.appendChild(extra);
  wrap.appendChild(left);

  var sum = calcEl('div', 'calc-sum');
  var hero = calcEl('div', 'calc-hero');
  hero.appendChild(calcEl('div', 'lbl', 'Total refund'));
  var v = calcEl('div', 'val', calcMoney(0)); v.id = 'calcTotal';
  hero.appendChild(v);
  hero.appendChild(calcEl('div', 'sub', 'Order total minus deducted items'));
  sum.appendChild(hero);
  var lines = calcEl('div', 'calc-lines');
  lines.innerHTML =
    '<div class="calc-line"><span>Items deducted</span><b id="calcItemsLine">&mdash;</b></div>' +
    '<div class="calc-line"><span>Shipping fee</span><b id="calcShipLine">&mdash;</b></div>' +
    '<div class="calc-line"><span>Restocking</span><b id="calcRestockLine">&mdash;</b></div>';
  sum.appendChild(lines);
  sum.appendChild(calcResetBtn());
  wrap.appendChild(sum);
  return wrap;
}

function calcBodyOrder() {
  var wrap = calcEl('div', 'calc-grid');
  var left = calcEl('div', 'calc-form');
  left.appendChild(calcEl('div', 'sec-head', 'Items on the order'));
  var rows = calcEl('div', null); rows.id = 'calcRows';
  left.appendChild(rows);
  left.appendChild(calcAddBtn('calcAdd'));

  var extra = calcEl('div', 'calc-extra');
  extra.appendChild(calcEl('div', 'sec-head', 'Order details'));

  var ship = calcEl('label', 'calc-f');
  ship.appendChild(calcEl('span', null, 'Shipping fee'));
  var shipSel = document.createElement('select');
  shipSel.id = 'calcShip';
  var fees = (DATA && DATA.calcRefs && DATA.calcRefs.shippingFees) || [];
  shipSel.appendChild(new Option('\u2014 none \u2014', '0'));
  fees.forEach(function (f) {
    var o = new Option(calcMoney(f), String(f));
    if (String(CALC_VALS.order.shipping) === String(f)) o.selected = true;
    shipSel.appendChild(o);
  });
  ship.appendChild(shipSel); extra.appendChild(ship);

  var tax = calcEl('label', 'calc-f');
  tax.appendChild(calcEl('span', null, 'Order sales tax (%)'));
  var taxIn = document.createElement('input');
  taxIn.type = 'number'; taxIn.step = '0.01'; taxIn.id = 'calcTax';
  taxIn.placeholder = 'e.g. 7'; taxIn.value = CALC_VALS.order.tax;
  tax.appendChild(taxIn); extra.appendChild(tax);
  left.appendChild(extra);
  wrap.appendChild(left);

  var sum = calcEl('div', 'calc-sum');
  var hero = calcEl('div', 'calc-hero');
  hero.appendChild(calcEl('div', 'lbl', 'Order total'));
  var v = calcEl('div', 'val', calcMoney(0)); v.id = 'calcTotal';
  hero.appendChild(v);
  hero.appendChild(calcEl('div', 'sub', 'Items plus shipping and tax'));
  sum.appendChild(hero);
  var lines = calcEl('div', 'calc-lines');
  lines.innerHTML =
    '<div class="calc-line"><span>Items</span><b id="calcItemsLine">&mdash;</b></div>' +
    '<div class="calc-line"><span>Shipping</span><b id="calcShipLine">&mdash;</b></div>';
  sum.appendChild(lines);
  sum.appendChild(calcResetBtn());
  wrap.appendChild(sum);
  return wrap;
}

/* ---------- render ---------- */
function renderCalc() {
  var pane = document.getElementById('calcPane');
  if (!pane) return;
  if (!DATA) return;

  // Only build when the tab or the data actually changed - keeps typed values
  // alive while the user is editing.
  var sig = CALC_TAB + '|' + (DATA.lastUpdated || '');
  if (pane.getAttribute('data-sig') === sig) return;
  pane.setAttribute('data-sig', sig);

  pane.innerHTML = '';
  if (CALC_TAB === 'change')      pane.appendChild(calcBodyChange());
  else if (CALC_TAB === 'upsell') pane.appendChild(calcBodyUpsell());
  else if (CALC_TAB === 'ret')    pane.appendChild(calcBodyReturn());
  else                            pane.appendChild(calcBodyOrder());

  var kindMap = { change: 'main', upsell: 'upsell', ret: 'return', order: 'return' };
  var two = CALC_TAB !== 'change';
  calcRenderRows('calcRows', { kind: kindMap[CALC_TAB], twoFields: two });

  document.querySelectorAll('.calc-tab').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-calc') === CALC_TAB);
  });

  var n = calcProducts(kindMap[CALC_TAB]).length;
  var sync = document.getElementById('calcSync');
  if (sync) sync.textContent = n + ' items priced from ProductList \u00b7 synced hourly';

  calcRecompute();
  calcBind(pane);
  calcBindTabs();
}

/* Tabs live outside #calcPane, so they get their own delegated listener. */
function calcBindTabs() {
  document.querySelectorAll('.calc-tab').forEach(function (b) {
    if (b.getAttribute('data-bound')) return;
    b.setAttribute('data-bound', '1');
    b.addEventListener('click', function () {
      CALC_TAB = b.getAttribute('data-calc');
      var pane = document.getElementById('calcPane');
      if (pane) pane.setAttribute('data-sig', '');
      renderCalc();
    });
  });
}

function calcCount(tab) { return CALC_ROWS[tab].length; }

/* ---------- maths ---------- */
function calcRecompute() {
  var tax = calcNum(CALC_VALS[CALC_TAB].tax) / 100;
  var total = 0, items = 0, shipCost = 0, restock = 0;

  if (CALC_TAB === 'change') {
    var v = CALC_VALS.change;
    CALC_ROWS.change.forEach(function (r) {
      var p = calcPrice('main', r.item);
      if (p === null) return;
      total += calcNum(r.orig) - p + p * tax;
    });
    var sf = calcNum(v.sf);
    var sfPart = sf + sf * tax;
    total += sfPart;
    calcSet('calcTotal', calcMoney(total));
    calcSet('calcNewTotal', calcMoney(calcNum(v.orderTotal) - total));
    calcSet('calcSfLine', calcMoney(sfPart));
    return;
  }

  if (CALC_TAB === 'upsell') {
    var vu = CALC_VALS.upsell;
    CALC_ROWS.upsell.forEach(function (r) {
      var p = calcPrice('upsell', r.item);
      if (p === null) return;
      total += p + p * tax;
    });
    calcSet('calcTotal', calcMoney(total));
    calcSet('calcNewTotal', calcMoney(calcNum(vu.orderTotal) - total));
    return;
  }

  if (CALC_TAB === 'ret') {
    var vr = CALC_VALS.ret;
    CALC_ROWS.ret.forEach(function (r) {
      var p = calcPrice('return', r.item);
      if (p === null) return;
      items += p + p * tax;
    });
    var fee = calcNum(vr.shipping);
    shipCost = fee + fee * tax;
    restock = calcRestockPrice(vr.restock);
    total = calcNum(vr.orderTotal) - (items + shipCost + restock);
    calcSet('calcTotal', calcMoney(total));
    calcSet('calcItemsLine', calcMoney(items));
    calcSet('calcShipLine', calcMoney(shipCost));
    calcSet('calcRestockLine', calcMoney(restock));
    return;
  }

  // order total
  var vo = CALC_VALS.order;
  CALC_ROWS.order.forEach(function (r) {
    var p = calcPrice('return', r.item);
    if (p === null) return;
    items += p + p * tax;
  });
  var f2 = calcNum(vo.shipping);
  shipCost = f2 + f2 * tax;
  total = items + shipCost;
  calcSet('calcTotal', calcMoney(total));
  calcSet('calcItemsLine', calcMoney(items));
  calcSet('calcShipLine', calcMoney(shipCost));
}

/* ---------- events ---------- */
function calcBind(pane) {
  if (pane.getAttribute('data-bound')) return;
  pane.setAttribute('data-bound', '1');

  pane.addEventListener('click', function (e) {
    var t = e.target;
    if (!t) return;
    var tabBtn = t.closest ? t.closest('.calc-tab') : null;
    if (tabBtn && pane.contains(tabBtn)) {
      CALC_TAB = tabBtn.getAttribute('data-calc');
      // force a rebuild even though lastUpdated did not change
      pane.setAttribute('data-sig', '');
      renderCalc();
      return;
    }
    if (t.getAttribute && t.getAttribute('data-add')) {
      CALC_ROWS[CALC_TAB].push({});
      pane.setAttribute('data-sig', '');
      renderCalc();
      return;
    }
    if (t.getAttribute && t.getAttribute('data-del') !== null && t.getAttribute('data-del') !== undefined) {
      var i = Number(t.getAttribute('data-del'));
      if (CALC_ROWS[CALC_TAB].length > 1) CALC_ROWS[CALC_TAB].splice(i, 1);
      else CALC_ROWS[CALC_TAB] = [{}];
      pane.setAttribute('data-sig', '');
      renderCalc();
      return;
    }
    if (t.getAttribute && t.getAttribute('data-reset')) {
      CALC_VALS[CALC_TAB] = Object.assign({}, CALC_DEFAULTS[CALC_TAB]);
      CALC_ROWS[CALC_TAB] = [{}];
      pane.setAttribute('data-sig', '');
      renderCalc();
    }
  });

  var onChange = function (e) {
    var t = e.target;
    if (!t) return;
    var rowEl = t.closest ? t.closest('.calc-row') : null;
    if (rowEl && t.getAttribute('data-k')) {
      var idx = Number(rowEl.getAttribute('data-row'));
      var k = t.getAttribute('data-k');
      if (CALC_ROWS[CALC_TAB][idx]) CALC_ROWS[CALC_TAB][idx][k] = t.value;
    } else if (t.id === 'calcTax') {
      CALC_VALS[CALC_TAB].tax = t.value;
    } else if (t.id === 'calcSf') {
      CALC_VALS.change.sf = t.value;
    } else if (t.id === 'calcOrderTotal') {
      CALC_VALS[CALC_TAB].orderTotal = t.value;
    } else if (t.id === 'calcShip') {
      CALC_VALS[CALC_TAB].shipping = t.value;
    } else if (t.id === 'calcRestock') {
      CALC_VALS.ret.restock = t.value;
    }
    calcRecompute();
  };
  pane.addEventListener('input', onChange);
  pane.addEventListener('change', onChange);
}
