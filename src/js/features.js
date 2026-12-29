window.addEventListener("DOMContentLoaded", () => {
  const $ = (id) => document.getElementById(id);
  const editor = DOM.visualEditor || $("visual-editor");

  const escapeHtml = (s) =>
    (s || "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const stripHtml = (html) => {
    const d = document.createElement("div");
    d.innerHTML = html || "";
    return (d.innerText || d.textContent || "").replace(/\s+/g, " ").trim();
  };
  const norm = (s) =>
    (s || "")
      .replace(/\u064A/g, "\u06CC")
      .replace(/\u0643/g, "\u06A9")
      .replace(
        /[\u0660-\u0669]/g,
        (d) =>
          "\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9"[
            d.charCodeAt(0) - 0x0660
          ],
      )
      .toLowerCase();

  const gModal = $("gsearch-modal"),
    gInput = $("gsearch-input"),
    gResults = $("gsearch-results");

  function openGsearch() {
    if (!gModal) return;
    gModal.classList.remove("hidden");
    gInput.value = "";
    gResults.innerHTML =
      '<div class="gs-empty">عبارتی برای جستجو بنویسید</div>';
    setTimeout(() => gInput.focus(), 60);
  }

  async function runGlobalSearch() {
    const q = (gInput.value || "").trim();
    gResults.innerHTML = "";
    if (!q) {
      gResults.innerHTML =
        '<div class="gs-empty">عبارتی برای جستجو بنویسید</div>';
      return;
    }
    await saveCurrentTab();
    const nq = norm(q);
    let total = 0;
    for (const header of state.tabs) {
      const tab = header._lazy ? await dbGet("tabs", header.id) : header;
      const text = stripHtml(tab.content);
      const hay = norm(text);
      const inTitle = norm(tab.title).indexOf(nq) !== -1;
      const idx = hay.indexOf(nq);
      if (idx === -1 && !inTitle) continue;
      const count =
        (await NronCore.searchInHtml(hay, nq)).length || (inTitle ? 1 : 0);
      const pos = idx === -1 ? 0 : idx;
      const snippet = text.slice(Math.max(0, pos - 24), pos + 40) || "بدون متن";
      const item = document.createElement("div");
      item.className = "gs-item";
      item.innerHTML =
        '<div class="gs-title">' +
        escapeHtml(tab.title || "بی‌نام") +
        '<span class="gs-count">' +
        toFa(count) +
        "</span></div>" +
        '<div class="gs-snip">…' +
        escapeHtml(snippet) +
        "…</div>";
      item.addEventListener("click", async () => {
        gModal.classList.add("hidden");
        await switchTab(tab.id);
        if (typeof toggleFind === "function") {
          toggleFind(true);
          const fi = $("find-input");
          if (fi) {
            fi.value = q;
            if (typeof runFind === "function") runFind();
          }
        }
      });
      gResults.appendChild(item);
      total++;
    }
    if (!total)
      gResults.innerHTML = '<div class="gs-empty">نتیجه‌ای پیدا نشد</div>';
  }

  if ($("btn-gsearch")) $("btn-gsearch").addEventListener("click", openGsearch);
  if (gInput) {
    let gt;
    gInput.addEventListener("input", () => {
      clearTimeout(gt);
      gt = setTimeout(runGlobalSearch, 180);
    });
    gInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") gModal.classList.add("hidden");
    });
  }
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      e.shiftKey &&
      (e.key === "F" || e.key === "f")
    ) {
      e.preventDefault();
      openGsearch();
    }
  });

  function cleanupCurrentDoc() {
    if (state.isSourceMode) {
      toast("در حالت سورس انجام نمی‌شود");
      return;
    }
    window.trackChange && window.trackChange("پیش از ویراستار فارسی");
    const changed = window.NronPersian
      ? NronPersian.cleanDom(editor)
      : 0;
    saveCurrentTab();
    updateStats();
    if (changed) window.trackChange && window.trackChange("ویراستار فارسی");
    toast(
      changed
        ? "✔ ویراستاری شد (" + toFa(changed) + " بخش)"
        : "موردی برای اصلاح نبود",
    );
  }
  window.cleanupCurrentDoc = cleanupCurrentDoc;
  if ($("btn-cleanup"))
    $("btn-cleanup").addEventListener("click", cleanupCurrentDoc);

  function replaceWordInEditor(fromWord, toWord) {
    if (!editor || state.isSourceMode) return 0;
    const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = w.nextNode())) nodes.push(n);
    const escaped = fromWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\u0621-\\u064a\\u067e\\u0686\\u0698\\u06a9\\u06af\\u06cc\\u200c])${escaped}(?![\\u0621-\\u064a\\u067e\\u0686\\u0698\\u06a9\\u06af\\u06cc\\u200c])`, "g");
    let count = 0;
    for (const node of nodes) {
      const before = node.nodeValue || "";
      const after = before.replace(re, () => {
        count++;
        return toWord;
      });
      if (after !== before) node.nodeValue = after;
    }
    if (count) {
      window.trackChange && window.trackChange("اصلاح املا: " + toWord);
      saveCurrentTab();
      updateStats();
    }
    return count;
  }

  async function openSpellModal() {
    const modal = $("spell-modal");
    const body = $("spell-body");
    if (!modal || !body) return;
    modal.classList.remove("hidden");
    body.innerHTML = '<p class="muted">در حال بارگذاری واژه‌نامه آفلاین فارسی و بررسی متن…</p>';

    try {
      await window.dbReady;
      const savedDict = await dbGet("settings", "custom_dict");
      let customWords = Array.isArray(savedDict?.value) ? [...savedDict.value] : [];
      const text = state.isSourceMode
        ? NronSafety.text($("source-editor").value)
        : editor.innerText || "";
      const [issues, read] = await Promise.all([
        NronPersian.checkSpelling(text, { customWords }),
        Promise.resolve(NronPersian.analyzeReadability(text)),
      ]);

      body.innerHTML = "";
      const spellSec = document.createElement("div");
      spellSec.className = "spell-section";
      spellSec.innerHTML = `<h4>بررسی املایی فارسی (${toFa(issues.length)} مورد)</h4>`;
      if (!issues.length) {
        spellSec.innerHTML += '<p class="muted">✔ خطای املایی در متن پیدا نشد.</p>';
      } else {
        for (const item of issues) {
          const row = document.createElement("div");
          row.className = "spell-item";
          const wordEl = document.createElement("span");
          wordEl.className = "spell-word";
          wordEl.textContent = `${item.word}${item.count > 1 ? ` (×${toFa(item.count)})` : ""}`;
          row.appendChild(wordEl);

          for (const sug of item.suggestions) {
            const chip = document.createElement("button");
            chip.className = "spell-chip";
            chip.textContent = sug;
            chip.onclick = () => {
              const n = replaceWordInEditor(item.word, sug);
              row.remove();
              toast(n ? `«${item.word}» به «${sug}» تغییر یافت` : "موردی جایگزین نشد");
            };
            row.appendChild(chip);
          }

          const addBtn = document.createElement("button");
          addBtn.className = "btn sm";
          addBtn.textContent = "+ واژه‌نامه من";
          addBtn.onclick = async () => {
            if (!customWords.includes(item.normalized)) {
              customWords.push(item.normalized);
              await dbPut("settings", { key: "custom_dict", value: customWords.slice(-2000) });
            }
            row.remove();
            toast(`«${item.word}» به واژه‌نامه شخصی اضافه شد`);
          };
          row.appendChild(addBtn);
          spellSec.appendChild(row);
        }
      }
      body.appendChild(spellSec);

      const readSec = document.createElement("div");
      readSec.className = "spell-section";
      readSec.innerHTML = "<h4>گزارش خوانایی و تکیه‌کلام‌ها</h4>";
      if (read.consecutiveRepeats.length) {
        readSec.innerHTML += `<p><b>تکرار متوالی:</b> ${escapeHtml(read.consecutiveRepeats.join("، "))}</p>`;
      }
      if (read.overused.length) {
        readSec.innerHTML += `<p><b>واژه‌های پرتکرار:</b> ${read.overused.map((o) => `${escapeHtml(o.word)} (${toFa(o.count)})`).join(" · ")}</p>`;
      }
      if (read.longSentences.length) {
        readSec.innerHTML += `<p><b>جملات طولانی (۳۵+ کلمه):</b></p>` + read.longSentences.map((s) => `<div class="spell-item"><small>${toFa(s.words)} کلمه — ${escapeHtml(s.text)}</small></div>`).join("");
      }
      if (!read.consecutiveRepeats.length && !read.overused.length && !read.longSentences.length) {
        readSec.innerHTML += '<p class="muted">✔ خوانایی و تنوع واژگان متن مطلوب است.</p>';
      }
      body.appendChild(readSec);
    } catch (err) {
      body.innerHTML = `<p class="muted">خطا در اجرای غلط‌یاب: ${escapeHtml(err?.message || String(err))}</p>`;
    }
  }
  window.openSpellModal = openSpellModal;
  if ($("btn-spell")) $("btn-spell").addEventListener("click", openSpellModal);

  async function doBackup() {
    clearTimeout(typingTimer);
    await saveCurrentTab();
    const [tabs, articles, settings] = await Promise.all([
      dbGetAll("tabs"),
      dbGetAll("articles"),
      dbGetAll("settings"),
    ]);
    const fonts = [];
    if ($("backup-fonts").checked) {
      for (const f of await dbGetAll("fonts")) {
        let raw = "";
        for (const byte of new Uint8Array(f.data))
          raw += String.fromCharCode(byte);
        fonts.push({ ...f, data: btoa(raw) });
      }
    }
    let payload = {
      app: "Nron Editor",
      schema: 2,
      fonts,
      exportedAt: new Date().toISOString(),
      tabs,
      articles,
      settings,
    };
    const encrypt = Boolean($("backup-encrypt")?.checked);
    if (encrypt) {
      const vals = await askDialog(
        "رمزگذاری فایل پشتیبان (رمز فراموش‌شده قابل بازیابی نیست)",
        [
          { label: "رمز عبور (حداقل ۴ نویسه)", type: "password" },
          { label: "تکرار رمز عبور", type: "password" },
        ],
      );
      if (!vals) return;
      if (!vals[0] || vals[0].length < 4 || vals[0] !== vals[1]) {
        toast("رمز عبور معتبر نیست یا با تکرار آن برابر نیست");
        return;
      }
      payload = await NronSecurity.encryptJson(payload, vals[0]);
    }
    const name =
      "nron-backup-" +
      (encrypt ? "enc-" : "") +
      new Date().toISOString().slice(0, 10) +
      ".json";
    if (typeof saveOut === "function") {
      await saveOut(JSON.stringify(payload, null, 2), name, {
        mime: "application/json",
      });
      await dbPut("settings", { key: "last_backup_at", value: Date.now() });
    }
  }
  async function doRestore(file) {
    try {
      if (file.size > 60 * 1024 * 1024)
        throw new Error("حداکثر حجم پشتیبان ۶۰ مگابایت است");
      let data = JSON.parse(await file.text());
      if (data && data.encrypted === true) {
        const vals = await askDialog("فایل پشتیبان رمزگذاری شده است", [
          { label: "رمز عبور پشتیبان", type: "password" },
        ]);
        if (!vals || !vals[0]) return;
        data = await NronSecurity.decryptJson(data, vals[0]);
      }
      if (!data || !Array.isArray(data.tabs)) {
        toast("✖ فایل پشتیبان معتبر نیست");
        return;
      }
      const record = (r) =>
        r &&
        ["number", "string"].includes(typeof r.id) &&
        typeof r.title === "string" &&
        typeof r.content === "string" &&
        r.content.length <= 10000000;
      if (
        data.tabs.length > 1000 ||
        !data.tabs.every(record) ||
        !Array.isArray(data.articles || []) ||
        !(data.articles || []).every(record) ||
        !Array.isArray(data.settings || [])
      )
        throw new Error("ساختار پشتیبان معتبر نیست");
      if (data.fonts && (!Array.isArray(data.fonts) || data.fonts.length > 10))
        throw Error("فهرست فونت معتبر نیست");
      const fonts = [];
      let fontBytes = 0;
      for (const f of data.fonts || []) {
        if (
          !f ||
          typeof f.id !== "string" ||
          !/^user-[a-zA-Z0-9-]+$/.test(f.id) ||
          typeof f.name !== "string" ||
          typeof f.data !== "string" ||
          f.data.length > 7 * 1024 * 1024
        )
          throw Error("فونت پشتیبان معتبر نیست");
        const raw = atob(f.data);
        const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        fontBytes += bytes.length;
        if (bytes.length > 5 * 1024 * 1024 || fontBytes > 20 * 1024 * 1024)
          throw Error("فونت‌های پشتیبان بزرگ هستند");
        await new FontFace("BackupValidation", bytes.buffer).load();
        fonts.push({
          id: f.id,
          name: f.name.slice(0, 80),
          size: bytes.length,
          custom: true,
          data: bytes.buffer,
        });
      }
      const tabs = data.tabs.map((t) => ({
        id: t.id,
        title: t.title.slice(0, 200),
        content: NronSafety.html(t.content),
        archived: t.archived === true,
        collection:
          typeof t.collection === "string" ? t.collection.slice(0, 80) : "",
        order: Number.isFinite(Number(t.order)) ? Number(t.order) : undefined,
        updatedAt: Number(t.updatedAt) || 0,
        createdAt: Number(t.createdAt) || Date.now(),
        goal: Math.max(0, Math.min(100000, Number(t.goal) || 0)),
        history: (Array.isArray(t.history) ? t.history : [])
          .filter((h) => h && typeof h.content === "string")
          .slice(-100)
          .map((h) => ({
            id: Number(h.id) || Date.now(),
            time: String(h.time || "").slice(0, 80),
            action: String(h.action || "").slice(0, 100),
            content: NronSafety.html(h.content),
          })),
      }));
      const articles = (data.articles || []).map((a) => ({
        id: a.id,
        title: a.title.slice(0, 200),
        content: NronSafety.html(a.content),
        collection:
          typeof a.collection === "string" ? a.collection.slice(0, 80) : "",
      }));
      const validSetting = (s) =>
        s &&
        typeof s.key === "string" &&
        ((s.key === "theme" && ["dark", "light"].includes(s.value)) ||
          (s.key === "dir" && ["rtl", "ltr"].includes(s.value)) ||
          (s.key === "font_size" &&
            Number(s.value) >= 14 &&
            Number(s.value) <= 32) ||
          (s.key === "line_height" &&
            Number(s.value) >= 1.4 &&
            Number(s.value) <= 2.6) ||
          (s.key === "bg_opacity" &&
            Number(s.value) >= 0.2 &&
            Number(s.value) <= 1) ||
          (s.key === "typewriter" && typeof s.value === "boolean"));
      const settings = (data.settings || [])
        .filter(
          (s) =>
            validSetting(s) ||
            (s &&
              s.key === "user_templates" &&
              Array.isArray(s.value) &&
              s.value.length <= 100 &&
              s.value.every(NronWorkspaceModel.validTemplate)) ||
            (s &&
              s.key === "writing_look" &&
              ["paper", "ink", "mist", "forest", "sepia", "midnight"].includes(
                s.value,
              )) ||
            (s && s.key === "reduce_motion" && typeof s.value === "boolean") ||
            (s &&
              s.key === "writing_font" &&
              typeof s.value === "string" &&
              /^[a-zA-Z0-9-]{0,100}$/.test(s.value)) ||
            (s &&
              s.key === "pomodoro" &&
              s.value &&
              Number(s.value.work) >= 1 &&
              Number(s.value.work) <= 180 &&
              Number(s.value.break) >= 1 &&
              Number(s.value.break) <= 180) ||
            (s &&
              s.key === "pdf_page_size" &&
              ["A4", "roghi", "vaziri"].includes(s.value)) ||
            (s &&
              s.key === "custom_dict" &&
              Array.isArray(s.value) &&
              s.value.length <= 2000 &&
              s.value.every((w) => typeof w === "string" && w.length <= 60)) ||
            (s &&
              s.key === "writing_log" &&
              s.value &&
              typeof s.value === "object" &&
              !Array.isArray(s.value)),
        )
        .map((s) =>
          s.key === "user_templates"
            ? {
                key: s.key,
                value: s.value.map((t) => ({
                  id: NronSafety.id(),
                  name: t.name,
                  content: NronSafety.html(t.content),
                })),
              }
            : s,
        );
      const yes = await askDialog(
        "بازیابی " +
          tabs.length +
          " سند؛ سندهای هم‌نام با شناسه یکسان جایگزین می‌شوند. ابتدا پشتیبان بگیرید.",
        [{ label: "برای تأیید بنویسید بله" }],
      );
      if (yes?.[0] !== "بله") return;
      clearTimeout(typingTimer);
      await saveCurrentTab();
      await dbImport({ tabs, articles, settings, fonts });
      toast("✔ بازیابی شد؛ در حال بارگذاری…");
      setTimeout(() => location.reload(), 800);
    } catch (e) {
      toast("✖ خطا در بازیابی: " + (e && e.message ? e.message : e));
    }
  }
  if ($("btn-backup")) $("btn-backup").addEventListener("click", doBackup);
  if ($("btn-restore"))
    $("btn-restore").addEventListener(
      "click",
      () => $("restore-input") && $("restore-input").click(),
    );
  if ($("restore-input"))
    $("restore-input").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (f) doRestore(f);
      e.target.value = "";
    });

  if ($("btn-snapshot"))
    $("btn-snapshot").addEventListener("click", () => {
      window.trackChange && window.trackChange("نسخه دستی");
      saveCurrentTab();
      window.renderHistory && window.renderHistory();
      toast("✔ نسخه ثبت شد");
    });

  const kbar = $("kbd-bar");
  const sourceEd = $("source-editor");
  const vv = window.visualViewport;
  if (window.__TAURI__ && /android/i.test(navigator.userAgent))
    document.documentElement.dataset.nativeAndroid = "true";

  let edFocused = false;
  let maxViewportHeight = vv ? vv.height : window.innerHeight;
  let wasKeyboardOpen = false;

  function exitTypingImmediate(blurActiveEditor = true) {
    edFocused = false;
    wasKeyboardOpen = false;
    if (blurActiveEditor) {
      if (document.activeElement === editor || document.activeElement === sourceEd) {
        document.activeElement.blur();
      }
      try {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) sel.removeAllRanges();
      } catch {}
    }
    placeKbar();
  }

  function placeKbar() {
    if (!kbar) return;
    const viewport = vv && vv.scale === 1 ? vv : null;
    const height = viewport ? viewport.height : window.innerHeight;
    const top = viewport ? viewport.offsetTop : 0;

    if (height > maxViewportHeight) {
      maxViewportHeight = height;
    }

    const totalShrink = Math.max(0, maxViewportHeight - height);
    const isKeyboardNowOpen = totalShrink > 110;

    // اگر کیبورد باز بوده و الان بسته شده (مثلاً با دکمه Back اندروید)، فوراً از حالت تایپ خارج شو
    if (wasKeyboardOpen && !isKeyboardNowOpen && edFocused) {
      exitTypingImmediate(true);
      return;
    }
    wasKeyboardOpen = isKeyboardNowOpen;

    const inset = Math.max(0, window.innerHeight - height - top);
    const show = window.innerWidth <= 860 && edFocused;
    document.body.classList.toggle("typing", show);
    document.documentElement.style.setProperty(
      "--viewport-height",
      height + "px",
    );
    document.documentElement.style.setProperty("--viewport-top", top + "px");
    document.documentElement.style.setProperty("--ime-inset", inset + "px");
    document.body.classList.toggle("ime-open", show && (inset > 100 || isKeyboardNowOpen));
    kbar.style.bottom = inset + "px";
    kbar.style.display = show ? "flex" : "none";
  }

  for (const field of [editor, sourceEd])
    if (field) {
      field.addEventListener("focus", () => {
        edFocused = true;
        placeKbar();
      });
      field.addEventListener("blur", (e) => {
        const next = e.relatedTarget;
        if (next && (next === editor || next === sourceEd || (kbar && kbar.contains(next)))) {
          return;
        }
        edFocused = false;
        placeKbar();
      });
    }

  // خروج فوری با لمس هر بخش خارج از ادیتور و نوار تایپ (مثل هدر یا تب‌ها)
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!edFocused) return;
      const t = e.target;
      if (
        (editor && editor.contains(t)) ||
        (sourceEd && sourceEd.contains(t)) ||
        (kbar && kbar.contains(t)) ||
        t.closest(".modal-overlay:not(.hidden)")
      ) {
        return;
      }
      exitTypingImmediate(true);
    },
    true,
  );

  if (vv) {
    vv.addEventListener("resize", placeKbar);
    vv.addEventListener("scroll", placeKbar);
  }
  window.addEventListener("resize", placeKbar);
  placeKbar();

  if (kbar) {
    kbar.addEventListener("pointerdown", (e) => e.preventDefault());
    kbar.addEventListener("mousedown", (e) => e.preventDefault());
    kbar.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.getAttribute("data-k");
        if (editor) editor.focus();
        if (k === "zwnj") window.insertZwnj?.();
        else if (k === "bold" || k === "italic" || k === "underline")
          executeCommand(k);
        else if (k === "h2") executeCommand("formatBlock", "h2");
        else if (k === "ul") executeCommand("insertUnorderedList");
        else if (k === "ol") executeCommand("insertOrderedList");
        else if (k === "link") insertLink();
        else if (k === "clean") cleanupCurrentDoc();
        else if (k === "undo") {
          document.execCommand("undo");
          scheduleSave();
        } else if (k === "redo") {
          document.execCommand("redo");
          scheduleSave();
        }
      }),
    );
  }

  window.exitTypingImmediate = exitTypingImmediate;

  // Local app lock (PBKDF2-SHA256)
  const lockOverlay = $("lock-overlay");
  const lockInput = $("lock-input");
  const lockError = $("lock-error");
  const lockUnlock = $("lock-unlock");
  const lockBtn = $("btn-app-lock");
  let activeLockRecord = null;

  function showLockScreen() {
    if (!lockOverlay || !activeLockRecord) return;
    lockOverlay.classList.remove("hidden");
    lockInput.value = "";
    lockError.classList.add("hidden");
    setTimeout(() => lockInput.focus(), 60);
  }

  async function tryUnlock() {
    if (!activeLockRecord) {
      lockOverlay?.classList.add("hidden");
      return;
    }
    const ok = await NronSecurity.verifyPassphrase(
      lockInput.value,
      activeLockRecord,
    );
    if (ok) {
      lockOverlay.classList.add("hidden");
      lockInput.value = "";
      lockError.classList.add("hidden");
    } else {
      lockError.textContent = "رمز عبور نادرست است.";
      lockError.classList.remove("hidden");
      lockInput.select();
    }
  }
  lockUnlock?.addEventListener("click", tryUnlock);
  lockInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") tryUnlock();
  });

  function updateLockBtnLabel() {
    if (!lockBtn) return;
    lockBtn.textContent = activeLockRecord
      ? "مدیریت / حذف قفل محلی برنامه (فعال)"
      : "تنظیم قفل محلی برنامه";
  }

  async function manageAppLock() {
    if (activeLockRecord) {
      const vals = await askDialog(
        "قفل برنامه فعال است. رمز فعلی را وارد کنید (رمز جدید را خالی بگذارید تا قفل حذف شود)",
        [
          { label: "رمز عبور فعلی", type: "password" },
          { label: "رمز جدید (اختیاری)", type: "password" },
        ],
      );
      if (!vals) return;
      const ok = await NronSecurity.verifyPassphrase(vals[0], activeLockRecord);
      if (!ok) {
        toast("رمز عبور فعلی نادرست است");
        return;
      }
      if (!vals[1]) {
        await dbDelete("settings", "app_lock");
        activeLockRecord = null;
        updateLockBtnLabel();
        toast("قفل برنامه حذف شد");
        return;
      }
      if (vals[1].length < 4) {
        toast("رمز عبور جدید باید حداقل ۴ نویسه باشد");
        return;
      }
      activeLockRecord = await NronSecurity.hashPassphrase(vals[1]);
      await dbPut("settings", { key: "app_lock", value: activeLockRecord });
      updateLockBtnLabel();
      toast("رمز قفل برنامه تغییر کرد");
    } else {
      const vals = await askDialog("تنظیم قفل محلی برنامه", [
        { label: "رمز عبور (حداقل ۴ نویسه)", type: "password" },
        { label: "تکرار رمز عبور", type: "password" },
      ]);
      if (!vals) return;
      if (!vals[0] || vals[0].length < 4 || vals[0] !== vals[1]) {
        toast("رمز عبور معتبر نیست یا با تکرار برابر نیست");
        return;
      }
      activeLockRecord = await NronSecurity.hashPassphrase(vals[0]);
      await dbPut("settings", { key: "app_lock", value: activeLockRecord });
      updateLockBtnLabel();
      toast("قفل محلی برنامه فعال شد");
    }
  }
  lockBtn?.addEventListener("click", manageAppLock);

  (async () => {
    await window.dbReady;
    const rec = await dbGet("settings", "app_lock");
    if (rec?.value?.hash && rec?.value?.salt) {
      activeLockRecord = rec.value;
      showLockScreen();
    }
    updateLockBtnLabel();
  })();

  window.NronLock = {
    lockNow() {
      if (activeLockRecord) showLockScreen();
      else manageAppLock();
    },
    manage: manageAppLock,
  };
});
