/* Offline exporters: real OOXML DOCX (RTL, headings, lists, tables, poetry, footnotes),
   multi-chapter EPUB 3, and Telegram post/caption splitter. */
window.NronFormats = (() => {
  const xml = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&apos;",
        })[c],
    );
  const bytes = (s) => NronZip.strToU8(s);
  const toFaNum = (n) =>
    String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);

  const RTL_RE = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/;
  const LTR_RE = /[A-Za-z]/;

  function isRtlText(text, explicitDir) {
    if (explicitDir === "ltr") return false;
    if (explicitDir === "rtl") return true;
    const s = String(text || "");
    for (const ch of s) {
      if (RTL_RE.test(ch)) return true;
      if (LTR_RE.test(ch)) return false;
    }
    return true;
  }

  function cleanRoot(html) {
    const root = document.createElement("div");
    root.innerHTML = NronSafety.html(html);
    root.querySelectorAll(".nron-note").forEach((n) => n.remove());
    return root;
  }

  function stripNotesHtml(html) {
    return cleanRoot(html).innerHTML;
  }

  function renderFootnotesHtml(html) {
    const root = cleanRoot(html);
    const notes = [];
    root.querySelectorAll(".nron-fn").forEach((fn) => {
      const text = (fn.getAttribute("title") || fn.textContent || "").trim();
      if (!text) {
        fn.remove();
        return;
      }
      const num = notes.length + 1;
      notes.push({ num, text });
      fn.textContent = `[${toFaNum(num)}]`;
    });
    if (notes.length) {
      const sec = document.createElement("section");
      sec.className = "export-footnotes";
      const hr = document.createElement("hr");
      const ol = document.createElement("ol");
      for (const item of notes) {
        const li = document.createElement("li");
        li.textContent = item.text;
        ol.appendChild(li);
      }
      sec.append(hr, ol);
      root.appendChild(sec);
    }
    return root.innerHTML;
  }

  function docx(tabOrBook) {
    const chapters = Array.isArray(tabOrBook?.chapters)
      ? tabOrBook.chapters
      : [{ title: tabOrBook?.title || "سند", content: tabOrBook?.content || "" }];
    const isBook = Array.isArray(tabOrBook?.chapters);
    const footnotes = [];

    function runXml(text, opts = {}) {
      if (!text) return "";
      const parts =
        text.match(/[\u0600-\u06ff\u200c\u200d]+|[^\u0600-\u06ff\u200c\u200d]+/g) ||
        [];
      return parts
        .map((part) => {
          const rtl = RTL_RE.test(part);
          const font = opts.code ? "Courier New" : "Vazirmatn";
          return (
            `<w:r><w:rPr>` +
            `${opts.bold ? "<w:b/><w:bCs/>" : ""}` +
            `${opts.italic ? "<w:i/><w:iCs/>" : ""}` +
            `${opts.underline ? '<w:u w:val="single"/>' : ""}` +
            `${opts.strike ? "<w:strike/>" : ""}` +
            `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>` +
            `<w:lang w:val="en-US" w:bidi="fa-IR"/>` +
            `${rtl && !opts.code ? "<w:rtl/>" : ""}` +
            `</w:rPr><w:t xml:space="preserve">${xml(part)}</w:t></w:r>`
          );
        })
        .join("");
    }

    function inlineRuns(node, opts = {}) {
      if (node.nodeType === Node.TEXT_NODE) {
        return runXml(node.nodeValue, opts);
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      if (node.classList?.contains("nron-note")) return "";
      if (node.classList?.contains("nron-fn")) {
        const noteText = (
          node.getAttribute("title") ||
          node.textContent ||
          ""
        ).trim();
        if (!noteText) return "";
        const id = footnotes.length + 1;
        footnotes.push({ id, text: noteText });
        return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;
      }
      const tag = node.tagName;
      if (tag === "BR") return "<w:r><w:br/></w:r>";
      if (tag === "IMG") {
        return runXml(node.getAttribute("alt") || "[تصویر]", opts);
      }
      const next = {
        bold: opts.bold || /^(B|STRONG|TH)$/.test(tag),
        italic: opts.italic || /^(I|EM)$/.test(tag),
        underline: opts.underline || tag === "U",
        strike: opts.strike || /^(S|STRIKE|DEL)$/.test(tag),
        code: opts.code || tag === "CODE",
      };
      return Array.from(node.childNodes)
        .map((c) => inlineRuns(c, next))
        .join("");
    }

    function paragraphXml(innerRuns, { rtl = true, style = "", numId = 0, borderBottom = false } = {}) {
      const pPr = [
        style ? `<w:pStyle w:val="${style}"/>` : "",
        numId
          ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`
          : "",
        borderBottom
          ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="999999"/></w:pBdr>'
          : "",
        rtl ? '<w:bidi/><w:jc w:val="right"/>' : '<w:jc w:val="left"/>',
      ].join("");
      return `<w:p><w:pPr>${pPr}</w:pPr>${innerRuns}</w:p>`;
    }

    function poemTableXml(poemEl) {
      const bayts = Array.from(poemEl.querySelectorAll(".nron-bayt"));
      const rows = (bayts.length ? bayts : [poemEl])
        .map((bayt) => {
          const hems = Array.from(bayt.querySelectorAll(".nron-hemistich"));
          const h1 = hems[0] ? inlineRuns(hems[0]) : inlineRuns(bayt);
          const h2 = hems[1] ? inlineRuns(hems[1]) : "";
          const cell = (r) =>
            `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr>${paragraphXml(r, { rtl: true })}</w:tc>`;
          return `<w:tr>${cell(h1)}${cell(h2)}</w:tr>`;
        })
        .join("");
      return (
        `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="9000" w:type="dxa"/>` +
        `<w:tblBorders><w:top w:val="none"/><w:bottom w:val="none"/><w:left w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>` +
        `</w:tblPr>${rows}</w:tbl>`
      );
    }

    function tableXml(tblEl) {
      const rtl = isRtlText(tblEl.textContent, tblEl.getAttribute("dir"));
      const rows = Array.from(tblEl.querySelectorAll("tr"))
        .map((tr) => {
          const cells = Array.from(tr.children)
            .filter((c) => c.tagName === "TD" || c.tagName === "TH")
            .map((td) => {
              const cellRtl = isRtlText(td.textContent, td.getAttribute("dir"));
              return `<w:tc>${paragraphXml(inlineRuns(td), { rtl: cellRtl })}</w:tc>`;
            })
            .join("");
          return cells ? `<w:tr>${cells}</w:tr>` : "";
        })
        .join("");
      if (!rows) return "";
      const bdr = 'w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"';
      return (
        `<w:tbl><w:tblPr>${rtl ? "<w:bidiVisual/>" : ""}` +
        `<w:tblW w:w="9000" w:type="dxa"/>` +
        `<w:tblBorders><w:top ${bdr}/><w:bottom ${bdr}/><w:left ${bdr}/><w:right ${bdr}/><w:insideH ${bdr}/><w:insideV ${bdr}/></w:tblBorders>` +
        `</w:tblPr>${rows}</w:tbl>`
      );
    }

    function blockXml(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.nodeValue.trim();
        if (!t) return "";
        return paragraphXml(runXml(t), { rtl: isRtlText(t) });
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      if (node.classList?.contains("nron-note")) return "";
      if (node.classList?.contains("nron-poem")) return poemTableXml(node);

      const tag = node.tagName;
      if (tag === "HR") return paragraphXml("", { rtl: true, borderBottom: true });
      if (tag === "TABLE") return tableXml(node);
      if (tag === "UL" || tag === "OL") {
        const numId = tag === "UL" ? 1 : 2;
        return Array.from(node.children)
          .filter((c) => c.tagName === "LI")
          .map((li) =>
            paragraphXml(inlineRuns(li), {
              rtl: isRtlText(li.textContent, li.getAttribute("dir")),
              numId,
            }),
          )
          .join("");
      }
      if (tag === "PRE") {
        const lines = (node.textContent || "").split("\n");
        const runs = lines
          .map((l, i) => (i ? "<w:r><w:br/></w:r>" : "") + runXml(l, { code: true }))
          .join("");
        return paragraphXml(runs, { rtl: false, style: "Code" });
      }
      const styleMap = {
        H1: "Heading1",
        H2: "Heading2",
        H3: "Heading3",
        BLOCKQUOTE: "Quote",
      };
      const style = styleMap[tag] || "";
      const rtl = isRtlText(node.textContent, node.getAttribute("dir"));
      return paragraphXml(inlineRuns(node), { rtl, style });
    }

    const bodyParts = [];
    chapters.forEach((ch, idx) => {
      if (idx > 0) {
        bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      }
      const root = cleanRoot(ch.content);
      const firstH1 = root.querySelector("h1");
      if (isBook && ch.title && (!firstH1 || firstH1.textContent.trim() !== ch.title.trim())) {
        bodyParts.push(
          paragraphXml(runXml(ch.title, { bold: true }), {
            rtl: isRtlText(ch.title),
            style: "Heading1",
          }),
        );
      }
      const nodes = Array.from(root.childNodes);
      if (!nodes.length) {
        bodyParts.push(paragraphXml("", { rtl: true }));
      } else {
        for (const n of nodes) {
          const out = blockXml(n);
          if (out) bodyParts.push(out);
        }
      }
    });

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Vazirmatn" w:hAnsi="Vazirmatn" w:cs="Vazirmatn"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:bidi="fa-IR"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="340" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="140"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="38"/><w:szCs w:val="38"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="27"/><w:szCs w:val="27"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:right="480" w:left="240"/><w:pBdr><w:right w:val="single" w:sz="12" w:space="8" w:color="4C56B8"/></w:pBdr></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="444444"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:pPr><w:shd w:val="clear" w:fill="F2F4F7"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
      "</w:styles>";

    const numberingXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="right"/><w:pPr><w:ind w:right="420" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="right"/><w:pPr><w:ind w:right="420" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum>' +
      '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' +
      '<w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>' +
      "</w:numbering>";

    const hasFn = footnotes.length > 0;
    const files = {
      "[Content_Types].xml": bytes(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
          '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
          (hasFn
            ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>'
            : "") +
          "</Types>",
      ),
      "_rels/.rels": bytes(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          "</Relationships>",
      ),
      "word/_rels/document.xml.rels": bytes(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
          (hasFn
            ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'
            : "") +
          "</Relationships>",
      ),
      "word/styles.xml": bytes(stylesXml),
      "word/numbering.xml": bytes(numberingXml),
      "word/document.xml": bytes(
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          bodyParts.join("") +
          "<w:sectPr/></w:body></w:document>",
      ),
    };

    if (hasFn) {
      const fnBody = footnotes
        .map(
          (f) =>
            `<w:footnote w:id="${f.id}">${paragraphXml(
              '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' +
                runXml(" " + f.text),
              { rtl: isRtlText(f.text) },
            )}</w:footnote>`,
        )
        .join("");
      files["word/footnotes.xml"] = bytes(
        '<?xml version="1.0" encoding="UTF-8"?><w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
          '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
          fnBody +
          "</w:footnotes>",
      );
    }

    return NronZip.zipSync(files);
  }

  function epub(tabOrBook) {
    const chapters = Array.isArray(tabOrBook?.chapters)
      ? tabOrBook.chapters
      : [{ title: tabOrBook?.title || "سند", content: tabOrBook?.content || "" }];
    const bookTitle = xml(tabOrBook?.title || chapters[0]?.title || "سند");
    const assets = {};
    if (window.NronExportFont?.data)
      assets["EPUB/fonts/vazirmatn.woff2"] = NronExportFont.data;
    const imageItems = [];
    const manifestChapters = [];
    const spineItems = [];
    const navItems = [];
    let imgCounter = 0;

    const css =
      `${window.NronExportFont?.data ? "@font-face{font-family:NronExport;src:url(fonts/vazirmatn.woff2)}" : ""}` +
      "body{direction:rtl;text-align:start;line-height:1.9;font-family:NronExport,serif}" +
      "p,li{white-space:pre-wrap}pre,code{direction:ltr;text-align:left;unicode-bidi:isolate}" +
      ".nron-poem{margin:1em 0}.nron-bayt{display:flex;justify-content:space-between;gap:1.5em;margin:.4em 0}.nron-hemistich{flex:1}" +
      ".nron-fn{font-size:.75em;vertical-align:super}.export-footnotes{margin-top:2em;font-size:.9em}";

    chapters.forEach((ch, idx) => {
      const root = document.createElementNS(
        "http://www.w3.org/1999/xhtml",
        "div",
      );
      root.innerHTML = renderFootnotesHtml(ch.content);
      root.querySelectorAll("img").forEach((node) => {
        const data =
          /^data:image\/(png|jpeg|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(
            node.getAttribute("src") || "",
          );
        if (!data) {
          node.replaceWith(document.createTextNode(node.alt || "[تصویر]"));
          return;
        }
        try {
          const ext = data[1] === "jpeg" ? "jpg" : data[1];
          const id = imgCounter++;
          const name = `images/image-${id}.${ext}`;
          const raw = atob(data[2]);
          assets["EPUB/" + name] = Uint8Array.from(raw, (c) => c.charCodeAt(0));
          node.setAttribute("src", name);
          imageItems.push(
            `<item id="image-${id}" href="${name}" media-type="image/${data[1]}"/>`,
          );
        } catch {
          node.replaceWith(document.createTextNode(node.alt || "[تصویر]"));
        }
      });
      const href = chapters.length === 1 ? "content.xhtml" : `chapter-${idx + 1}.xhtml`;
      const itemId = chapters.length === 1 ? "content" : `ch-${idx + 1}`;
      const chTitle = xml(ch.title || `فصل ${toFaNum(idx + 1)}`);
      const body = new XMLSerializer().serializeToString(root);
      assets["EPUB/" + href] = bytes(
        `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="fa" dir="rtl"><head><title>${chTitle}</title><style>${css}</style></head><body>${body}</body></html>`,
      );
      manifestChapters.push(
        `<item id="${itemId}" href="${href}" media-type="application/xhtml+xml"/>`,
      );
      spineItems.push(`<itemref idref="${itemId}"/>`);
      navItems.push(`<li><a href="${href}">${chTitle}</a></li>`);
    });

    const uid = "urn:uuid:" + crypto.randomUUID();
    return NronZip.zipSync({
      mimetype: [bytes("application/epub+zip"), { level: 0 }],
      "META-INF/container.xml": bytes(
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ),
      "EPUB/package.opf": bytes(
        `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${uid}</dc:identifier><dc:title>${bookTitle}</dc:title><dc:language>fa</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, "Z")}</meta></metadata><manifest>${manifestChapters.join("")}<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${imageItems.join("")}${window.NronExportFont?.data ? '<item id="font" href="fonts/vazirmatn.woff2" media-type="font/woff2"/>' : ""}</manifest><spine page-progression-direction="rtl">${spineItems.join("")}</spine></package>`,
      ),
      ...assets,
      "EPUB/nav.xhtml": bytes(
        `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fa" dir="rtl"><head><title>${bookTitle}</title></head><body><nav epub:type="toc"><ol>${navItems.join("")}</ol></nav></body></html>`,
      ),
    });
  }

  function telegram(tab, { maxChars = 4096 } = {}) {
    const limit = Math.max(200, Math.min(4096, Number(maxChars) || 4096));
    const root = cleanRoot(tab?.content || "");
    const notes = [];

    function inlineText(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      if (node.classList?.contains("nron-note")) return "";
      if (node.classList?.contains("nron-fn")) {
        const t = (node.getAttribute("title") || node.textContent || "").trim();
        if (!t) return "";
        notes.push(t);
        return ` [${toFaNum(notes.length)}]`;
      }
      const tag = node.tagName;
      if (tag === "BR") return "\n";
      const inner = Array.from(node.childNodes).map(inlineText).join("");
      if (tag === "A") {
        const href = node.getAttribute("href") || "";
        return href && inner.trim() !== href ? `${inner} (${href})` : inner || href;
      }
      if (tag === "CODE") return "`" + inner + "`";
      return inner;
    }

    const blocks = [];
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.nodeValue.trim();
        if (t) blocks.push(t);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.classList?.contains("nron-note")) continue;
      if (node.classList?.contains("nron-poem")) {
        const bayts = Array.from(node.querySelectorAll(".nron-bayt")).map((b) =>
          Array.from(b.querySelectorAll(".nron-hemistich"))
            .map((h) => inlineText(h).trim())
            .filter(Boolean)
            .join("  /  "),
        );
        if (bayts.length) blocks.push(bayts.join("\n"));
        continue;
      }
      const tag = node.tagName;
      if (tag === "HR") {
        blocks.push("────────");
      } else if (tag === "UL") {
        const items = Array.from(node.children)
          .filter((c) => c.tagName === "LI")
          .map((li) => "• " + inlineText(li).trim())
          .filter((s) => s !== "• ");
        if (items.length) blocks.push(items.join("\n"));
      } else if (tag === "OL") {
        const items = Array.from(node.children)
          .filter((c) => c.tagName === "LI")
          .map((li, i) => `${toFaNum(i + 1)}. ${inlineText(li).trim()}`);
        if (items.length) blocks.push(items.join("\n"));
      } else if (tag === "BLOCKQUOTE") {
        const t = inlineText(node).trim();
        if (t) blocks.push("«" + t + "»");
      } else if (tag === "PRE") {
        const t = (node.textContent || "").trim();
        if (t) blocks.push("```\n" + t + "\n```");
      } else if (/^H[1-3]$/.test(tag)) {
        const t = inlineText(node).trim();
        if (t) blocks.push(`✦ ${t}`);
      } else {
        const t = inlineText(node).trim();
        if (t) blocks.push(t);
      }
    }

    if (notes.length) {
      blocks.push(
        "────────\n" +
          notes.map((n, i) => `[${toFaNum(i + 1)}] ${n}`).join("\n"),
      );
    }

    const fullText = blocks.join("\n\n").trim();
    if (!fullText) {
      return { parts: [], totalChars: 0, maxChars: limit };
    }
    if (fullText.length <= limit) {
      return { parts: [fullText], totalChars: fullText.length, maxChars: limit };
    }

    // Reserve room for part header like "— ۱۲/۱۲ —\n\n"
    const budget = Math.max(120, limit - 24);
    const rawParts = [];
    let current = "";

    const pushChunk = (chunk) => {
      let rest = chunk;
      while (rest.length > budget) {
        let cut = rest.lastIndexOf("\n", budget);
        if (cut < budget * 0.4) cut = rest.lastIndexOf(" ", budget);
        if (cut < budget * 0.3) cut = budget;
        rawParts.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) current = rest;
    };

    for (const blk of blocks) {
      if (!current) {
        if (blk.length <= budget) current = blk;
        else pushChunk(blk);
      } else if (current.length + 2 + blk.length <= budget) {
        current += "\n\n" + blk;
      } else {
        rawParts.push(current);
        current = "";
        if (blk.length <= budget) current = blk;
        else pushChunk(blk);
      }
    }
    if (current) rawParts.push(current);

    const total = rawParts.length;
    const parts = rawParts.map(
      (p, i) => `— ${toFaNum(i + 1)}/${toFaNum(total)} —\n\n${p}`,
    );
    return { parts, totalChars: fullText.length, maxChars: limit };
  }

  return {
    docx,
    epub,
    telegram,
    isRtlText,
    stripNotesHtml,
    renderFootnotesHtml,
  };
})();
