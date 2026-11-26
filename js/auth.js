(function (root) {
  'use strict';

  var ADMIN_EMAIL = 'teeraponghawan104@gmail.com';
  var SESSION_STORAGE_KEY = 'timetable_auth_session_v2';
  var ISSUED_CODES_KEY = 'timetable_issued_codes_v2';

  var DEFAULT_BUNDLE = {
    adminEmail: ADMIN_EMAIL,
    publicKeySpkiB64: 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEwU0RpJED28pqOtm0y3n/9eVg7HHWbR2P0A82GcPTDgn3SBZTLd+hukLMAxmgOMF7nsS3SMonVL92DM+1vp4XjQ==',
    encryptedPrivKeyB64: 'eKkyrLLAhMA9bAZNAI2cqJpMvycqUL0tYfhia/93kfgugTm1Yqw9Ru/t2H73juqgM9DsRQCx+l/+7J0KnSymhO0rTMMEaf+t0Cj3yjHq3/s+upb7sg9quoCAGaQ8yDJmOxJ5qrwavf+ZTtMgEJWjCC9JEFCINgdXevHPJZgXUUwBOAWxGpJ9ld3ICVhj8pzayXsf3VYj/gsBSQ==',
    kdfSaltB64: 'ygdpqBFcGdejS3oTJ7XXuA==',
    aesIvB64: 'tAvJweBWZrmWO0ns'
  };

  function getCrypto() {
    if (typeof root !== 'undefined' && root.crypto && root.crypto.subtle) {
      return root.crypto;
    }
    if (typeof require === 'function') {
      return require('node:crypto').webcrypto;
    }
    throw new Error('Web Crypto API is not available');
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function bytesToBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    if (typeof btoa === 'function') return btoa(bin);
    return Buffer.from(bytes).toString('base64');
  }

  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      var bin = atob(b64);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function bytesToBase64Url(bytes) {
    return bytesToBase64(bytes)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }

  function base64UrlToBytes(b64url) {
    var clean = String(b64url || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    while (clean.length % 4 !== 0) clean += '=';
    return base64ToBytes(clean);
  }

  async function deriveWrapKey(subtle, adminEmail, password, saltBytes) {
    var enc = new TextEncoder();
    var material = enc.encode(normalizeEmail(adminEmail) + ':' + String(password || ''));
    var baseKey = await subtle.importKey('raw', material, 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function unlockAdminPrivateKey(adminPassword, bundle) {
    var cryptoApi = getCrypto();
    var subtle = cryptoApi.subtle;
    var b = bundle || DEFAULT_BUNDLE;
    var salt = base64ToBytes(b.kdfSaltB64);
    var iv = base64ToBytes(b.aesIvB64);
    var ct = base64ToBytes(b.encryptedPrivKeyB64);
    var aesKey = await deriveWrapKey(subtle, b.adminEmail, adminPassword, salt);
    var pkcs8 = await subtle.decrypt({ name: 'AES-GCM', iv: iv }, aesKey, ct);
    return subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );
  }

  async function generateKeyBundle(adminEmail, adminPassword) {
    var cryptoApi = getCrypto();
    var subtle = cryptoApi.subtle;
    var kp = await subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    var spki = new Uint8Array(await subtle.exportKey('spki', kp.publicKey));
    var pkcs8 = await subtle.exportKey('pkcs8', kp.privateKey);
    var salt = cryptoApi.getRandomValues(new Uint8Array(16));
    var iv = cryptoApi.getRandomValues(new Uint8Array(12));
    var aesKey = await deriveWrapKey(subtle, adminEmail, adminPassword, salt);
    var ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: iv }, aesKey, pkcs8));
    return {
      adminEmail: normalizeEmail(adminEmail),
      publicKeySpkiB64: bytesToBase64(spki),
      encryptedPrivKeyB64: bytesToBase64(ct),
      kdfSaltB64: bytesToBase64(salt),
      aesIvB64: bytesToBase64(iv)
    };
  }

  async function generateTeacherCode(teacherEmail, adminPassword, bundle) {
    var email = normalizeEmail(teacherEmail);
    if (!email || email.indexOf('@') === -1) {
      return { ok: false, error: 'กรุณากรอกอีเมลครูให้ถูกต้อง' };
    }
    try {
      var cryptoApi = getCrypto();
      var subtle = cryptoApi.subtle;
      var privKey = await unlockAdminPrivateKey(adminPassword, bundle);
      var msg = new TextEncoder().encode('ATTENDANCE_V1:' + email);
      var sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privKey, msg));
      return { ok: true, email: email, code: bytesToBase64Url(sig) };
    } catch (err) {
      return { ok: false, error: 'รหัสผ่านผู้ดูแลระบบไม่ถูกต้อง' };
    }
  }

  async function verifyCredentials(emailInput, codeInput, bundle) {
    var email = normalizeEmail(emailInput);
    var code = String(codeInput || '').trim();
    var b = bundle || DEFAULT_BUNDLE;

    if (!email || email.indexOf('@') === -1) {
      return { ok: false, error: 'กรุณากรอกอีเมลครูผู้สอนให้ถูกต้อง' };
    }
    if (!code) {
      return { ok: false, error: 'กรุณากรอกรหัสเข้าใช้งาน' };
    }

    if (email === normalizeEmail(b.adminEmail)) {
      try {
        await unlockAdminPrivateKey(code, b);
        return { ok: true, email: email, role: 'admin' };
      } catch (err) {
        // Fallback: also allow signed teacher code for admin email if ever used
      }
    }

    try {
      var cryptoApi = getCrypto();
      var subtle = cryptoApi.subtle;
      var pubKey = await subtle.importKey(
        'spki',
        base64ToBytes(b.publicKeySpkiB64),
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      var sigBytes = base64UrlToBytes(code);
      var msg = new TextEncoder().encode('ATTENDANCE_V1:' + email);
      var valid = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, sigBytes, msg);
      if (!valid) {
        return { ok: false, error: 'อีเมลหรือรหัสเข้าใช้งานไม่ถูกต้อง (รหัสต้องตรงกับอีเมลที่ขอไว้)' };
      }
      return {
        ok: true,
        email: email,
        role: email === normalizeEmail(b.adminEmail) ? 'admin' : 'teacher'
      };
    } catch (err) {
      return { ok: false, error: 'รูปแบบรหัสเข้าใช้งานไม่ถูกต้อง' };
    }
  }

  function getCurrentSession() {
    try {
      var raw = root.sessionStorage.getItem(SESSION_STORAGE_KEY) || root.localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.email) return parsed;
    } catch (e) {}
    return null;
  }

  function saveSession(session, remember) {
    var payload = JSON.stringify({
      email: normalizeEmail(session.email),
      role: session.role === 'admin' ? 'admin' : 'teacher',
      loggedInAt: new Date().toISOString()
    });
    try {
      root.sessionStorage.setItem(SESSION_STORAGE_KEY, payload);
      if (remember) {
        root.localStorage.setItem(SESSION_STORAGE_KEY, payload);
      } else {
        root.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch (e) {}
  }

  function clearSession() {
    try {
      root.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      root.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (e) {}
  }

  function getIssuedCodes() {
    try {
      var raw = root.localStorage.getItem(ISSUED_CODES_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function saveIssuedCode(entry) {
    var list = getIssuedCodes().filter(function (item) {
      return normalizeEmail(item.email) !== normalizeEmail(entry.email);
    });
    list.unshift({
      email: normalizeEmail(entry.email),
      code: entry.code,
      createdAt: entry.createdAt || new Date().toISOString()
    });
    try {
      root.localStorage.setItem(ISSUED_CODES_KEY, JSON.stringify(list));
    } catch (e) {}
    return list;
  }

  var api = {
    ADMIN_EMAIL: ADMIN_EMAIL,
    generateKeyBundle: generateKeyBundle,
    generateTeacherCode: generateTeacherCode,
    verifyCredentials: verifyCredentials,
    getCurrentSession: getCurrentSession,
    saveSession: saveSession,
    clearSession: clearSession,
    getIssuedCodes: getIssuedCodes,
    saveIssuedCode: saveIssuedCode
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.AttendanceApp = root.AttendanceApp || {};
  root.AttendanceApp.Auth = api;
})(typeof window !== 'undefined' ? window : globalThis);
