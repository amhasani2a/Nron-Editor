/* Persian editorial engine: Virastar DOM-safe cleanup, lazy offline Hunspell
   spellchecker (nspell + Lilak dictionary-fa), and readability analyzer. */
window.NronPersian = (() => {
  const FA_CHAR_RE = /[\u0600-\u06ff]/;
  const FA_WORD_RE = /[\u0621-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc\u200c]+/g;
  const STOP_WORDS = new Set([
    "و",
    "در",
    "به",
    "از",
    "که",
    "را",
    "با",
    "است",
    "این",
    "آن",
    "یک",
    "برای",
    "تا",
    "بر",
    "هم",
    "یا",
    "اما",
    "اگر",
    "بود",
    "شد",
    "می",
    "های",
    "ها",
    "خود",
    "من",
    "تو",
    "او",
    "ما",
    "شما",
    "آنها",
    "آن‌ها",
    "نیز",
    "هر",
    "چه",
    "باید",
    "شود",
    "کند",
    "کرد",
    "دارد",
    "اینکه",
    "چون",
    "پس",
    "ولی",
    "نه",
    "بی",
  ]);

  let virastarInstance = null;
  let virastarInlineInstance = null;
  let spellPromise = null;

  function getVirastar(inline = false) {
    const V = window.NronVirastar;
    if (!V) return null;
    if (inline) {
      if (!virastarInlineInstance) {
        virastarInlineInstance = new V({
          cleanup_begin_and_end: false,
          cleanup_line_breaks: false,
          decode_htmlentities: false,
          preserve_HTML: true,
          preserve_URIs: true,
          preserve_entities: true,
          preserve_nbsps: true,
        });
      }
      return virastarInlineInstance;
    }
    if (!virastarInstance) {
      virastarInstance = new V({
        decode_htmlentities: false,
        preserve_HTML: true,
        preserve_URIs: true,
        preserve_entities: true,
        preserve_nbsps: true,
      });
    }
    return virastarInstance;
  }

  function cleanText(text, { inline = false } = {}) {
    const src = String(text ?? "");
    if (!src || !FA_CHAR_RE.test(src)) return src;
    const v = getVirastar(inline);
    if (!v) return src;
    if (!inline) return v.cleanup(src);
    const lead = src.match(/^[ \t]+/)?.[0] || "";
    const trail = src.match(/[ \t]+$/)?.[0] || "";
    const core = src.slice(lead.length, src.length - trail.length);
    if (!core) return src;
    return lead + v.cleanup(core) + trail;
  }

  function isSkippedElement(node) {
    let el = node?.parentElement;
    while (el) {
      const tag = el.tagName;
      if (tag === "PRE" || tag === "CODE" || tag === "SCRIPT" || tag === "STYLE")
        return true;
      if (el.getAttribute("dir") === "ltr") return true;
      el = el.parentElement;
    }
    return false;
  }

  function cleanDom(rootEl) {
    if (!rootEl) return 0;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    let changed = 0;
    for (const node of nodes) {
      if (isSkippedElement(node)) continue;
      const before = node.nodeValue || "";
      if (!FA_CHAR_RE.test(before)) continue;
      const after = cleanText(before, { inline: true });
      if (after !== before) {
        node.nodeValue = after;
        changed++;
      }
    }
    return changed;
  }

  function normalizeForDict(word) {
    return String(word || "")
      .replace(/\u064a/g, "\u06cc")
      .replace(/\u0643/g, "\u06a9")
      .replace(/[\u064b-\u065f\u0670]/g, "")
      .replace(/^\u200c+|\u200c+$/g, "");
  }

  async function loadSpellChecker(customLoader) {
    if (spellPromise) return spellPromise;
    spellPromise = (async () => {
      if (!window.NronSpellEngine) {
        throw new Error("موتور غلط‌یاب در دسترس نیست");
      }
      let affText, dicText;
      if (typeof customLoader === "function") {
        ({ aff: affText, dic: dicText } = await customLoader());
      } else {
        const [affRes, dicRes] = await Promise.all([
          fetch("assets/dict/fa.aff.gz"),
          fetch("assets/dict/fa.dic.gz"),
        ]);
        if (!affRes.ok || !dicRes.ok) {
          throw new Error("واژه‌نامه فارسی بارگذاری نشد");
        }
        const dec = new TextDecoder("utf-8");
        affText = dec.decode(
          NronZip.gunzipSync(new Uint8Array(await affRes.arrayBuffer())),
        );
        dicText = dec.decode(
          NronZip.gunzipSync(new Uint8Array(await dicRes.arrayBuffer())),
        );
      }
      return window.NronSpellEngine({ aff: affText, dic: dicText });
    })().catch((err) => {
      spellPromise = null;
      throw err;
    });
    return spellPromise;
  }

  async function checkSpelling(
    text,
    { customWords = [], maxIssues = 60, loader } = {},
  ) {
    const spell = await loadSpellChecker(loader);
    const customSet = new Set(
      (Array.isArray(customWords) ? customWords : []).map(normalizeForDict),
    );
    const seen = new Map();
    const matches = String(text || "").match(FA_WORD_RE) || [];
    for (const raw of matches) {
      const w = normalizeForDict(raw);
      if (w.length < 2) continue;
      if (customSet.has(w)) continue;
      if (seen.has(w)) {
        seen.get(w).count++;
        continue;
      }
      if (spell.correct(w)) continue;
      // Also check without ZWNJ split compounds if both halves are valid words
      if (w.includes("\u200c")) {
        const parts = w.split("\u200c").filter(Boolean);
        if (parts.length > 1 && parts.every((p) => p.length < 2 || spell.correct(p))) {
          continue;
        }
      }
      if (seen.size >= maxIssues) break;
      seen.set(w, {
        word: raw,
        normalized: w,
        count: 1,
        suggestions: spell.suggest(w).slice(0, 5),
      });
    }
    return Array.from(seen.values());
  }

  function analyzeReadability(text) {
    const raw = String(text || "");
    const consecutiveRepeats = [];
    const wordSeq = raw.match(FA_WORD_RE) || [];
    const freq = new Map();

    for (let i = 0; i < wordSeq.length; i++) {
      const w = normalizeForDict(wordSeq[i]);
      if (w.length >= 2) {
        if (i > 0 && normalizeForDict(wordSeq[i - 1]) === w) {
          consecutiveRepeats.push(wordSeq[i]);
        }
        if (w.length >= 3 && !STOP_WORDS.has(w)) {
          freq.set(w, (freq.get(w) || 0) + 1);
        }
      }
    }

    const overused = Array.from(freq.entries())
      .filter(([, count]) => count >= 4)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([word, count]) => ({ word, count }));

    const sentences = raw
      .split(/[.!?؟\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const longSentences = sentences
      .map((s) => ({
        text: s.slice(0, 90) + (s.length > 90 ? "…" : ""),
        words: s.split(/\s+/).filter(Boolean).length,
      }))
      .filter((s) => s.words >= 35)
      .slice(0, 8);

    return {
      consecutiveRepeats: [...new Set(consecutiveRepeats)].slice(0, 12),
      overused,
      longSentences,
    };
  }

  return {
    cleanText,
    cleanDom,
    checkSpelling,
    analyzeReadability,
    normalizeForDict,
    _resetCache() {
      spellPromise = null;
    },
  };
})();
