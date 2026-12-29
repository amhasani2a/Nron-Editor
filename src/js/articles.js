const artState = { articles: [], activeId: null, scopeCurrent: false };
let artDOM = {};

window.addEventListener("DOMContentLoaded", async () => {
  artDOM = {
    tabs: document.getElementById("article-tabs"),
    viewer: document.getElementById("article-viewer"),
    modal: document.getElementById("article-modal"),
    title: document.getElementById("art-title"),
    content: document.getElementById("art-content"),
  };
  document
    .getElementById("btn-add-article")
    .addEventListener("click", () => artDOM.modal.classList.remove("hidden"));
  document
    .getElementById("btn-save-article")
    .addEventListener("click", saveNewArticle);

  const actions = document.querySelector("#source-panel .panel-head-actions");
  if (actions) {
    const scopeBtn = document.createElement("button");
    scopeBtn.className = "btn sm";
    scopeBtn.id = "btn-art-scope";
    scopeBtn.textContent = "همه";
    scopeBtn.title = "فیلتر منابع بر اساس پروژه فعلی";
    scopeBtn.onclick = () => {
      artState.scopeCurrent = !artState.scopeCurrent;
      scopeBtn.textContent = artState.scopeCurrent ? "این پروژه" : "همه";
      renderArticles();
    };
    actions.insertBefore(scopeBtn, actions.firstChild);
  }

  await window.dbReady;
  const saved = await dbGetAll("articles");
  if (saved && saved.length > 0) {
    artState.articles = saved;
    renderArticles();
    switchArticle(saved[0].id);
  } else {
    artDOM.viewer.innerHTML =
      '<div style="color:var(--text-dim);font-size:13px;">منبعی افزوده نشده.</div>';
  }
});

function currentCollection() {
  const tab =
    typeof activeTab === "function"
      ? activeTab()
      : state.tabs.find((t) => t.id === state.activeTabId);
  return (tab?.collection || "").trim();
}

function visibleArticles() {
  if (!artState.scopeCurrent) return artState.articles;
  const col = currentCollection();
  if (!col) return artState.articles;
  return artState.articles.filter(
    (a) => !a.collection || a.collection.trim() === col,
  );
}

async function saveNewArticle() {
  const t = artDOM.title.value.trim();
  const c = artDOM.content.value.trim();
  if (!t || !c) {
    toast("عنوان و متن لازم است");
    return;
  }
  const formatted = c
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => `<p>${escapeHtml(l)}</p>`)
    .join("");
  const newArt = {
    id: Date.now(),
    title: t,
    content: formatted,
    collection: currentCollection(),
  };
  artState.articles.push(newArt);
  await dbPut("articles", newArt);
  artDOM.title.value = "";
  artDOM.content.value = "";
  artDOM.modal.classList.add("hidden");
  renderArticles();
  switchArticle(newArt.id);
  toast("منبع ذخیره شد");
}

function escapeHtml(s) {
  return String(s || "").replace(
    /[&<>]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c],
  );
}

function renderArticles() {
  artDOM.tabs.innerHTML = "";
  visibleArticles().forEach((art) => {
    const t = document.createElement("div");
    t.className = `art-tab ${art.id === artState.activeId ? "active" : ""}`;
    t.innerHTML = `<span>${escapeHtml(art.title)}</span> <span class="del-art">×</span>`;
    t.addEventListener("click", (e) => {
      if (e.target.classList.contains("del-art")) deleteArticle(art.id);
      else switchArticle(art.id);
    });
    artDOM.tabs.appendChild(t);
  });
}

function switchArticle(id) {
  artState.activeId = id;
  const art = artState.articles.find((a) => a.id === id);
  if (!art) {
    artDOM.viewer.innerHTML =
      '<div style="color:var(--text-dim);font-size:13px;">منبعی انتخاب نشده.</div>';
    renderArticles();
    return;
  }
  artDOM.viewer.innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">` +
    `<h3>${escapeHtml(art.title)}</h3>` +
    `<button class="btn sm" id="btn-cite-article">نقل‌قول در متن</button></div>` +
    `${art.collection ? `<small style="color:var(--text-dim)">پروژه: ${escapeHtml(art.collection)}</small>` : ""}` +
    `<hr>${NronSafety.html(art.content)}`;
  document.getElementById("btn-cite-article")?.addEventListener("click", () => {
    if (state.isSourceMode) return;
    const plain = NronSafety.text(art.content).trim().slice(0, 600);
    executeCommand(
      "insertHTML",
      `<blockquote>${escapeHtml(plain)}</blockquote><p></p>`,
    );
    toast("نقل‌قول در سند درج شد");
  });
  renderArticles();
}

async function deleteArticle(id) {
  artState.articles = artState.articles.filter((a) => a.id !== id);
  await dbDelete("articles", id);
  if (artState.articles.length > 0) switchArticle(artState.articles[0].id);
  else switchArticle(null);
}
