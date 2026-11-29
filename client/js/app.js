(() => {
  "use strict";
  const API = window.STOCKWISE_API_BASE || "http://localhost:5000/api";
  const $ = (id) => document.getElementById(id);
  const state = { products: [], editingId: null, movementModal: null, productModal: null, toast: null };

  const pageInfo = {
    dashboard: ["Dashboard", "Welcome back! Here's your inventory overview."],
    products: ["Products", "Manage your product catalog."],
    inventory: ["Inventory", "Track stock levels and movement history."],
    notifications: ["Notifications", "Review products that need your attention."],
    admin: ["Admin Profile", "View the current administrator profile."]
  };

  async function request(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { ...(options.headers || {}), ...(options.body ? { "Content-Type": "application/json" } : {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "The request could not be completed.");
    return data;
  }

  function toast(message, type = "success") {
    $("appToast").className = `toast border-0 text-bg-${type}`;
    $("toastMessage").textContent = message;
    state.toast.show();
  }

  function status(stock) {
    const n = Number(stock);
    if (n === 0) return ["Out of Stock", "out-stock"];
    if (n <= 10) return ["Low Stock", "low-stock"];
    return ["In Stock", "in-stock"];
  }

  function money(value) {
    return "₱" + Number(value).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderProductRows(targetId, list) {
    const tbody = $(targetId);
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No products found.</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(p => {
      const [label, cls] = status(p.stock);
      return `<tr>
        <td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category)}</td><td>${money(p.price)}</td>
        <td>${Number(p.stock)}</td><td><span class="status-badge ${cls}">${label}</span></td>
        <td><button class="action-btn" data-action="edit" data-id="${p.id}" aria-label="Edit ${escapeHtml(p.name)}"><i class="bi bi-pencil-square"></i></button>
        <button class="action-btn delete" data-action="delete" data-id="${p.id}" aria-label="Delete ${escapeHtml(p.name)}"><i class="bi bi-trash"></i></button></td>
      </tr>`;
    }).join("");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  }

  function filteredProducts(search, category) {
    const term = search.trim().toLowerCase();
    return state.products.filter(p =>
      p.name.toLowerCase().includes(term) &&
      (!category || p.category === category)
    );
  }

  function fillCategorySelect(selectId, current = "") {
    const select = $(selectId);
    const categories = [...new Set(state.products.map(p => p.category))].sort((a,b) => a.localeCompare(b));
    select.innerHTML = `<option value="">All Categories</option>` + categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    if (categories.includes(current)) select.value = current;
  }

  function renderProducts() {
    const category = $("categoryFilter").value;
    const search = $("searchInput").value;
    const products = filteredProducts(search, category);
    renderProductRows("productTableBody", products);
    fillCategorySelect("productsCategory", $("productsCategory").value);
    renderProductRows("productsTableBody", filteredProducts($("productsSearch").value, $("productsCategory").value));
  }

  async function loadDashboard() {
    const data = await request("/dashboard");
    $("totalProducts").textContent = data.totalProducts;
    $("totalStock").textContent = Number(data.totalStock).toLocaleString();
    $("lowStock").textContent = data.lowStock;
    $("outOfStock").textContent = data.outOfStock;
  }

  async function loadProducts() {
    state.products = await request("/products");
    fillCategorySelect("categoryFilter", $("categoryFilter").value);
    fillCategorySelect("productsCategory", $("productsCategory").value);
    renderProducts();
    renderInventoryTable();
    populateMovementProducts();
    await loadDashboard();
    await loadNotifications();
  }

  function renderInventoryTable() {
    const tbody = $("inventoryTableBody");
    if (!state.products.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No products yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = state.products.map(p => {
      const [label, cls] = status(p.stock);
      return `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category)}</td><td>${Number(p.stock)}</td><td><span class="status-badge ${cls}">${label}</span></td></tr>`;
    }).join("");
  }

  function populateMovementProducts() {
    const select = $("movementProduct");
    select.innerHTML = state.products.map(p => `<option value="${p.id}">${escapeHtml(p.name)} — ${p.stock} in stock</option>`).join("");
    if (!state.products.length) select.innerHTML = `<option value="">Add a product first</option>`;
  }

  async function loadMovements() {
    const rows = await request("/movements");
    const tbody = $("movementTableBody");
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No stock movements recorded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(m => `<tr>
      <td>${new Date(m.created_at).toLocaleString()}</td>
      <td>${escapeHtml(m.products?.name || "Deleted product")}</td>
      <td><span class="status-badge ${m.movement_type === "IN" ? "in-stock" : "low-stock"}">${m.movement_type === "IN" ? "Stock In" : "Stock Out"}</span></td>
      <td>${Number(m.quantity)}</td><td>${escapeHtml(m.note || "—")}</td>
    </tr>`).join("");
  }

  async function loadNotifications() {
    const data = await request("/notifications");
    $("notificationCount").textContent = `${data.unreadCount} alert${data.unreadCount === 1 ? "" : "s"}`;
    $("notificationDot").style.display = data.unreadCount ? "block" : "none";
    const preview = $("notificationPreview");
    const alerts = data.alerts;
    preview.innerHTML = alerts.length ? alerts.slice(0, 5).map(a =>
      `<div class="notification-item"><strong>${escapeHtml(a.name)} — ${a.stock} left</strong><span>${escapeHtml(a.message)}</span></div>`
    ).join("") : `<p class="text-muted small mb-0">No alerts right now.</p>`;
    $("alertsList").innerHTML = alerts.length ? alerts.map(a =>
      `<div class="alert-row"><div><strong>${escapeHtml(a.name)}</strong><small>${escapeHtml(a.category)} · ${escapeHtml(a.message)}</small></div><span class="alert-pill ${a.severity}">${a.severity === "critical" ? "Out of Stock" : "Low Stock"}</span></div>`
    ).join("") : `<div class="text-center text-muted py-5"><i class="bi bi-check-circle fs-2 d-block mb-2"></i>All products have sufficient stock.</div>`;
  }

  function navigate(page) {
    if (!pageInfo[page]) page = "dashboard";
    document.querySelectorAll(".page-section").forEach(el => el.classList.remove("active"));
    $(`${page}Page`).classList.add("active");
    document.querySelectorAll(".side-nav .nav-link").forEach(link => link.classList.toggle("active", link.dataset.page === page));
    $("pageTitle").textContent = pageInfo[page][0];
    $("pageSubtitle").textContent = pageInfo[page][1];
    history.replaceState(null, "", `#${page}`);
    $("sidebar").classList.remove("open");
    if (page === "inventory") loadMovements().catch(e => toast(e.message, "danger"));
    if (page === "notifications") loadNotifications().catch(e => toast(e.message, "danger"));
  }

  function openProductModal(product = null) {
    state.editingId = product ? product.id : null;
    $("productForm").reset();
    $("productModalLabel").textContent = product ? "Edit Product" : "Add New Product";
    $("productName").value = product?.name || "";
    $("productCategory").value = product?.category || "";
    $("productPrice").value = product?.price ?? "";
    $("productStock").value = product?.stock ?? "";
    $("productForm").querySelector('[type="submit"]').textContent = product ? "Update Product" : "Save Product";
    state.productModal.show();
  }

  async function handleProductSubmit(event) {
    event.preventDefault();
    const form = $("productForm");
    if (!form.reportValidity()) return;
    const body = {
      name: $("productName").value.trim(),
      category: $("productCategory").value.trim(),
      price: Number($("productPrice").value),
      stock: Number($("productStock").value)
    };
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const editing = state.editingId !== null;
      const result = await request(editing ? `/products/${state.editingId}` : "/products", {
        method: editing ? "PUT" : "POST", body: JSON.stringify(body)
      });
      state.productModal.hide();
      toast(result.message);
      await loadProducts();
    } catch (error) {
      toast(error.message, "danger");
    } finally {
      button.disabled = false;
    }
  }

  async function handleTableAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const product = state.products.find(p => String(p.id) === button.dataset.id);
    if (!product) return;
    if (button.dataset.action === "edit") return openProductModal(product);
    if (button.dataset.action === "delete" && confirm(`Are you sure you want to delete ${product.name}?`)) {
      try {
        const result = await request(`/products/${product.id}`, { method: "DELETE" });
        toast(result.message);
        await loadProducts();
      } catch (error) { toast(error.message, "danger"); }
    }
  }

  async function handleMovementSubmit(event) {
    event.preventDefault();
    const form = $("movementForm");
    if (!form.reportValidity()) return;
    const body = {
      productId: Number($("movementProduct").value),
      type: $("movementType").value,
      quantity: Number($("movementQuantity").value),
      note: $("movementNote").value.trim()
    };
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const result = await request("/movements", { method: "POST", body: JSON.stringify(body) });
      state.movementModal.hide();
      form.reset();
      toast(result.message);
      await loadProducts();
      await loadMovements();
    } catch (error) { toast(error.message, "danger"); }
    finally { button.disabled = false; }
  }

  function bindEvents() {
    document.querySelectorAll(".side-nav .nav-link").forEach(link => link.addEventListener("click", e => {
      e.preventDefault(); navigate(link.dataset.page);
    }));
    $("adminNav").addEventListener("click", () => navigate("admin"));
    $("adminTop").addEventListener("click", () => navigate("admin"));
    $("viewNotifications").addEventListener("click", () => navigate("notifications"));
    $("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
    $("addProductBtn").addEventListener("click", () => openProductModal());
    $("addProductBtn2").addEventListener("click", () => openProductModal());
    $("productForm").addEventListener("submit", handleProductSubmit);
    $("productTableBody").addEventListener("click", handleTableAction);
    $("productsTableBody").addEventListener("click", handleTableAction);
    $("searchInput").addEventListener("input", renderProducts);
    $("categoryFilter").addEventListener("change", renderProducts);
    $("productsSearch").addEventListener("input", renderProducts);
    $("productsCategory").addEventListener("change", renderProducts);
    $("stockMovementBtn").addEventListener("click", () => {
      if (!state.products.length) return toast("Add a product before recording stock movement.", "warning");
      $("movementForm").reset(); populateMovementProducts(); state.movementModal.show();
    });
    $("movementForm").addEventListener("submit", handleMovementSubmit);
    $("refreshAlerts").addEventListener("click", () => loadNotifications().then(() => toast("Alerts refreshed.")).catch(e => toast(e.message, "danger")));
    $("notificationButton").addEventListener("click", () => loadNotifications().catch(e => toast(e.message, "danger")));
    window.addEventListener("hashchange", () => navigate(location.hash.slice(1)));
  }

  async function init() {
    state.productModal = new bootstrap.Modal($("productModal"));
    state.movementModal = new bootstrap.Modal($("movementModal"));
    state.toast = new bootstrap.Toast($("appToast"), { delay: 3200 });
    bindEvents();
    navigate(location.hash.slice(1) || "dashboard");
    try { await loadProducts(); }
    catch (error) {
      $("productTableBody").innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">${escapeHtml(error.message)} — check your backend and Supabase settings.</td></tr>`;
      toast("Could not connect to StockWise API.", "danger");
    }
  }
  document.addEventListener("DOMContentLoaded", init);
})();
