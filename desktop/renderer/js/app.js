/* ERPNOW Desktop — renderer UI.
   Shell, login card, tables and KPI markup follow the CIDG build (same classes,
   same CSS files, same icon set). Data, identity and sync come from this app. */
(function () {
  const CFG = window.ERPNOW_CONFIG, ID = window.ERPNOW_IDENTITY, Store = window.ERPNOW_STORE, Sync = window.ERPNOW_SYNC;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
  const num = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number(n) || 0);
  const d2 = s => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—');
  const today = () => new Date().toISOString().slice(0, 10);
  const ico = (n, s) => (window.icon ? window.icon(n, s || 20) : '');

  let session = null, user = null, route = 'dashboard', draft = null, brand = null, bridge = null;
  const D = { customers: [], items: [], invoices: [], payments: [], purchases: [], movements: [], users: [], suppliers: [], settings: {} };

  const toast = (msg, kind) => {
    const host = $('#toast-host') || document.body;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;inset-block-start:16px;inset-inline-start:16px;z-index:9999;background:' +
      (kind === 'err' ? '#8c1d21' : '#1f6f43') + ';color:#fff;padding:10px 14px;border-radius:8px;font-size:13px;box-shadow:0 6px 20px #0003';
    host.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  };

  const B = () => brand || {};
  const permsOf = () => (B().permissions && B().permissions.length ? B().permissions : ID.PERMS);
  const can = p => !!(session && session.perms.indexOf(p) >= 0 && permsOf().indexOf(p) >= 0);
  const modulesOf = () => B().modules || ['dashboard', 'invoices', 'customers', 'inventory', 'purchases', 'reports', 'users', 'sync', 'branding'];
  const moduleOn = m => modulesOf().indexOf(m) >= 0;
  const isOwn = () => session && session.scope === 'own';

  async function loadData() {
    D.customers = await Store.all('customers');
    D.items = await Store.all('items');
    D.invoices = await Store.all('invoices');
    D.payments = await Store.all('payments');
    D.purchases = await Store.all('purchases');
    D.movements = await Store.all('movements');
    D.users = await Store.all('users');
    D.suppliers = await Store.all('suppliers');
    const s = await Store.record('settings', 'main');
    D.settings = s ? s.data : {};
    if (session && !user) await resolveUser();
  }

  async function sha4(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf).slice(0, 4));
  }
  async function resolveUser() {
    const users = await Store.all('users');
    const want = (session.uidBytes || []).join(',');
    for (const u of users) {
      if (!u.code_name) continue;
      const bytes = await sha4((B().tenant || CFG.tenant) + '|' + u.code_name);
      if (bytes.join(',') === want) { user = u; session.codeName = u.code_name; return u; }
    }
    return null;
  }

  async function seedIfEmpty() {
    if ((await Store.counts()).total > 0) return false;
    const seed = window.ERPNOW_SEED || {};
    let i = 0;
    for (const col of Object.keys(seed)) {
      const rows = seed[col];
      if (Array.isArray(rows)) { for (const r of rows) await Store.put(col, r.id, r, { u: Date.now() + (i++) }); }
      else await Store.put(col, 'main', rows, { u: Date.now() + (i++) });
    }
    return true;
  }

  /* ---------- branding ---------- */
  function applyBranding(b) {
    brand = b;
    window.ERPNOW_BRANDING = b;
    const c = b.colors || {};
    const r = document.documentElement.style;
    if (c.brand) r.setProperty('--od-brand', c.brand);
    if (c.brand2) r.setProperty('--od-brand-secondary', c.brand2);
    if (c.accent) r.setProperty('--od-action', c.accent);
    if (c.ink) r.setProperty('--od-heading', c.ink);
    if (c.bg) r.setProperty('--od-bg-app', c.bg);
    document.title = (b.appName || 'ERPNOW') + (b.tagline ? ' | ' + b.tagline : '');
  }

  /* ---------- login ---------- */
  function loginScreen(err) {
    const b = B();
    document.body.innerHTML = `
      <div class="odl-card" id="login-card" style="margin:6vh auto">
        <div class="odl-head">${b.logo ? `<img class="odl-logo" src="${b.logo}" alt="">` : `<img class="odl-logo" src="assets/cidg.svg" alt="">`}</div>
        <div class="odl-body">
          <label class="odl-lbl" for="code-input">${esc(b.wording && b.wording.loginTitle ? b.wording.loginTitle : 'كود الدخول')}</label>
          <textarea class="odl-in" id="code-input" rows="3" dir="ltr" style="height:auto;font-family:ui-monospace,monospace;font-size:11px;line-height:1.7" placeholder="ERPN-XXXXX-XXXXX-..." spellcheck="false"></textarea>
          <div class="odl-err" id="login-err" ${err ? '' : 'hidden'}>${esc(err || '')}</div>
          <div class="odl-note">الكود موقّع من مدير النظام، والتحقق منه بيحصل على الجهاز من غير إنترنت.</div>
          <button class="odl-btn" id="btn-login" type="button">${esc(b.wording && b.wording.loginButton ? b.wording.loginButton : 'دخول')}</button>
        </div>
        <div class="odl-foot"><span class="odl-ver">${esc(b.appName || 'ERPNOW')} · ${esc(CFG.appVersion)}</span></div>
      </div>`;
    $('#btn-login').onclick = doLogin;
    $('#code-input').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doLogin(); });
  }

  async function doLogin() {
    const raw = $('#code-input').value;
    const btn = $('#btn-login');
    btn.disabled = true;
    try {
      const parsed = await ID.verify(raw, B().publicKeyJwk || CFG.publicKeyJwk, B().tenant || CFG.tenant);
      session = {
        code: ID.normalise(raw), uid: parsed.uid, uidBytes: parsed.uidBytes, codeName: null,
        role: parsed.role, roleLabel: parsed.roleLabel, perms: parsed.perms, scope: parsed.scope,
        issuedAt: parsed.issuedAt && parsed.issuedAt.toISOString(), expiresAt: parsed.expiresAt && parsed.expiresAt.toISOString(),
        at: new Date().toISOString()
      };
      await Store.meta('session', session);
      await boot();
    } catch (e) {
      const box = $('#login-err');
      box.textContent = e.message || 'الكود مش مقبول';
      box.hidden = false;
      btn.disabled = false;
    }
  }

  /* ---------- shell (CIDG markup) ---------- */
  const NAV = [
    { key: 'dashboard', label: 'لوحة التحكم', perm: 'dashboard.view', icon: 'home' },
    { key: 'invoices', label: 'الفواتير', perm: 'invoice.view', icon: 'receipt' },
    { key: 'customers', label: 'العملاء', perm: 'customer.view', icon: 'users' },
    { key: 'inventory', label: 'المخزون', perm: 'item.view', icon: 'box' },
    { key: 'purchases', label: 'المشتريات', perm: 'purchase.view', icon: 'truck' },
    { key: 'reports', label: 'التقارير', perm: 'report.view', icon: 'chart' },
    { key: 'users', label: 'المستخدمون', perm: 'user.manage', icon: 'user' },
    { key: 'branding', label: 'الهوية والبراندنج', perm: 'user.manage', icon: 'palette' },
    { key: 'sync', label: 'المزامنة', perm: null, icon: 'cloud' }
  ];

  function shell() {
    const b = B();
    const nav = NAV.filter(n => moduleOn(n.key) && (!n.perm || can(n.perm)));
    const who = (user && user.name) || session.roleLabel;
    document.body.innerHTML = `
      <div class="shell">
        <aside class="sidebar" id="sidebar">
          <div class="brand"><div class="mark">${b.logo ? `<img src="${b.logo}" alt="" style="width:38px;height:38px;object-fit:contain">` : 'E'}</div>
            <div><b>${esc(b.appName || 'ERPNOW')}</b><small>${esc(b.tagline || '')}</small></div></div>
          <nav class="nav">${nav.map(n => `<a href="#${n.key}" data-route="${n.key}" class="${route === n.key ? 'on' : ''}">${ico(n.icon)}${n.label}</a>`).join('')}</nav>
          <div class="side-foot">${esc(b.footer || 'نسخة أوفلاين · ' + CFG.appVersion)}</div>
        </aside>
        <div class="main">
          <header class="topbar">
            <button class="burger" id="burger">${ico('menu', 24)}</button>
            <div class="gsearch">${ico('search', 18)}<input class="input" id="gs" placeholder="ابحث عن عميل أو رقم فاتورة..." autocomplete="off"></div>
            <div class="top-spacer"></div>
            <button class="btn btn-primary btn-sm" id="ask-ai">${ico('sparkles', 16)} اسأل AI</button>
            <span class="live" id="live"><i></i> ${Sync.state.online ? 'مباشر' : 'أوفلاين'}</span>
            <button class="bell" id="bell">${ico('bell', 22)}<span class="dot" id="pending-dot">${Sync.state.pending || ''}</span></button>
            <div class="me"><div class="avatar">${esc(who.trim()[0] || '؟')}</div><div><b>${esc(session.roleLabel)}</b><small>${esc(who)}</small></div></div>
            <button class="btn btn-ghost btn-sm" id="lo" title="خروج">${ico('logout', 18)}</button>
          </header>
          <main class="content" id="view"></main>
        </div>
      </div>
      <div id="toast-host"></div>`;
    document.querySelectorAll('[data-route]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault(); route = a.dataset.route; draft = null; shell();
    }));
    $('#lo').onclick = async () => { await Store.meta('session', null); session = null; user = null; Sync.stop(); loginScreen(); };
    $('#burger').onclick = () => $('#sidebar').classList.toggle('open');
    $('#ask-ai').onclick = askAi;
    $('#gs').addEventListener('input', e => search(e.target.value));
    render();
  }

  function render() {
    const v = $('#view');
    if (!v) return;
    const views = {
      dashboard: viewDashboard, invoices: viewInvoices, 'invoice-new': viewInvoiceNew, customers: viewCustomers,
      inventory: viewInventory, purchases: viewPurchases, reports: viewReports, users: viewUsers, branding: viewBranding, sync: viewSync
    };
    v.innerHTML = (views[route] || viewDashboard)();
    wire();
  }

  const pageHead = (title, sub, actions) => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div><div class="actions">${actions || ''}</div></div>`;
  const scoped = rows => isOwn() ? rows.filter(r => r.owner_id === (user && user.id)) : rows;
  const customerName = id => (D.customers.find(c => c.id === id) || {}).name || '—';
  const userName = id => (D.users.find(u => u.id === id) || {}).name || '—';
  const supplierName = id => (D.suppliers.find(s => s.id === id) || {}).name || '—';
  const itemCost = id => (D.items.find(i => i.id === id) || {}).cost;
  const statusBadge = i => i.status === 'paid' ? '<span class="badge b-ok">مدفوعة</span>' : (i.paid || 0) > 0 ? '<span class="badge b-warn">جزئي</span>' : '<span class="badge b-muted">غير مدفوعة</span>';

  /* ---------- views ---------- */
  // Every employee has their own dashboard: the widget list is per user, seeded
  // from the role, and the owner can tune one person without touching the role.
  const ROLE_DASH = {
    admin: ['invoices', 'collected', 'customers', 'lowstock', 'recent'],
    sales: ['invoices', 'collected', 'customers', 'recent'],
    warehouse: ['lowstock', 'stock'],
    accountant: ['invoices', 'collected', 'customers', 'recent'],
    viewer: ['invoices', 'customers']
  };
  const WIDGETS = {
    invoices: { label: 'إجمالي الفواتير', perm: 'invoice.view' },
    collected: { label: 'المحصّل', perm: 'invoice.view' },
    customers: { label: 'العملاء', perm: 'customer.view' },
    lowstock: { label: 'أصناف تحت الحد', perm: 'item.view' },
    stock: { label: 'أصناف نشطة', perm: 'item.view' },
    recent: { label: 'آخر الفواتير', perm: 'invoice.view' }
  };
  const dashKey = () => session.codeName || session.role;
  const dashWidgets = () => {
    const d = (B().dashboards || {})[dashKey()];
    return (d && d.length ? d : (ROLE_DASH[session.role] || ROLE_DASH.viewer));
  };

  function viewDashboard() {
    const ids = dashWidgets().filter(w => WIDGETS[w] && can(WIDGETS[w].perm));
    const inv = can('invoice.view') ? scoped(D.invoices) : [];
    const total = inv.reduce((a, i) => a + (i.total || 0), 0);
    const paid = inv.reduce((a, i) => a + (i.paid || 0), 0);
    const low = can('item.view') ? D.items.filter(i => (i.stock || 0) <= (i.min_stock || 0)) : [];
    const card = (lbl, val, foot, icon, extra) => `<div class="kpi"><div><div class="lbl">${lbl}</div><div class="val"${extra || ''}>${val}</div><div class="kpi-foot">${foot}</div></div><div class="ico">${ico(icon, 22)}</div></div>`;
    const kpis = [];
    for (const id of ids) {
      if (id === 'invoices') kpis.push(card('إجمالي الفواتير', money(total), num(inv.length) + ' فاتورة', 'receipt'));
      if (id === 'collected') kpis.push(card('المحصّل', money(paid), money(total - paid) + ' لسه', 'wallet'));
      if (id === 'customers') kpis.push(card('العملاء', num(scoped(D.customers).length), 'عميل مسجّل', 'users'));
      if (id === 'lowstock') kpis.push(card('أصناف تحت الحد', num(low.length), low.slice(0, 2).map(i => esc(i.name)).join(' · ') || 'كله تمام', 'box'));
      if (id === 'stock') kpis.push(card('أصناف نشطة', num(D.items.filter(i => i.active !== false).length), 'من ' + num(D.items.length) + ' صنف', 'box'));
    }
    const recent = ids.indexOf('recent') >= 0 && can('invoice.view')
      ? inv.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 8) : [];
    const who = (user && user.name) || session.roleLabel;
    return `${pageHead('لوحة تحكم ' + who, session.roleLabel + ' · ' + (D.settings.company_name || ''))}
      <div class="grid2" style="margin:14px">${kpis.join('') || '<div class="card" style="padding:14px" class="sub">مفيش مؤشرات متاحة لدورك.</div>'}</div>
      ${recent.length ? `<div class="card" style="margin:0 14px 14px">
        <div class="card-head"><b>آخر الفواتير</b><button class="btn btn-line btn-sm" data-go="invoices">الكل</button></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الرقم</th><th>العميل</th><th>التاريخ</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>
        ${recent.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(customerName(i.customer_id))}</td><td>${d2(i.date)}</td><td class="num">${money(i.total)}</td><td>${statusBadge(i)}</td></tr>`).join('')}
        </tbody></table></div></div>` : ''}`;
  }

  function viewInvoices() {
    const rows = scoped(D.invoices).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `${pageHead('الفواتير', num(rows.length) + ' فاتورة' + (isOwn() ? ' (بتاعتك)' : ''), can('invoice.edit') ? '<button class="btn btn-primary btn-sm" id="btn-new-invoice">فاتورة جديدة</button>' : '')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>الرقم</th><th>العميل</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th><th>الحالة</th><th>بواسطة</th></tr></thead>
        <tbody>${rows.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(customerName(i.customer_id))}</td><td>${d2(i.date)}</td>
          <td class="num">${money(i.total)}</td><td class="num">${money(i.paid)}</td><td>${statusBadge(i)}</td><td class="sub">${esc(userName(i.owner_id))}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">مفيش فواتير</td></tr>'}
        </tbody></table></div></div>`;
  }

  function viewInvoiceNew() {
    if (!draft) draft = { customer_id: (scoped(D.customers)[0] || {}).id || '', date: today(), lines: [] };
    if (!draft.lines.length) { const it = D.items[0]; draft.lines.push({ item_id: it ? it.id : '', qty: 1, price: it ? it.price : 0 }); }
    const sub = draft.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
    const vat = Math.round(sub * (D.settings.vat || 14)) / 100;
    return `${pageHead('فاتورة جديدة', 'بتتحفظ على الجهاز فورًا، ومش مستنية النت', '<button class="btn btn-line btn-sm" id="btn-cancel-invoice">رجوع</button>')}
      <div class="card" style="margin:14px"><div style="padding:14px">
        <div class="grid2">
          <div class="field"><label>العميل</label><select class="input" id="inv-customer">${scoped(D.customers).map(c => `<option value="${esc(c.id)}"${c.id === draft.customer_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>التاريخ</label><input class="input" type="date" id="inv-date" value="${esc(draft.date)}"></div>
        </div>
        <table class="tbl" style="margin-top:12px"><thead><tr><th>الصنف</th><th style="width:90px">الكمية</th><th style="width:120px">السعر</th><th style="width:120px">الإجمالي</th></tr></thead>
        <tbody>${draft.lines.map((l, ix) => `<tr><td><select class="input" data-line-item="${ix}">${D.items.map(it => `<option value="${esc(it.id)}"${it.id === l.item_id ? ' selected' : ''}>${esc(it.name)}</option>`).join('')}</select></td>
          <td><input class="input" type="number" min="1" value="${Number(l.qty) || 1}" data-line-qty="${ix}" id="inv-qty-${ix}"></td>
          <td><input class="input" type="number" min="0" value="${Number(l.price) || 0}" data-line-price="${ix}"></td>
          <td class="num">${money((Number(l.qty) || 0) * (Number(l.price) || 0))}</td></tr>`).join('')}</tbody></table>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:10px;flex-wrap:wrap">
          <button class="btn btn-line btn-sm" id="btn-add-line">+ بند</button>
          <div class="sub">قبل الضريبة <b>${money(sub)}</b> · ضريبة ${num(D.settings.vat || 14)}٪ <b>${money(vat)}</b> · الإجمالي <b>${money(sub + vat)}</b></div>
        </div>
        <div style="margin-top:14px"><button class="btn btn-primary" id="btn-save-invoice">حفظ الفاتورة</button></div>
      </div></div>`;
  }

  function viewCustomers() {
    const rows = scoped(D.customers);
    return `${pageHead('العملاء', num(rows.length) + ' عميل')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>الكود</th><th>الاسم</th><th>المحافظة</th><th>الهاتف</th><th>حد الائتمان</th></tr></thead>
      <tbody>${rows.map(c => `<tr><td>${esc(c.code)}</td><td>${esc(c.name)}</td><td>${esc(c.governorate || '')}</td><td dir="ltr">${esc(c.phone || '')}</td><td class="num">${money(c.credit_limit)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">مفيش عملاء</td></tr>'}</tbody></table></div></div>`;
  }

  function viewInventory() {
    const showCost = can('item.cost'), showPrice = can('invoice.view') || can('report.profit');
    return `${pageHead('المخزون', num(D.items.length) + ' صنف')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>SKU</th><th>الصنف</th><th>الوحدة</th><th>الرصيد</th><th>الحد الأدنى</th>${showCost ? '<th>التكلفة</th>' : ''}${showPrice ? '<th>سعر البيع</th>' : ''}</tr></thead>
      <tbody>${D.items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td>
        <td class="num">${num(i.stock)} ${(i.stock || 0) <= (i.min_stock || 0) ? '<span class="badge b-warn">تحت الحد</span>' : ''}</td>
        <td class="num">${num(i.min_stock)}</td>${showCost ? `<td class="num">${money(i.cost)}</td>` : ''}${showPrice ? `<td class="num">${money(i.price)}</td>` : ''}</tr>`).join('')}</tbody></table></div></div>`;
  }

  function viewPurchases() {
    return `${pageHead('المشتريات', num(D.purchases.length) + ' أمر شراء')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>الرقم</th><th>المورد</th><th>التاريخ</th><th>الإجمالي</th><th>الحالة</th></tr></thead>
      <tbody>${D.purchases.map(p => `<tr><td>${esc(p.number)}</td><td>${esc(supplierName(p.supplier_id))}</td><td>${d2(p.date)}</td><td class="num">${money(p.total)}</td><td>${p.status === 'received' ? '<span class="badge b-ok">مستلم</span>' : '<span class="badge b-muted">مفتوح</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">مفيش مشتريات</td></tr>'}</tbody></table></div></div>`;
  }

  function viewReports() {
    const inv = scoped(D.invoices);
    const byMonth = {};
    inv.forEach(i => { const m = (i.date || '').slice(0, 7); byMonth[m] = (byMonth[m] || 0) + (i.total || 0); });
    const months = Object.keys(byMonth).sort().slice(-8).reverse();
    const byCustomer = {};
    inv.forEach(i => { byCustomer[i.customer_id] = (byCustomer[i.customer_id] || 0) + (i.total || 0); });
    const top = Object.entries(byCustomer).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const profit = inv.reduce((a, i) => a + (i.total || 0) - (i.lines || []).reduce((x, l) => x + ((itemCost(l.item_id) || 0) * (l.qty || 0)), 0), 0);
    return `${pageHead('التقارير', 'محسوبة من البيانات المحلية على الجهاز')}
      <div class="grid2" style="margin:14px">
        <div class="card"><div class="card-head"><b>المبيعات بالشهر</b></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الشهر</th><th>الإجمالي</th></tr></thead><tbody>${months.map(m => `<tr><td>${esc(m)}</td><td class="num">${money(byMonth[m])}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">مفيش بيانات</td></tr>'}</tbody></table></div></div>
        <div class="card"><div class="card-head"><b>أكبر العملاء</b></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>العميل</th><th>الإجمالي</th></tr></thead><tbody>${top.map(([id, v]) => `<tr><td>${esc(customerName(id))}</td><td class="num">${money(v)}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">مفيش بيانات</td></tr>'}</tbody></table></div></div>
      </div>
      ${can('report.profit') ? `<div class="card" style="margin:0 14px 14px"><div class="card-head"><b>تقدير الربح</b></div><div style="padding:14px"><div class="val" style="font-size:20px;font-weight:600">${money(profit)}</div><div class="sub">إجمالي الفواتير ناقص تكلفة البنود بسعر الشراء الحالي</div></div></div>` : ''}`;
  }

  function viewUsers() {
    return `${pageHead('المستخدمون والأكواد', 'كل مستخدم ليه كود موقّع شايل دوره وصلاحياته')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>الاسم</th><th>الدور</th><th>اسم الكود</th><th>الحالة</th></tr></thead>
      <tbody>${D.users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(ID.ROLE_LABEL[u.role] || u.role)}</td><td dir="ltr">${esc(u.code_name || '')}</td><td>${u.active ? '<span class="badge b-ok">مفعّل</span>' : '<span class="badge b-muted">موقوف</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  function viewBranding() {
    const b = B();
    const allModules = ['dashboard', 'invoices', 'customers', 'inventory', 'purchases', 'reports', 'users', 'sync', 'branding'];
    const modLabel = { dashboard: 'لوحة التحكم', invoices: 'الفواتير', customers: 'العملاء', inventory: 'المخزون', purchases: 'المشتريات', reports: 'التقارير', users: 'المستخدمون', sync: 'المزامنة', branding: 'الهوية' };
    return `${pageHead('الهوية والبراندنج', 'ده اللي بيحوّل نفس البرنامج لسيستم عميل تاني', bridge ? '<button class="btn btn-line btn-sm" id="b-export">تصدير الهوية</button> <button class="btn btn-line btn-sm" id="b-import">استيراد هوية</button>' : '')}
      <div class="grid2" style="margin:14px">
        <div class="card"><div class="card-head"><b>الاسم والشعار</b></div><div style="padding:14px">
          <div class="field"><label>اسم التطبيق</label><input class="input" id="b-name" value="${esc(b.appName || '')}"></div>
          <div class="field"><label>السطر تحت الاسم</label><input class="input" id="b-tag" value="${esc(b.tagline || '')}"></div>
          <div class="field"><label>نص زر الدخول</label><input class="input" id="b-login" value="${esc((b.wording && b.wording.loginButton) || 'دخول')}"></div>
          <div class="field"><label>الشعار (SVG أو PNG)</label><input class="input" type="file" id="b-logo" accept="image/*"></div>
          <div class="sub">الشعار الحالي: ${b.logo ? '<img src="' + b.logo + '" style="height:26px;vertical-align:middle">' : 'الافتراضي'}</div>
        </div></div>
        <div class="card"><div class="card-head"><b>الألوان</b></div><div style="padding:14px">
          <div class="field"><label>اللون الأساسي</label><input class="input" type="color" id="b-brand" value="${esc((b.colors && b.colors.brand) || '#8c1d21')}" style="height:38px;padding:2px"></div>
          <div class="field"><label>اللون الثانوي</label><input class="input" type="color" id="b-brand2" value="${esc((b.colors && b.colors.brand2) || '#f0c987')}" style="height:38px;padding:2px"></div>
          <div class="field"><label>لون الخلفية</label><input class="input" type="color" id="b-bg" value="${esc((b.colors && b.colors.bg) || '#f6f4f2')}" style="height:38px;padding:2px"></div>
        </div></div>
      </div>
      <div class="grid2" style="margin:0 14px 14px">
        <div class="card"><div class="card-head"><b>الوحدات الظاهرة</b></div><div style="padding:14px">${allModules.map(m => `<label class="check" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" data-mod="${m}" ${modulesOf().indexOf(m) >= 0 ? 'checked' : ''}> ${modLabel[m]}</label>`).join('')}</div></div>
        <div class="card"><div class="card-head"><b>الصلاحيات الموجودة في النظام</b></div><div style="padding:14px;display:grid;grid-template-columns:1fr 1fr;gap:6px">${ID.PERMS.map(p => `<label class="check" style="display:flex;gap:7px;align-items:center"><input type="checkbox" data-perm="${p}" ${permsOf().indexOf(p) >= 0 ? 'checked' : ''}> ${esc(p)}</label>`).join('')}</div></div>
      </div>
      <div class="card" style="margin:0 14px 14px"><div class="card-head"><b>لوحة تحكم المستخدم الحالي (${esc((user && user.name) || session.roleLabel)})</b></div><div style="padding:14px">
        <div class="sub" style="margin-bottom:8px">كل مستخدم ليه لوحة لوحده، ودي بدايتها من دوره. غيّر اللي تحبه للمستخدم ده بس.</div>
        ${Object.keys(WIDGETS).map(w => `<label class="check" style="display:flex;gap:8px;align-items:center;margin:5px 0"><input type="checkbox" data-widget="${w}" ${dashWidgets().indexOf(w) >= 0 ? 'checked' : ''}> ${WIDGETS[w].label}</label>`).join('')}
      </div></div>
      <div style="margin:0 14px 20px"><button class="btn btn-primary" id="b-save">حفظ الهوية</button>
        <span class="sub" style="margin-inline-start:10px">الملف: ${esc((bridge && b.__path) || 'branding.json في مجلد بيانات التطبيق')}</span></div>`;
  }

  function viewSync() {
    const s = Sync.state;
    return `${pageHead('المزامنة', 'الجهاز: ' + (s.device || ''), '<button class="btn btn-primary btn-sm" id="btn-sync-now">مزامنة الآن</button>')}
      <div class="grid2" style="margin:14px">
        <div class="kpi"><div><div class="lbl">الحالة</div><div class="val">${s.online ? 'متصل' : 'أوفلاين'}</div></div></div>
        <div class="kpi"><div><div class="lbl">تعديلات مستنية</div><div class="val">${num(s.pending)}</div></div></div>
        <div class="kpi"><div><div class="lbl">آخر مزامنة</div><div class="val" style="font-size:14px">${s.lastSyncAt ? s.lastSyncAt.toLocaleTimeString('ar-EG') : '—'}</div></div></div>
        <div class="kpi"><div><div class="lbl">مرفوع / مستلم</div><div class="val" style="font-size:14px">${num(s.pushed)} / ${num(s.pulled)}</div></div></div>
      </div>
      <div class="card" style="margin:0 14px 14px"><div class="card-head"><b>إعدادات</b></div><div style="padding:14px" class="sub">
        السيرفر: <span dir="ltr">${esc(CFG.relayUrl || location.origin + '/api')}</span><br>
        كل تعديل بيتحفظ محليًا الأول، والطابور بيتبعت لما الشبكة تكون موجودة. النسخة المكتبية بتشتغل بسيرفر داخلي على 127.0.0.1، يعني مفيش إنترنت مطلوب خالص.
      </div></div>`;
  }

  /* ---------- actions ---------- */
  function wire() {
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { route = b.dataset.go; shell(); }));
    on('#btn-new-invoice', 'click', () => { route = 'invoice-new'; draft = null; shell(); });
    on('#btn-cancel-invoice', 'click', () => { route = 'invoices'; draft = null; shell(); });
    on('#btn-add-line', 'click', () => { const it = D.items[0]; draft.lines.push({ item_id: it ? it.id : '', qty: 1, price: it ? it.price : 0 }); render(); });
    document.querySelectorAll('[data-line-item]').forEach(sel => sel.addEventListener('change', () => { const ix = +sel.dataset.lineItem; const it = D.items.find(i => i.id === sel.value); draft.lines[ix].item_id = sel.value; if (it) draft.lines[ix].price = it.price; render(); }));
    document.querySelectorAll('[data-line-qty]').forEach(inp => inp.addEventListener('change', () => { draft.lines[+inp.dataset.lineQty].qty = Math.max(1, Number(inp.value) || 1); render(); }));
    document.querySelectorAll('[data-line-price]').forEach(inp => inp.addEventListener('change', () => { draft.lines[+inp.dataset.linePrice].price = Number(inp.value) || 0; render(); }));
    on('#inv-customer', 'change', e => { draft.customer_id = e.target.value; });
    on('#inv-date', 'change', e => { draft.date = e.target.value; });
    on('#btn-save-invoice', 'click', saveInvoice);
    on('#btn-sync-now', 'click', async () => { await Sync.flush(); render(); toast('تمت محاولة المزامنة'); });
    on('#b-save', 'click', saveBranding);
    on('#b-export', 'click', async () => { const r = await bridge.exportBranding(); if (r.ok) toast('اتصدر: ' + r.path); });
    on('#b-import', 'click', async () => {
      const r = await bridge.importBranding();
      if (r.ok) { toast('تم استيراد الهوية — إعادة تشغيل'); setTimeout(() => bridge.relaunch(), 900); }
      else if (r.error) toast(r.error, 'err');
    });
    on('#b-logo', 'change', e => {
      const f = e.target.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => { brand.logo = fr.result; applyBranding(brand); toast('الشعار اتغيّر — اضغط حفظ'); };
      fr.readAsDataURL(f);
    });
  }

  async function saveBranding() {
    const next = Object.assign({}, brand);
    next.appName = $('#b-name').value.trim() || 'ERPNOW';
    next.tagline = $('#b-tag').value.trim();
    next.wording = Object.assign({}, next.wording, { loginButton: $('#b-login').value.trim() || 'دخول' });
    next.colors = {
      brand: $('#b-brand').value, brand2: $('#b-brand2').value, bg: $('#b-bg').value,
      accent: (next.colors && next.colors.accent) || $('#b-brand2').value
    };
    next.modules = Array.from(document.querySelectorAll('[data-mod]:checked')).map(i => i.dataset.mod);
    next.permissions = Array.from(document.querySelectorAll('[data-perm]:checked')).map(i => i.dataset.perm);
    next.dashboards = Object.assign({}, next.dashboards || {});
    next.dashboards[dashKey()] = Array.from(document.querySelectorAll('[data-widget]:checked')).map(i => i.dataset.widget);
    if (bridge) await bridge.saveBranding(next);
    applyBranding(next);
    shell();
    toast('الهوية اتحفظت');
  }

  async function saveInvoice() {
    if (!can('invoice.edit')) return toast('مالكش صلاحية إنشاء فواتير', 'err');
    const cust = draft.customer_id || (scoped(D.customers)[0] || {}).id;
    if (!cust) return toast('اختار عميل', 'err');
    const lines = draft.lines.filter(l => l.item_id && l.qty > 0);
    if (!lines.length) return toast('الفاتورة فاضية', 'err');
    const sub = lines.reduce((a, l) => a + l.qty * l.price, 0);
    const vatRate = D.settings.vat || 14;
    const vat = Math.round(sub * vatRate) / 100;
    const no = (D.settings.next_invoice_no || 1);
    const stamp = Date.now().toString(36);
    const inv = {
      id: 'inv-' + stamp, number: (D.settings.invoice_prefix || 'INV-') + String(no).padStart(4, '0'),
      customer_id: cust, owner_id: (user && user.id) || session.uid, date: draft.date || today(), due_date: draft.date || today(),
      status: 'unpaid', lines: lines.map(l => ({ item_id: l.item_id, name: (D.items.find(i => i.id === l.item_id) || {}).name || '', qty: l.qty, price: l.price, disc: 0 })),
      subtotal: sub, vat, vat_rate: vatRate, total: Math.round((sub + vat) * 100) / 100, paid: 0, notes: '',
      created_at: new Date().toISOString(), stock_done: true, origin_device: Sync.state.device
    };
    await Store.put('invoices', inv.id, inv);
    await Store.put('settings', 'main', Object.assign({}, D.settings, { next_invoice_no: no + 1 }));
    for (const l of lines) {
      const it = D.items.find(i => i.id === l.item_id);
      if (!it) continue;
      await Store.put('items', it.id, Object.assign({}, it, { stock: (it.stock || 0) - l.qty }));
      const mid = 'mov-' + stamp + '-' + l.item_id;
      await Store.put('movements', mid, { id: mid, item_id: l.item_id, type: 'out', qty: l.qty, date: inv.date, ref: inv.number, note: 'فاتورة ' + inv.number, by: (user && user.id) || session.uid, created_at: new Date().toISOString() });
    }
    draft = null;
    await loadData();
    route = 'invoices';
    shell();
    toast('اتحفظت على الجهاز: ' + inv.number);
    Sync.tick();
  }

  /* ---------- search + ask AI (local, offline) ---------- */
  function search(q) {
    const v = $('#view');
    if (!v) return;
    q = (q || '').trim().toLowerCase();
    if (!q) return render();
    if (route !== 'invoices' && route !== 'customers') route = 'invoices';
    const hits = D.invoices.filter(i => String(i.number).toLowerCase().includes(q) || customerName(i.customer_id).toLowerCase().includes(q)).slice(0, 30);
    v.innerHTML = `${pageHead('نتائج البحث', num(hits.length) + ' نتيجة عن "' + q + '"')}
      <div class="card" style="margin:14px"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الرقم</th><th>العميل</th><th>التاريخ</th><th>الإجمالي</th></tr></thead>
      <tbody>${hits.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(customerName(i.customer_id))}</td><td>${d2(i.date)}</td><td class="num">${money(i.total)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">مفيش نتائج</td></tr>'}</tbody></table></div></div>`;
  }

  function askAi() {
    const inv = scoped(D.invoices);
    const unpaid = inv.filter(i => (i.paid || 0) < (i.total || 0));
    const low = D.items.filter(i => (i.stock || 0) <= (i.min_stock || 0));
    const topCust = Object.entries(inv.reduce((a, i) => { a[i.customer_id] = (a[i.customer_id] || 0) + (i.total || 0); return a; }, {})).sort((a, b) => b[1] - a[1])[0];
    const html = `<div class="card" style="margin:14px"><div class="card-head"><b>اسأل AI — إجابات من بياناتك على الجهاز</b></div><div style="padding:14px;line-height:2">
      <div>• فواتير غير محصّلة: <b>${num(unpaid.length)}</b> بقيمة <b>${money(unpaid.reduce((a, i) => a + ((i.total || 0) - (i.paid || 0)), 0))}</b></div>
      <div>• أصناف تحت الحد الأدنى: <b>${num(low.length)}</b> ${low.slice(0, 3).map(i => esc(i.name)).join(' · ')}</div>
      <div>• أكبر عميل: <b>${topCust ? esc(customerName(topCust[0])) : '—'}</b> ${topCust ? money(topCust[1]) : ''}</div>
      <div class="sub" style="margin-top:10px">النسخة دي بتجاوب من قاعدة البيانات المحلية بقواعد جاهزة، من غير إنترنت. مفيش موديل لغوي متصل — لو عايز إجابات حرة لازم صلاحية إنترنت أو موديل محلي.</div>
    </div></div>`;
    const v = $('#view'); v.innerHTML = pageHead('اسأل AI', '') + html;
  }

  /* ---------- boot ---------- */
  async function boot() {
    bridge = window.ERPNOW_DESKTOP || null;
    if (bridge) applyBranding(await bridge.getBranding());
    else if (window.ERPNOW_BRANDING) applyBranding(window.ERPNOW_BRANDING);
    await Store.ready();
    if (!session) session = await Store.meta('session');
    if (session) {
      try { await ID.verify(session.code, B().publicKeyJwk || CFG.publicKeyJwk, B().tenant || CFG.tenant); }
      catch (e) { await Store.meta('session', null); session = null; }
    }
    if (!session) { loginScreen(); return; }
    await loadData();
    shell();
    Sync.onStatus(async s => {
      const live = $('#live'); if (live) live.innerHTML = '<i></i> ' + (s.online ? 'مباشر' : 'أوفلاين');
      const dot = $('#pending-dot'); if (dot) dot.textContent = s.pending || '';
      if (s.lastSyncAt && !s.syncing) {
        const before = D.invoices.length;
        await loadData();
        if (D.invoices.length !== before && (route === 'invoices' || route === 'dashboard')) render();
      }
    });
    await Sync.start();
    if (await seedIfEmpty()) { await loadData(); render(); await Sync.tick(); }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
