window.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-export]").forEach((b) =>
    b.addEventListener("click", () => doExport(b.getAttribute("data-export"))),
  );
});

function activeTab() {
  return state.activeTabId
    ? state.tabs.find((t) => t.id === state.activeTabId) || null
    : null;
}

function sanitize(name) {
  return (name || "document").replace(/[\\/:*?"<>|]/g, "_").trim() || "document";
}

function extFilter(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  const label =
    { md: "Markdown", html: "HTML", txt: "Text", docx: "Word", epub: "EPUB" }[
      ext
    ] || "File";
  return [{ name: label, extensions: [ext] }];
}

const isAndroid = () => /android/i.test(navigator.userAgent || "");

const PAGE_SIZES = {
  A4: "A4",
  roghi: "145mm 215mm",
  vaziri: "170mm 240mm",
};

async function saveOut(data, name, opts = {}) {
  const T = window.__TAURI__ ? window.NronNative : null;
  if (T && T.fs) {
    const fs = T.fs,
      dlg = T.dialog;
    try {
      const path = dlg?.save
        ? await dlg.save({ defaultPath: name, filters: extFilter(name) })
        : null;
      if (dlg?.save && path == null) {
        toast("ذخیره لغو شد");
        return;
      }
      if (path) {
        opts.binary
          ? await fs.writeFile(path, data)
          : await fs.writeTextFile(path, data);
        toast("✔ ذخیره شد:\n" + path);
        return;
      }
      throw new Error("انتخاب محل ذخیره در این دستگاه در دسترس نیست");
    } catch (e) {
      toast("خطا در ذخیره: " + (e?.message || e));
      throw e;
    }
  }
  const blob = new Blob(
    [data],
    opts.binary ? {} : { type: opts.mime || "text/plain" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast("دریافت فایل آغاز شد: " + name);
}

async function doExport(kind) {
  clearTimeout(typingTimer);
  await saveCurrentTab();
  const tab = activeTab();
  if (!tab) {
    toast("سندی باز نیست");
    return;
  }
  if (["html", "epub", "pdf"].includes(kind)) await NronExportFont.load();
  const title = sanitize(tab.title);
  document.querySelector(".dropdown")?.classList.remove("open");

  switch (kind) {
    case "pdf":
      return exportPDF(tab, title);
    case "docx":
      return exportDOCX(tab, title);
    case "epub":
      return exportEPUB(tab, title);
    case "telegram":
      return exportTelegram(tab);
    case "md":
      return saveOut(
        await NronCore.htmlToMarkdown(NronFormats.stripNotesHtml(tab.content)),
        title + ".md",
        { mime: "text/markdown" },
      );
    case "html":
      return saveOut(pageHtml(tab), title + ".html", { mime: "text/html" });
    case "txt":
      return saveOut(
        "\ufeff" + NronSafety.text(NronFormats.stripNotesHtml(tab.content)),
        title + ".txt",
        { mime: "text/plain" },
      );
  }
}

function currentPageSizeCss() {
  const key = document.documentElement.dataset.pageSize || "A4";
  return PAGE_SIZES[key] || "A4";
}

function pageHtml(tabOrBook) {
  const pageSize = currentPageSizeCss();
  const isBook = Array.isArray(tabOrBook?.chapters);
  const title = tabOrBook?.title || "سند";
  const body = isBook
    ? tabOrBook.chapters
        .map(
          (ch, idx) =>
            `<article class="${idx > 0 ? "book-chapter" : ""}"><h1>${escapeText(ch.title || "")}</h1>${NronFormats.renderFootnotesHtml(ch.content)}</article>`,
        )
        .join("")
    : NronFormats.renderFootnotesHtml(tabOrBook.content);
  return (
    `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${escapeText(title)}</title>` +
    `<style>${window.NronExportFont?.css || ""}` +
    `@page{size:${pageSize};margin:20mm;@bottom-center{content:counter(page,persian);font-family:NronExport,'Vazirmatn',Tahoma,sans-serif;font-size:10pt}}` +
    `body{font-family:NronExport,'Vazirmatn',Tahoma,sans-serif;direction:rtl;line-height:1.9;font-size:16px;max-width:800px;margin:auto;padding:24px}` +
    `p,li,h1,h2,h3,blockquote{unicode-bidi:plaintext}p,li{white-space:pre-wrap}pre,code{direction:ltr;text-align:left;unicode-bidi:isolate}` +
    `img{max-width:100%}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #ccc;padding:6px 8px}` +
    `.nron-poem{margin:1em 0}.nron-bayt{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:.35em 0}.nron-hemistich{text-align:justify;text-align-last:justify}` +
    `.nron-fn{font-size:.75em;vertical-align:super}.export-footnotes{margin-top:24px;font-size:.9em}.nron-note{display:none!important}.book-chapter{page-break-before:always}` +
    `</style></head><body>${body}</body></html>`
  );
}

function exportPDF(tab, title) {
  if (window.__TAURI__ && isAndroid()) {
    saveOut(pageHtml(tab), title + ".html", { mime: "text/html" });
    toast("فایل آمادهٔ چاپ ذخیره شد. در مرورگر باز کن ← Print ← Save as PDF");
    return;
  }
  const original = document.title;
  document.title = tab.title;
  window.print();
  setTimeout(() => {
    document.title = original;
  }, 500);
}

async function exportDOCX(tab, title) {
  await saveOut(NronFormats.docx(tab), title + ".docx", { binary: true });
}

async function exportEPUB(tab, title) {
  await saveOut(NronFormats.epub(tab), title + ".epub", { binary: true });
}

async function copyText(str) {
  try {
    await navigator.clipboard.writeText(str);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function exportTelegram(tab) {
  const modal = document.getElementById("telegram-modal");
  const body = document.getElementById("telegram-body");
  if (!modal || !body) return;
  let maxChars = 4096;

  function render() {
    const res = NronFormats.telegram(tab, { maxChars });
    body.innerHTML = "";

    const controls = document.createElement("div");
    controls.className = "seg";
    controls.style.marginBottom = "12px";
    for (const [val, label] of [
      [4096, "پیام تلگرام (۴۰۹۶ نویسه)"],
      [1024, "کپشن تصویر/ویدیو (۱۰۲۴ نویسه)"],
    ]) {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = maxChars === val ? "active" : "";
      b.onclick = () => {
        maxChars = val;
        render();
      };
      controls.appendChild(b);
    }
    body.appendChild(controls);

    const meta = document.createElement("p");
    meta.className = "muted";
    meta.style.marginBottom = "12px";
    meta.textContent = `کل متن: ${toFa(res.totalChars)} نویسه · تعداد پارت: ${toFa(res.parts.length)}`;
    body.appendChild(meta);

    if (!res.parts.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "متنی برای کپی در تلگرام وجود ندارد.";
      body.appendChild(empty);
      return;
    }

    res.parts.forEach((part, idx) => {
      const card = document.createElement("div");
      card.className = "tg-part";
      const head = document.createElement("div");
      head.className = "tg-part-head";
      const lbl = document.createElement("span");
      lbl.textContent = `پارت ${toFa(idx + 1)} از ${toFa(res.parts.length)} (${toFa(part.length)} نویسه)`;
      const copyBtn = document.createElement("button");
      copyBtn.className = "btn sm btn-primary";
      copyBtn.textContent = "کپی";
      copyBtn.onclick = async () => {
        await copyText(part);
        toast(`پارت ${toFa(idx + 1)} کپی شد`);
      };
      head.append(lbl, copyBtn);
      const pre = document.createElement("pre");
      pre.textContent = part;
      card.append(head, pre);
      body.appendChild(card);
    });
  }

  render();
  modal.classList.remove("hidden");
}

window.exportBook = async function (collectionName, kind) {
  clearTimeout(typingTimer);
  await saveCurrentTab();
  const headers = NronWorkspaceModel.chapters(state.tabs, collectionName);
  if (!headers.length) {
    toast("فصلی در این پروژه پیدا نشد");
    return;
  }
  const chapters = [];
  for (const h of headers) {
    const full = h._lazy ? await dbGet("tabs", h.id) : h;
    if (full) chapters.push(full);
  }
  if (["html", "epub"].includes(kind)) await NronExportFont.load();
  const book = { title: collectionName, chapters };
  const name = sanitize(collectionName);
  if (kind === "docx") {
    await saveOut(NronFormats.docx(book), name + ".docx", { binary: true });
  } else if (kind === "epub") {
    await saveOut(NronFormats.epub(book), name + ".epub", { binary: true });
  } else if (kind === "html") {
    await saveOut(pageHtml(book), name + ".html", { mime: "text/html" });
  } else if (kind === "md") {
    const parts = [];
    for (const ch of chapters) {
      parts.push(
        `# ${ch.title}\n\n` +
          (await NronCore.htmlToMarkdown(NronFormats.stripNotesHtml(ch.content))),
      );
    }
    await saveOut(parts.join("\n\n---\n\n"), name + ".md", {
      mime: "text/markdown",
    });
  }
};
