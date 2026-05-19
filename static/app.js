(function () {
  "use strict";

  const API = "/api";
  let editingId = null;
  let allPrompts = [];

  // ── DOM refs ─────────────────────────────────────
  const $search = document.getElementById("search-input");
  const $catFilter = document.getElementById("category-filter");
  const $list = document.getElementById("prompt-list");
  const $modal = document.getElementById("editor-modal");
  const $form = document.getElementById("prompt-form");
  const $modalTitle = document.getElementById("modal-title");
  const $fieldTitle = document.getElementById("field-title");
  const $fieldCat = document.getElementById("field-category");
  const $fieldTemplate = document.getElementById("field-template");
  const $varInputs = document.getElementById("variable-inputs");
  const $preview = document.getElementById("preview-output");
  const $cancelBtn = document.getElementById("cancel-btn");
  const $newBtn = document.getElementById("new-prompt-btn");

  // ── Category modal refs ───────────────────────────
  const $catsModal = document.getElementById("cats-modal");
  const $catsList = document.getElementById("cats-list");
  const $newCatName = document.getElementById("new-cat-name");
  const $addCatBtn = document.getElementById("add-cat-btn");
  const $closeCatsBtn = document.getElementById("close-cats-btn");
  const $manageCatsBtn = document.getElementById("manage-cats-btn");

  // ── Helpers ──────────────────────────────────────
  function esc(str) {
    const d = document.createElement("div");
    d.textContent = str;
    return d.innerHTML;
  }

  function parseVariables(template) {
    const re = /\{\{(\w+)\}\}/g;
    const vars = [];
    let m;
    while ((m = re.exec(template)) !== null) {
      if (!vars.includes(m[1])) vars.push(m[1]);
    }
    return vars;
  }

  function fillTemplate(template, values) {
    return template.replace(/\{\{(\w+)\}\}/g, (_, name) =>
      values[name] !== undefined && values[name] !== ""
        ? values[name]
        : "{{" + name + "}}"
    );
  }

  // ── API ──────────────────────────────────────────
  async function fetchJSON(url, opts) {
    const r = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
    if (r.status === 204) return null;
    return r.json();
  }

  // ── Load data ────────────────────────────────────
  async function loadCategories() {
    const cats = await fetchJSON(API + "/categories");
    $catFilter.innerHTML = '<option value="">All categories</option>';
    $fieldCat.innerHTML = '<option value="">Uncategorized</option>';
    cats.forEach(function (c) {
      $catFilter.innerHTML +=
        '<option value="' + c.id + '">' + esc(c.name) + "</option>";
      $fieldCat.innerHTML +=
        '<option value="' + c.id + '">' + esc(c.name) + "</option>";
    });
  }

  async function loadPrompts() {
    const params = new URLSearchParams();
    if ($search.value) params.set("q", $search.value);
    if ($catFilter.value) params.set("category_id", $catFilter.value);
    const data = await fetchJSON(API + "/prompts?" + params.toString());
    allPrompts = data || [];
    renderList();
  }

  // ── Category Management ───────────────────────────
  async function openCatsModal() {
    await loadCatsList();
    $catsModal.showModal();
  }

  async function loadCatsList() {
    const cats = await fetchJSON(API + "/categories");
    if (!cats.length) {
      $catsList.innerHTML = '<li class="empty-state"><p>No categories yet</p></li>';
      return;
    }
    $catsList.innerHTML = cats
      .map(function (c) {
        return (
          '<li>' +
          '<span class="cat-name">' +
          esc(c.name) +
          "</span>" +
          '<button class="btn btn-danger" onclick="window._app.deleteCat(' +
          c.id +
          ", '" +
          esc(c.name) +
          "')\">Delete</button>" +
          "</li>"
        );
      })
      .join("");
  }

  async function addCategory() {
    const name = $newCatName.value.trim();
    if (!name) return;
    const r = await fetch(API + "/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name }),
    });
    if (r.status === 409) {
      alert('Category "' + name + '" already exists.');
      return;
    }
    $newCatName.value = "";
    await loadCatsList();
    await loadCategories();
  }

  async function deleteCat(id, name) {
    if (!confirm('Delete category "' + name + '"? Prompts in this category will become uncategorized.')) return;
    await fetchJSON(API + "/categories/" + id, { method: "DELETE" });
    await loadCatsList();
    await loadCategories();
    await loadPrompts();
  }
  function renderList() {
    if (!allPrompts.length) {
      $list.innerHTML =
        '<div class="empty-state"><p>No prompts found. Create your first one!</p></div>';
      return;
    }
    $list.innerHTML = allPrompts
      .map(function (p) {
        const vars = Array.isArray(p.variables) ? p.variables : [];
        return (
          '<article class="prompt-card" data-id="' +
          p.id +
          '">' +
          '<div class="card-header">' +
          "<div>" +
          '<div class="card-title">' +
          esc(p.title) +
          "</div>" +
          (p.category_name
            ? '<span class="card-category">' + esc(p.category_name) + "</span>"
            : "") +
          "</div>" +
          '<div class="card-actions">' +
          '<button class="btn btn-primary btn-use" onclick="window._app.use(' +
          p.id +
          ')">Use</button>' +
          '<button class="btn btn-ghost" onclick="window._app.edit(' +
          p.id +
          ')">Edit</button>' +
          '<button class="btn btn-danger" onclick="window._app.remove(' +
          p.id +
          ')">Delete</button>' +
          "</div>" +
          "</div>" +
          '<div class="card-template">' +
          esc(p.template) +
          "</div>" +
          (vars.length
            ? '<div class="card-variables">' +
              vars
                .map(function (v) {
                  return '<span class="var-chip">{{' + esc(v) + "}}</span>";
                })
                .join("") +
              "</div>"
            : "") +
          "</article>"
        );
      })
      .join("");
  }

  // ── Use / Quick-Fill Modal ─────────────────────────
  const $useModal = document.getElementById("use-modal");
  const $useForm = document.getElementById("use-form");
  const $useModalTitle = document.getElementById("use-modal-title");
  const $useVarInputs = document.getElementById("use-variable-inputs");
  const $usePreview = document.getElementById("use-preview-output");
  const $useCancelBtn = document.getElementById("use-cancel-btn");
  const $copyBtn = document.getElementById("copy-btn");
  const $copyFeedback = document.getElementById("copy-feedback");

  let usePromptId = null;
  let useTemplate = "";
  let useVars = [];

  function openUseModal(prompt) {
    usePromptId = prompt.id;
    useTemplate = prompt.template;
    useVars = Array.isArray(prompt.variables) ? prompt.variables : [];
    $useModalTitle.textContent = "Use: " + prompt.title;
    renderUseVarInputs();
    updateUsePreview();
    $useModal.showModal();
  }

  function closeUseModal() {
    $useModal.close();
    $useForm.reset();
    usePromptId = null;
    useTemplate = "";
    useVars = [];
    $copyFeedback.textContent = "";
  }

  function renderUseVarInputs() {
    $useVarInputs.innerHTML = "";
    useVars.forEach(function (v) {
      const row = document.createElement("div");
      row.className = "var-input-row";
      row.innerHTML =
        '<span class="var-name">{{' +
        esc(v) +
        "}}</span>" +
        '<input type="text" placeholder="Enter ' +
        esc(v) +
        '…" data-var="' +
        esc(v) +
        '" oninput="window._app.updateUsePreview()">';
      $useVarInputs.appendChild(row);
    });
    if (!useVars.length) {
      $useVarInputs.innerHTML =
        '<p class="hint" style="margin:0">No variables in this prompt.</p>';
    }
  }

  function getUseValues() {
    const values = {};
    $useVarInputs.querySelectorAll("[data-var]").forEach(function (input) {
      values[input.dataset.var] = input.value;
    });
    return values;
  }

  function updateUsePreview() {
    $usePreview.textContent = fillTemplate(useTemplate, getUseValues());
  }

  async function copyToClipboard() {
    const resolved = fillTemplate(useTemplate, getUseValues());
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(resolved);
        showCopyFeedback();
        return;
      } catch (err) {
        // Clipboard API failed — fall through to fallback
      }
    }
    // Fallback for older browsers / non-HTTPS / denied permissions
    fallbackCopy(resolved);
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch (err) {
      $copyFeedback.textContent = "Copy failed — please copy manually";
      setTimeout(function () {
        $copyFeedback.textContent = "";
      }, 3000);
      document.body.removeChild(ta);
      return;
    }
    document.body.removeChild(ta);
    showCopyFeedback();
  }

  function showCopyFeedback() {
    $copyFeedback.textContent = "Copied!";
    setTimeout(function () {
      $copyFeedback.textContent = "";
    }, 2000);
  }

  async function use(id) {
    const prompt = await fetchJSON(API + "/prompts/" + id);
    openUseModal(prompt);
  }

  // ── Modal / Form ─────────────────────────────────
  function openModal(prompt) {
    editingId = prompt ? prompt.id : null;
    $modalTitle.textContent = prompt ? "Edit Prompt" : "New Prompt";
    $fieldTitle.value = prompt ? prompt.title : "";
    $fieldCat.value = prompt && prompt.category_id ? prompt.category_id : "";
    $fieldTemplate.value = prompt ? prompt.template : "";
    updateVarInputs(prompt ? prompt.variables : []);
    updatePreview();
    $modal.showModal();
  }

  function closeModal() {
    $modal.close();
    $form.reset();
    editingId = null;
  }

  function updateVarInputs(vars) {
    $varInputs.innerHTML = "";
    (vars || []).forEach(addVarRow);
    if (!vars || !vars.length) addVarRow();
  }

  function addVarRow(name) {
    const row = document.createElement("div");
    row.className = "var-input-row";
    row.innerHTML =
      '<span class="var-name">{{' +
      esc(name) +
      "}}</span>" +
      '<input type="text" placeholder="Enter ' +
      esc(name) +
      '…" data-var="' +
      esc(name) +
      '" oninput="window._app.updatePreview()">';
    $varInputs.appendChild(row);
  }

  function updatePreview() {
    const template = $fieldTemplate.value;
    const detected = parseVariables(template);

    // Sync variable inputs with detected vars
    const existing = new Set(
      Array.from($varInputs.querySelectorAll("[data-var]")).map(function (i) {
        return i.dataset.var;
      })
    );
    detected.forEach(function (v) {
      if (!existing.has(v)) addVarRow(v);
    });
    // Remove rows for vars no longer in template
    $varInputs.querySelectorAll("[data-var]").forEach(function (input) {
      if (!detected.includes(input.dataset.var)) input.parentElement.remove();
    });

    // Build values map
    const values = {};
    $varInputs.querySelectorAll("[data-var]").forEach(function (input) {
      values[input.dataset.var] = input.value;
    });

    $preview.textContent = fillTemplate(template, values);
  }

  // ── Save ─────────────────────────────────────────
  async function savePrompt(e) {
    e.preventDefault();
    const template = $fieldTemplate.value.trim();
    const variables = parseVariables(template);
    const payload = {
      title: $fieldTitle.value.trim(),
      template: template,
      variables: variables,
      category_id: $fieldCat.value ? parseInt($fieldCat.value) : null,
    };
    if (editingId) {
      await fetchJSON(API + "/prompts/" + editingId, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await fetchJSON(API + "/prompts", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    closeModal();
    loadPrompts();
  }

  // ── Delete ───────────────────────────────────────
  async function remove(id) {
    if (!confirm("Delete this prompt?")) return;
    await fetchJSON(API + "/prompts/" + id, { method: "DELETE" });
    loadPrompts();
  }

  // ── Edit ─────────────────────────────────────────
  async function edit(id) {
    const prompt = await fetchJSON(API + "/prompts/" + id);
    openModal(prompt);
  }

  // ── Events ───────────────────────────────────────
  let searchTimer;
  $search.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadPrompts, 200);
  });
  $catFilter.addEventListener("change", loadPrompts);
  $newBtn.addEventListener("click", function () {
    openModal(null);
  });
  $cancelBtn.addEventListener("click", closeModal);
  $fieldTemplate.addEventListener("input", updatePreview);
  $form.addEventListener("submit", savePrompt);

  // Category modal events
  $manageCatsBtn.addEventListener("click", openCatsModal);
  $closeCatsBtn.addEventListener("click", function () { $catsModal.close(); });
  $addCatBtn.addEventListener("click", addCategory);
  $newCatName.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); addCategory(); }
  });

  // Close modals on backdrop click
  $modal.addEventListener("click", function (e) {
    if (e.target === $modal) closeModal();
  });
  $catsModal.addEventListener("click", function (e) {
    if (e.target === $catsModal) $catsModal.close();
  });
  $useModal.addEventListener("click", function (e) {
    if (e.target === $useModal) closeUseModal();
  });

  // Use modal events
  $useCancelBtn.addEventListener("click", closeUseModal);
  $copyBtn.addEventListener("click", copyToClipboard);

  // ── Init ─────────────────────────────────────────
  window._app = { edit: edit, remove: remove, updatePreview: updatePreview, deleteCat: deleteCat, use: use, updateUsePreview: updateUsePreview };
  loadCategories().then(loadPrompts);
})();
