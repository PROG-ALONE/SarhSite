(() => {
  const status = document.getElementById("status");
  const tabs = document.querySelectorAll(".tab");
  function setStatus(message, isError = false) {
    status.textContent = message;
    status.dataset.state = isError ? "error" : "success";
  }
  function showTab(name) {
    document.querySelectorAll(".panel[id^='tab-']").forEach((p) => {
      p.hidden = !p.id.endsWith(name);
    });
    tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  }
  tabs.forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));

  async function guard() {
    if (!window.SarhStore?.isConfigured()) {
      setStatus("إعداد Supabase غير مكتمل.", true);
      return false;
    }
    const user = await window.SarhStore.currentUser();
    if (!user) {
      setStatus("سجّل الدخول بالحساب المضاف إلى صلاحيات الإدارة.", true);
      return false;
    }
    return true;
  }

  // Products
  const pForm = document.getElementById("productForm");
  const pList = document.getElementById("productList");
  const pSlug = document.getElementById("pSlug");
  const pName = document.getElementById("pName");
  const pPrice = document.getElementById("pPrice");
  const pSort = document.getElementById("pSort");
  const pImage = document.getElementById("pImage");
  const pDesc = document.getElementById("pDesc");
  const pActive = document.getElementById("pActive");
  const pFeatured = document.getElementById("pFeatured");
  document.getElementById("pReset").addEventListener("click", () => pForm.reset());

  function renderProducts(items) {
    pList.replaceChildren();
    (items || []).forEach((p) => {
      const card = document.createElement("div");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = `${p.name} (${p.slug})`;
      const meta = document.createElement("p");
      meta.textContent = `السعر: ${Number(p.price_iqd || 0).toLocaleString("ar")} د.ع · ${p.active ? "مفعّل" : "معطّل"}${p.featured ? " · مميّز" : ""}`;
      const desc = document.createElement("p");
      desc.textContent = p.description || "";
      const actions = document.createElement("div");
      actions.className = "actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "تعديل";
      edit.addEventListener("click", () => {
        pSlug.value = p.slug;
        pName.value = p.name;
        pPrice.value = p.price_iqd;
        pSort.value = p.sort_order;
        pImage.value = p.image_url || "";
        pDesc.value = p.description || "";
        pActive.checked = Boolean(p.active);
        pFeatured.checked = Boolean(p.featured);
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "secondary";
      del.textContent = "حذف";
      del.addEventListener("click", async () => {
        if (!confirm(`حذف المنتج ${p.slug}؟`)) return;
        del.disabled = true;
        try {
          await window.SarhStore.deletePlatformProduct(p.slug);
          await loadProducts();
          setStatus("تم حذف المنتج.");
        } catch (e) {
          setStatus(e.message || "تعذّر الحذف.", true);
          del.disabled = false;
        }
      });
      actions.append(edit, del);
      card.append(title, meta, desc, actions);
      pList.append(card);
    });
  }
  async function loadProducts() {
    try {
      const items = await window.SarhStore.listPlatformProducts();
      renderProducts(items);
    } catch (e) {
      setStatus(e.message || "تعذّر تحميل المنتجات.", true);
    }
  }
  pForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("pSave");
    btn.disabled = true;
    try {
      await window.SarhStore.savePlatformProduct({
        slug: pSlug.value,
        name: pName.value,
        description: pDesc.value,
        price_iqd: pPrice.value,
        active: pActive.checked,
        featured: pFeatured.checked,
        sort_order: pSort.value,
        image_url: pImage.value,
      });
      await loadProducts();
      pForm.reset();
      setStatus("تم حفظ المنتج.");
    } catch (err) {
      setStatus(err.message || "تعذّر الحفظ.", true);
    } finally {
      btn.disabled = false;
    }
  });

  // Sections
  const sForm = document.getElementById("sectionForm");
  const sList = document.getElementById("sectionList");
  const sPage = document.getElementById("sPage");
  const sKey = document.getElementById("sKey");
  const sTitle = document.getElementById("sTitle");
  const sBody = document.getElementById("sBody");
  const sSort = document.getElementById("sSort");
  const sVisible = document.getElementById("sVisible");
  document.getElementById("sReset").addEventListener("click", () => sForm.reset());

  function renderSections(items) {
    sList.replaceChildren();
    (items || []).forEach((s) => {
      const card = document.createElement("div");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = `${s.page_slug} / ${s.section_key}`;
      const meta = document.createElement("p");
      meta.textContent = s.title || "";
      const body = document.createElement("p");
      body.textContent = s.body || "";
      const actions = document.createElement("div");
      actions.className = "actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "تعديل";
      edit.addEventListener("click", () => {
        sPage.value = s.page_slug;
        sKey.value = s.section_key;
        sTitle.value = s.title || "";
        sBody.value = s.body || "";
        sSort.value = s.sort_order;
        sVisible.checked = Boolean(s.visible);
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "secondary";
      del.textContent = "حذف";
      del.addEventListener("click", async () => {
        if (!confirm("حذف القسم؟")) return;
        del.disabled = true;
        try {
          await window.SarhStore.deletePlatformSection(s.id);
          await loadSections();
          setStatus("تم حذف القسم.");
        } catch (e) {
          setStatus(e.message || "تعذّر الحذف.", true);
          del.disabled = false;
        }
      });
      actions.append(edit, del);
      card.append(title, meta, body, actions);
      sList.append(card);
    });
  }
  async function loadSections() {
    try {
      const items = await window.SarhStore.listPlatformSections(null);
      renderSections(items);
    } catch (e) {
      setStatus(e.message || "تعذّر تحميل الأقسام.", true);
    }
  }
  sForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("sSave");
    btn.disabled = true;
    try {
      await window.SarhStore.savePlatformSection({
        page_slug: sPage.value,
        section_key: sKey.value,
        title: sTitle.value,
        body: sBody.value,
        sort_order: sSort.value,
        visible: sVisible.checked,
      });
      await loadSections();
      sForm.reset();
      setStatus("تم حفظ القسم.");
    } catch (err) {
      setStatus(err.message || "تعذّر الحفظ.", true);
    } finally {
      btn.disabled = false;
    }
  });

  // Users
  const uList = document.getElementById("userList");
  function renderUsers(items) {
    uList.replaceChildren();
    (items || []).forEach((u) => {
      const card = document.createElement("div");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = u.email || u.id;
      const meta = document.createElement("p");
      meta.textContent = `الأدوار: ${(u.roles || []).join("، ") || "—"}${u.is_store_admin ? " · مدير متجر" : ""}`;
      const actions = document.createElement("div");
      actions.className = "actions";
      const select = document.createElement("select");
      ["viewer", "editor", "admin", "owner"].forEach((r) => {
        const opt = document.createElement("option");
        opt.value = r;
        opt.textContent = r;
        select.append(opt);
      });
      const assign = document.createElement("button");
      assign.type = "button";
      assign.className = "secondary";
      assign.textContent = "منح دور";
      assign.addEventListener("click", async () => {
        assign.disabled = true;
        try {
          await window.SarhStore.assignPlatformRole(u.id, select.value);
          await loadUsers();
          setStatus("تم منح الدور.");
        } catch (e) {
          setStatus(e.message || "تعذّر منح الدور.", true);
          assign.disabled = false;
        }
      });
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "secondary";
      revoke.textContent = "إلغاء دور";
      revoke.addEventListener("click", async () => {
        const role = prompt("أدخل الدور المراد إلغاؤه:");
        if (!role) return;
        revoke.disabled = true;
        try {
          await window.SarhStore.revokePlatformRole(u.id, role);
          await loadUsers();
          setStatus("تم إلغاء الدور.");
        } catch (e) {
          setStatus(e.message || "تعذّر الإلغاء.", true);
          revoke.disabled = false;
        }
      });
      actions.append(select, assign, revoke);
      card.append(title, meta, actions);
      uList.append(card);
    });
  }
  async function loadUsers() {
    try {
      const items = await window.SarhStore.listPlatformUsers();
      renderUsers(items);
    } catch (e) {
      setStatus(e.message || "تعذّر تحميل المستخدمين.", true);
    }
  }

  // Settings
  const stForm = document.getElementById("settingForm");
  const stKey = document.getElementById("stKey");
  const stValue = document.getElementById("stValue");
  const settingsList = document.getElementById("settingsList");
  function renderSettings(obj) {
    settingsList.replaceChildren();
    Object.keys(obj || {}).forEach((k) => {
      const card = document.createElement("div");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = k;
      const body = document.createElement("p");
      body.textContent = JSON.stringify(obj[k]);
      card.append(title, body);
      settingsList.append(card);
    });
  }
  async function loadSettings() {
    try {
      const obj = await window.SarhStore.getPlatformSettings();
      renderSettings(obj);
    } catch (e) {
      setStatus(e.message || "تعذّر تحميل الإعدادات.", true);
    }
  }
  stForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("stSave");
    btn.disabled = true;
    try {
      let parsed;
      try { parsed = JSON.parse(stValue.value); }
      catch { throw new Error("قيمة JSON غير صالحة."); }
      await window.SarhStore.savePlatformSetting(stKey.value, parsed);
      await loadSettings();
      stForm.reset();
      setStatus("تم حفظ الإعداد.");
    } catch (err) {
      setStatus(err.message || "تعذّر الحفظ.", true);
    } finally {
      btn.disabled = false;
    }
  });

  // Audit
  const auditList = document.getElementById("auditList");
  function renderAudit(items) {
    auditList.replaceChildren();
    (items || []).forEach((a) => {
      const card = document.createElement("div");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = `${a.action} · ${a.entity_type} · ${a.entity_id}`;
      const meta = document.createElement("p");
      meta.textContent = new Date(a.created_at).toLocaleString("ar");
      const body = document.createElement("p");
      body.textContent = JSON.stringify(a.detail || {});
      card.append(title, meta, body);
      auditList.append(card);
    });
  }
  async function loadAudit() {
    try {
      const items = await window.SarhStore.listPlatformAudit(100);
      renderAudit(items);
    } catch (e) {
      setStatus(e.message || "تعذّر تحميل السجل.", true);
    }
  }

  async function init() {
    if (!(await guard())) return;
    await Promise.all([loadProducts(), loadSections(), loadUsers(), loadSettings(), loadAudit()]);
    setStatus("تم تحميل لوحة منصة صَرح.");
  }
  init();
})();
