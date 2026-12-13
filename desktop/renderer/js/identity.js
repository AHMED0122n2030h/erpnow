/* ERPNOW offline edition — long-code identity.
   A code is ERPN-<base32(payload17 || ECDSA-P256-SHA256 signature 64)>, grouped in 5s.
   Any device verifies it with the public key alone: no server, no lookup. */
(function () {
  const PERMS = [
    'dashboard.view','customer.view','customer.edit','customer.delete',
    'invoice.view','invoice.edit','invoice.delete','invoice.void','payment.create',
    'item.view','item.edit','item.cost','stock.move',
    'purchase.view','purchase.edit','supplier.edit',
    'report.view','report.profit','user.manage','settings.edit'
  ];
  const ROLES = ['admin','sales','warehouse','accountant','viewer'];
  const ROLE_LABEL = { admin:'مدير النظام', sales:'مبيعات', warehouse:'مخزن', accountant:'محاسب', viewer:'مشاهدة' };
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const EPOCH = Date.UTC(2025, 0, 1);

  function b32dec(str) {
    const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
    const out = []; let bits = 0, val = 0;
    for (const ch of clean) {
      const i = B32.indexOf(ch);
      if (i < 0) throw new Error('حرف غير صالح في الكود');
      val = (val << 5) | i; bits += 5;
      if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
    }
    return new Uint8Array(out);
  }

  function b32enc(buf) {
    let bits = 0, val = 0, out = '';
    for (const byte of buf) { val = (val << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    if (bits > 0) out += B32[(val << (5 - bits)) & 31];
    return out;
  }

  function normalise(input) {
    return String(input || '').trim().replace(/\s+/g, '');
  }

  function parse(raw) {
    const s = normalise(raw);
    const body = s.replace(/^ERPN-?/i, '').replace(/-/g, '');
    if (!body) throw new Error('الكود فاضي');
    const bytes = b32dec(body);
    if (bytes.length < 17 + 8) throw new Error('الكود ناقص — اتأكد إنك نسخته كله');
    const payload = bytes.slice(0, 17);
    const sig = bytes.slice(17);
    if (payload[0] !== 1) throw new Error('نسخة كود غير معروفة');
    let bitmap = 0n;
    for (let i = 0; i < 3; i++) bitmap |= BigInt(payload[9 + i]) << BigInt(8 * i);
    const perms = [];
    for (let i = 0; i < PERMS.length; i++) if ((bitmap >> BigInt(i)) & 1n) perms.push(PERMS[i]);
    const tenant = String.fromCharCode(payload[1], payload[2], payload[3]);
    const uid = b32enc(payload.slice(4, 8)).slice(0, 6);
    const iatDays = (payload[13] << 8) | payload[14];
    const expDays = (payload[15] << 8) | payload[16];
    return {
      payload, sig, tenant, uid,
      uidBytes: Array.from(payload.slice(4, 8)),
      role: ROLES[payload[8]] || 'viewer',
      roleLabel: ROLE_LABEL[ROLES[payload[8]]] || 'مشاهدة',
      perms, scope: payload[12] === 1 ? 'own' : 'all',
      issuedAt: iatDays ? new Date(EPOCH + iatDays * 86400000) : null,
      expiresAt: expDays ? new Date(EPOCH + expDays * 86400000) : null
    };
  }

  async function verify(raw, publicKeyJwk, tenant) {
    const parsed = parse(raw);
    const key = await crypto.subtle.importKey('jwk', publicKeyJwk, { name:'ECDSA', namedCurve:'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name:'ECDSA', hash:'SHA-256' }, key, parsed.sig, parsed.payload);
    if (!ok) throw new Error('الكود مش موقّع من النظام — مرفوض');
    const want = tenant || window.ERPNOW_CONFIG.tenant;
    if (want && parsed.tenant !== want) throw new Error('الكود لنظام تاني');
    // Licence is lifetime: exp = 0 means the code never expires, and that is the
    // default. A date is only enforced when the owner deliberately sets one.
    if (parsed.expiresAt && parsed.expiresAt.getTime() < Date.now()) {
      throw new Error('الكود منتهي في ' + parsed.expiresAt.toLocaleDateString('ar-EG'));
    }
    return parsed;
  }

  window.ERPNOW_IDENTITY = { PERMS, ROLES, ROLE_LABEL, parse, verify, b32enc, b32dec, normalise };
})();
