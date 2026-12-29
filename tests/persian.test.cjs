const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const Virastar = require("virastar");
const nspell = require("nspell");
const fflate = require("fflate");

const ROOT = path.resolve(__dirname, "..");

function loadPersian() {
  const ctx = {
    window: {
      NronVirastar: Virastar,
      NronSpellEngine: nspell,
    },
    NronZip: fflate,
    TextDecoder,
    console,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(
    fs.readFileSync(path.join(ROOT, "src/js/persian.js"), "utf8"),
    ctx,
  );
  return ctx.window.NronPersian;
}

test("NronPersian.cleanText fixes Arabic yeh/kaf, ZWNJ, quotes and preserves URLs/English", () => {
  const P = loadPersian();
  const out = P.cleanText('سلام , من می روم به خانه ها و "كتاب ياد" 123 https://example.com/a-b');
  assert.ok(out.includes("می\u200cروم"), `Expected ZWNJ in می\u200cروم, got: ${out}`);
  assert.ok(out.includes("خانه\u200cها"), `Expected ZWNJ in خانه\u200cها, got: ${out}`);
  assert.ok(out.includes("«کتاب یاد»"), `Expected Persian quotes & kaf/yeh, got: ${out}`);
  assert.ok(out.includes("https://example.com/a-b"), "URL must stay intact");

  // Pure English text stays untouched
  assert.equal(P.cleanText('Hello, "world" 123?'), 'Hello, "world" 123?');
  // Inline mode preserves boundary spaces between DOM nodes
  assert.equal(P.cleanText(" می روم ", { inline: true }), " می\u200cروم ");
});

test("NronPersian.checkSpelling uses compressed fa.aff.gz + fa.dic.gz accurately", async () => {
  const P = loadPersian();
  const aff = zlib.gunzipSync(
    fs.readFileSync(path.join(ROOT, "src/assets/dict/fa.aff.gz")),
  ).toString("utf8");
  const dic = zlib.gunzipSync(
    fs.readFileSync(path.join(ROOT, "src/assets/dict/fa.dic.gz")),
  ).toString("utf8");

  const loader = async () => ({ aff, dic });
  const issues = await P.checkSpelling("سلام کتابخانه نویسنده کطاب سلاام", {
    loader,
  });
  const words = issues.map((i) => i.word);
  assert.ok(!words.includes("سلام"), "سلام should be valid");
  assert.ok(!words.includes("نویسنده"), "نویسنده should be valid");
  assert.ok(words.includes("کطاب") || words.includes("سلاام"), "Misspelled word must be detected");
  const typo = issues.find((i) => i.word === "کطاب" || i.word === "سلاام");
  assert.ok(typo.suggestions.length > 0, "Typo should include suggestions");

  const withCustom = await P.checkSpelling("کطاب سلاام", {
    loader,
    customWords: ["کطاب", "سلاام"],
  });
  assert.equal(withCustom.length, 0, "Custom dictionary words must be accepted");
});

test("NronPersian.analyzeReadability detects repeats, overused words, and long sentences", () => {
  const P = loadPersian();
  const longSentence = Array(40).fill("داستان").join(" ");
  const report = P.analyzeReadability(
    "کتاب کتاب خواندم. نویسنده نویسنده نوشت. " + longSentence,
  );
  assert.ok(report.consecutiveRepeats.includes("کتاب"));
  assert.ok(report.overused.some((o) => o.word === "داستان" && o.count >= 40));
  assert.equal(report.longSentences.length, 1);
  assert.ok(report.longSentences[0].words >= 35);
});
