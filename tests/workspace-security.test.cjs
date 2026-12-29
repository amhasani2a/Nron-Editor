const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function loadScript(relPath, extra = {}) {
  const ctx = {
    window: {},
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    Intl,
    Date,
    console,
    ...extra,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, relPath), "utf8"), ctx);
  return ctx.window;
}

test("NronWorkspaceModel: Jalali dates, streak, chapter ordering, backup reminder", () => {
  const { NronWorkspaceModel: M } = loadScript("src/js/workspace-model.js");

  const j = M.formatJalali(Date.UTC(2026, 11, 29, 12, 0, 0));
  assert.ok(j.includes("۱۴۰۵"), `Expected Jalali year ۱۴۰۵, got: ${j}`);

  // Streak across 3 consecutive days
  const now = new Date(2026, 11, 29, 14, 0, 0).getTime();
  const dayMs = 86400000;
  let log = {};
  log = M.recordWritingLog(log, 120, now - 2 * dayMs);
  log = M.recordWritingLog(log, 250, now - dayMs);
  log = M.recordWritingLog(log, 80, now);
  const st = M.calcStreak(log, now);
  assert.equal(st.streak, 3);
  assert.equal(st.todayWords, 80);

  // Chapters & reordering
  const tabs = [
    { id: "a", title: "فصل اول", collection: "رمان", createdAt: 100, updatedAt: 100 },
    { id: "b", title: "فصل دوم", collection: "رمان", createdAt: 200, updatedAt: 200 },
    { id: "c", title: "فصل سوم", collection: "رمان", createdAt: 300, updatedAt: 300 },
    { id: "d", title: "آرشیو", collection: "رمان", archived: true, createdAt: 400 },
  ];
  assert.deepEqual(
    M.chapters(tabs, "رمان").map((t) => t.id),
    ["a", "b", "c"],
  );
  M.reorderChapter(tabs, "c", -1);
  assert.deepEqual(
    M.chapters(tabs, "رمان").map((t) => t.id),
    ["a", "c", "b"],
  );

  // Backup reminder (>7 days with edits)
  const eightDaysAgo = now - 8 * dayMs;
  const freshTabs = [{ id: "1", createdAt: now - 1000, updatedAt: now - 1000 }];
  assert.equal(M.needsBackupReminder(now - dayMs, freshTabs, now), false);
  assert.equal(M.needsBackupReminder(eightDaysAgo, freshTabs, now), true);
  assert.equal(
    M.needsBackupReminder(eightDaysAgo, [{ id: "1", createdAt: eightDaysAgo - 1000, updatedAt: eightDaysAgo - 1000 }], now),
    false,
  );
});

test("NronSecurity: PBKDF2 app lock and AES-256-GCM encrypted backup round-trip", async () => {
  const { NronSecurity: S } = loadScript("src/js/security.js");

  await assert.rejects(() => S.hashPassphrase("123"), /۴ نویسه/);
  const lock = await S.hashPassphrase("رمز-آزمایشی-۱۲۳");
  assert.equal(await S.verifyPassphrase("رمز-آزمایشی-۱۲۳", lock), true);
  assert.equal(await S.verifyPassphrase("غلط", lock), false);

  const sample = {
    app: "Nron Editor",
    schema: 2,
    tabs: [{ id: "1", title: "داستان شب", content: "<p>سلام دنیا</p>" }],
  };
  const enc = await S.encryptJson(sample, "secret-pass-99");
  assert.equal(enc.encrypted, true);
  assert.equal(enc.alg, "AES-256-GCM");
  assert.ok(!enc.ciphertext.includes("داستان"));

  const dec = await S.decryptJson(enc, "secret-pass-99");
  assert.deepEqual(JSON.parse(JSON.stringify(dec)), sample);

  await assert.rejects(() => S.decryptJson(enc, "wrong-pass"), /رمز عبور نادرست/);

  // Tampered ciphertext rejected
  const tampered = { ...enc, ciphertext: enc.ciphertext.slice(0, -4) + "AAAA" };
  await assert.rejects(() => S.decryptJson(tampered, "secret-pass-99"), /رمز عبور نادرست/);

  // Excessive iterations DoS guard
  await assert.rejects(
    () => S.decryptJson({ ...enc, iter: 99999999 }, "secret-pass-99"),
    /معتبر نیست/,
  );
});
