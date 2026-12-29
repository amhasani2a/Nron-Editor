// مسیر فایل: tests/ui/smoke.spec.cjs
const { test, expect } = require("@playwright/test");

test("Nron Editor v0.2.0 initializes cleanly without console errors", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto("/");
  await page.waitForFunction(() => document.body.dataset.ready === "true");
  await expect(page.locator("#visual-editor")).toBeVisible();
  await expect(page.locator(".brand-name")).toHaveText("Nron");

  // 8 authentic Persian OFL fonts registered in toolbar select
  const extraFonts = await page.locator("#font-select option[data-extra-font]").count();
  expect(extraFonts).toBe(8);
  expect(errors).toEqual([]);
});

test("Persian Virastar cleanup, offline spellcheck, editorial blocks, DOCX & Telegram exports work end-to-end", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => document.body.dataset.ready === "true");

  const result = await page.evaluate(async () => {
    const ed = document.getElementById("visual-editor");
    ed.innerHTML =
      '<h1>فصل اول</h1>' +
      '<p>سلام , من <b>می روم</b> به خانه ها "كتاب ياد" و کطاب.</p>' +
      '<p>Hello English paragraph with <code>const x = 1;</code></p>' +
      '<ul><li>مورد اول</li><li>مورد دوم</li></ul>' +
      '<table><tbody><tr><td>ستون ۱</td><td>ستون ۲</td></tr></tbody></table>' +
      '<div class="nron-poem"><div class="nron-bayt"><span class="nron-hemistich">بنی آدم اعضای یک پیکرند</span><span class="nron-hemistich">که در آفرینش ز یک گوهرند</span></div></div>' +
      '<p>متن با پانویس<sup class="nron-fn" title="منبع: گلستان سعدی">[*]</sup></p>' +
      '<aside class="nron-note">این یادداشت نباید چاپ شود</aside>';

    // 1. Safety allowlist keeps nron-* classes while stripping evil classes/scripts
    const sanitized = NronSafety.html(
      ed.innerHTML + '<p class="evil-class"><script>alert(1)</script>متن امن</p>',
    );
    const hasPoem = sanitized.includes('class="nron-poem"');
    const hasFn = sanitized.includes('class="nron-fn"');
    const hasNote = sanitized.includes('class="nron-note"');
    const strippedEvil = !sanitized.includes("evil-class") && !sanitized.includes("<script");

    // 2. DOM-safe Virastar cleanup preserves <b> and <code>
    const changed = NronPersian.cleanDom(ed);
    const htmlAfterClean = ed.innerHTML;

    // 3. Offline Hunspell Persian spellcheck
    const spellIssues = await NronPersian.checkSpelling(ed.innerText);

    // 4. Upgraded DOCX export produces valid ZIP with styles, numbering, footnotes, bidiVisual, and strips .nron-note
    const docxBytes = NronFormats.docx({ title: "کتاب تست", content: ed.innerHTML });
    const docxFiles = NronZip.unzipSync(docxBytes);
    const dec = new TextDecoder();
    const docXml = dec.decode(docxFiles["word/document.xml"]);
    const hasStyles = Boolean(docxFiles["word/styles.xml"]);
    const hasNumbering = Boolean(docxFiles["word/numbering.xml"]);
    const hasFootnotes = Boolean(docxFiles["word/footnotes.xml"]);
    const hasBidiVisual = docXml.includes("<w:bidiVisual/>");
    const hasHeading1 = docXml.includes('w:val="Heading1"');
    const noteRemovedFromDocx = !docXml.includes("این یادداشت نباید چاپ شود");

    // 5. Telegram splitter
    const longBody = Array(40)
      .fill("<p>این یک پاراگراف نمونه فارسی برای آزمایش تقسیم خودکار پست تلگرام است.</p>")
      .join("");
    const tg = NronFormats.telegram({ title: "تست", content: longBody }, { maxChars: 500 });

    // 6. Multi-chapter EPUB
    const epubBytes = NronFormats.epub({
      title: "رمان نمونه",
      chapters: [
        { title: "فصل اول", content: "<p>متن فصل اول</p>" },
        { title: "فصل دوم", content: "<p>متن فصل دوم</p>" },
      ],
    });
    const epubFiles = NronZip.unzipSync(epubBytes);
    const epubChapters = Boolean(epubFiles["EPUB/chapter-1.xhtml"] && epubFiles["EPUB/chapter-2.xhtml"]);

    return {
      hasPoem,
      hasFn,
      hasNote,
      strippedEvil,
      changed,
      htmlAfterClean,
      spellWords: spellIssues.map((i) => i.word),
      hasStyles,
      hasNumbering,
      hasFootnotes,
      hasBidiVisual,
      hasHeading1,
      noteRemovedFromDocx,
      tgParts: tg.parts.length,
      tgMaxOk: tg.parts.every((p) => p.length <= 500),
      epubChapters,
    };
  });

  expect(result.hasPoem).toBe(true);
  expect(result.hasFn).toBe(true);
  expect(result.hasNote).toBe(true);
  expect(result.strippedEvil).toBe(true);
  expect(result.changed).toBeGreaterThan(0);
  expect(result.htmlAfterClean).toContain("<b>می\u200cروم</b>");
  expect(result.htmlAfterClean).toContain("خانه\u200cها");
  expect(result.htmlAfterClean).toContain("«کتاب یاد»");
  expect(result.htmlAfterClean).toContain("<code>const x = 1;</code>");
  expect(result.spellWords).toContain("کطاب");
  expect(result.hasStyles).toBe(true);
  expect(result.hasNumbering).toBe(true);
  expect(result.hasFootnotes).toBe(true);
  expect(result.hasBidiVisual).toBe(true);
  expect(result.hasHeading1).toBe(true);
  expect(result.noteRemovedFromDocx).toBe(true);
  expect(result.tgParts).toBeGreaterThan(1);
  expect(result.tgMaxOk).toBe(true);
  expect(result.epubChapters).toBe(true);

  // 7. Library modal renders Jalali date + streak banner
  await page.click("#btn-library");
  await expect(page.locator("#library-modal")).toBeVisible();
  await expect(page.locator(".streak-banner")).toContainText("عادت نوشتن");
  await page.click("#lib-close");

  // 8. Spellcheck modal opens and detects misspelled Persian word with suggestion chips
  await page.click("#btn-spell");
  await expect(page.locator("#spell-modal")).toBeVisible();
  await expect(page.locator("#spell-body")).toContainText("کطاب");
  await expect(page.locator("#spell-body .spell-chip").first()).toBeVisible();
  await page.click('#spell-modal [data-close="spell-modal"]');

  // 9. Telegram modal opens and shows character counter + copy button
  await page.click("#btn-export");
  await page.click('[data-export="telegram"]');
  await expect(page.locator("#telegram-modal")).toBeVisible();
  await expect(page.locator("#telegram-body .tg-part")).toHaveCount(1);
  await page.click('#telegram-modal [data-close="telegram-modal"]');

  // 10. Toolbar Persian font selection loads WOFF2 face cleanly
  await page.selectOption("#font-select", "sahel");
  await page.waitForFunction(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--editor-font")
      .includes("NronFont_sahel"),
  );

  // 11. Shift+Space inserts ZWNJ inside editor
  await page.click("#visual-editor");
  const beforeLen = await page.evaluate(
    () => (document.getElementById("visual-editor").innerText.match(/\u200c/g) || []).length,
  );
  await page.keyboard.press("Shift+Space");
  const afterLen = await page.evaluate(
    () => (document.getElementById("visual-editor").innerText.match(/\u200c/g) || []).length,
  );
  expect(afterLen).toBe(beforeLen + 1);
});
