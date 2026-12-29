/* Local Web Crypto utilities: PBKDF2-SHA256 app lock + AES-256-GCM encrypted backups. */
window.NronSecurity = (() => {
  const KDF_ITERATIONS = 210000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function getSubtle() {
    const c = globalThis.crypto;
    if (!c || !c.subtle) {
      throw new Error("مرورگر این دستگاه از رمزنگاری محلی پشتیبانی نمی‌کند");
    }
    return c;
  }

  function toBase64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let out = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      out += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  function fromBase64(b64) {
    const bin = atob(String(b64 || ""));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  async function deriveBits(passphrase, salt, iterations) {
    const c = getSubtle();
    const keyMaterial = await c.subtle.importKey(
      "raw",
      enc.encode(String(passphrase)),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await c.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      keyMaterial,
      256,
    );
    return new Uint8Array(bits);
  }

  async function deriveAesKey(passphrase, salt, iterations, usages) {
    const c = getSubtle();
    const keyMaterial = await c.subtle.importKey(
      "raw",
      enc.encode(String(passphrase)),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return c.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      usages,
    );
  }

  async function hashPassphrase(passphrase, saltB64) {
    const pass = String(passphrase || "");
    if (pass.length < 4) {
      throw new Error("رمز عبور باید حداقل ۴ نویسه باشد");
    }
    const c = getSubtle();
    const salt = saltB64
      ? fromBase64(saltB64)
      : c.getRandomValues(new Uint8Array(16));
    const hash = await deriveBits(pass, salt, KDF_ITERATIONS);
    return {
      hash: toBase64(hash),
      salt: toBase64(salt),
      iter: KDF_ITERATIONS,
    };
  }

  async function verifyPassphrase(passphrase, record) {
    if (!record || !record.hash || !record.salt) return false;
    const iter = Number(record.iter) || KDF_ITERATIONS;
    if (iter < 10000 || iter > 1000000) return false;
    const expected = fromBase64(record.hash);
    const actual = await deriveBits(
      String(passphrase || ""),
      fromBase64(record.salt),
      iter,
    );
    if (expected.length !== actual.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ actual[i];
    return diff === 0;
  }

  async function encryptJson(data, passphrase) {
    const pass = String(passphrase || "");
    if (pass.length < 4) {
      throw new Error("رمز عبور باید حداقل ۴ نویسه باشد");
    }
    const c = getSubtle();
    const salt = c.getRandomValues(new Uint8Array(16));
    const iv = c.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(pass, salt, KDF_ITERATIONS, ["encrypt"]);
    const plain = enc.encode(JSON.stringify(data));
    const cipher = await c.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
    return {
      app: "Nron Editor",
      encrypted: true,
      version: 1,
      kdf: "PBKDF2-SHA256",
      iter: KDF_ITERATIONS,
      alg: "AES-256-GCM",
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(cipher)),
    };
  }

  async function decryptJson(envelope, passphrase) {
    if (
      !envelope ||
      envelope.encrypted !== true ||
      typeof envelope.salt !== "string" ||
      typeof envelope.iv !== "string" ||
      typeof envelope.ciphertext !== "string"
    ) {
      throw new Error("ساختار فایل پشتیبان رمزگذاری‌شده معتبر نیست");
    }
    const iter = Number(envelope.iter) || KDF_ITERATIONS;
    if (iter < 10000 || iter > 1000000) {
      throw new Error("تنظیمات رمزنگاری فایل معتبر نیست");
    }
    const c = getSubtle();
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const ciphertext = fromBase64(envelope.ciphertext);
    const key = await deriveAesKey(String(passphrase || ""), salt, iter, [
      "decrypt",
    ]);
    try {
      const plain = await c.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        ciphertext,
      );
      return JSON.parse(dec.decode(plain));
    } catch {
      throw new Error("رمز عبور نادرست یا فایل پشتیبان آسیب دیده است");
    }
  }

  return {
    KDF_ITERATIONS,
    hashPassphrase,
    verifyPassphrase,
    encryptJson,
    decryptJson,
  };
})();
