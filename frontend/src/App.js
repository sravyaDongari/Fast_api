import React, { useEffect, useState, useMemo } from "react";
import axios from "axios";
import "./App.css";

// ── Axios instance pointing to FastAPI backend ──
const api = axios.create({
  baseURL: "http://localhost:8000",
});

function SortIcon({ col, sortConfig }) {
  if (sortConfig.key !== col) return <span className="sort-icon">⇅</span>;
  return (
    <span className="sort-icon active">
      {sortConfig.dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

function App() {
  const [products, setProducts]           = useState([]);
  const [search, setSearch]               = useState("");
  const [form, setForm]                   = useState({ id: "", name: "", description: "", price: "", quantity: "" });
  const [editingId, setEditingId]         = useState(null);
  const [editForm, setEditForm]           = useState({});
  const [toast, setToast]                 = useState(null);
  const [sortConfig, setSortConfig]       = useState({ key: "id", dir: "asc" });
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [loading, setLoading]             = useState(false);

  // ── Toast helper ──
  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2800);
  };

  // ── Fetch all products from backend ──
  const fetchProducts = async () => {
    setLoading(true);
    try {
      const res = await api.get("/products");
      setProducts(res.data);
    } catch (err) {
      showToast("Failed to fetch products. Is the server running?", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
    // eslint-disable-next-line
  }, []);

  // ── Add product ──
  const handleAdd = async () => {
    if (!form.name.trim())                      return showToast("Product name is required.", "error");
    if (!form.price || isNaN(form.price))       return showToast("Valid price is required.", "error");
    if (!form.quantity || isNaN(form.quantity)) return showToast("Valid quantity is required.", "error");

    try {
      await api.post("/products", {
        id:          form.id.trim() || undefined,
        name:        form.name.trim(),
        description: form.description.trim(),
        price:       parseFloat(form.price),
        quantity:    parseInt(form.quantity),
      });
      setForm({ id: "", name: "", description: "", price: "", quantity: "" });
      await fetchProducts();
      showToast(`"${form.name}" added successfully!`);
    } catch (err) {
      showToast(err.response?.data?.detail || "Failed to add product.", "error");
    }
  };

  // ── Start editing ──
  const handleEdit = (p) => {
    setEditingId(p.id);
    setEditForm({
      name:        p.name,
      description: p.description,
      price:       p.price,
      quantity:    p.quantity,
    });
  };

  // ── Save updated product ──
  const handleSave = async (id) => {
    if (!editForm.name.trim()) return showToast("Product name is required.", "error");
    try {
      await api.put(`/products/${id}`, {
        name:        editForm.name,
        description: editForm.description,
        price:       parseFloat(editForm.price),
        quantity:    parseInt(editForm.quantity),
      });
      setEditingId(null);
      await fetchProducts();
      showToast("Product updated successfully!");
    } catch (err) {
      showToast(err.response?.data?.detail || "Failed to update product.", "error");
    }
  };

  // ── Delete product ──
  const handleDelete = async (id) => {
    const p = products.find((x) => x.id === id);
    try {
      await api.delete(`/products/${id}`);
      setDeleteConfirm(null);
      await fetchProducts();
      showToast(`"${p.name}" removed.`, "info");
    } catch (err) {
      showToast(err.response?.data?.detail || "Failed to delete product.", "error");
    }
  };

  // ── Sort ──
  const toggleSort = (key) => {
    setSortConfig((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
  };

  // ── Filtered + sorted list ──
  const filtered = useMemo(() => {
    return [...products]
      .filter((p) => {
        const q = search.toLowerCase();
        return (
          String(p.id).toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          (p.description || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let av = a[sortConfig.key];
        let bv = b[sortConfig.key];
        if (sortConfig.key === "price" || sortConfig.key === "quantity") {
          av = Number(av); bv = Number(bv);
        }
        if (av < bv) return sortConfig.dir === "asc" ? -1 : 1;
        if (av > bv) return sortConfig.dir === "asc" ?  1 : -1;
        return 0;
      });
  }, [products, search, sortConfig]);

  const totalValue = products.reduce(
    (s, p) => s + parseFloat(p.price) * p.quantity, 0
  );

  const getQtyClass = (qty) => {
    if (qty > 10) return "qty-badge qty-high";
    if (qty > 0)  return "qty-badge qty-mid";
    return "qty-badge qty-low";
  };

  // ── Render ──
  return (
    <div className="app-root">
      <div className="bg-grid" />

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.type}`}>
          {toast.type === "success" ? "✓" : toast.type === "error" ? "✕" : "ℹ"} {toast.msg}
        </div>
      )}

      {/* Delete Modal */}
      {deleteConfirm && (
        <div className="overlay">
          <div className="modal">
            <div className="modal-icon">🗑</div>
            <h3 className="modal-title">Delete Product?</h3>
            <p className="modal-text">
              Remove{" "}
              <strong>{products.find((p) => p.id === deleteConfirm)?.name}</strong>{" "}
              permanently?
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setDeleteConfirm(null)}>Cancel</button>
              <button className="btn-delete-confirm" onClick={() => handleDelete(deleteConfirm)}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">📦</div>
          <div>
            <div className="logo-text">Product<span className="logo-accent">Trac</span></div>
            <div className="logo-sub">Connected to localhost:8000</div>
          </div>
        </div>
        <div className="header-stats">
          <div className="stat">
            <div className="stat-val">{products.length}</div>
            <div className="stat-label">Products</div>
          </div>
          <div className="stat-divider" />
          <div className="stat">
            <div className="stat-val">{products.reduce((s, p) => s + p.quantity, 0)}</div>
            <div className="stat-label">Units</div>
          </div>
          <div className="stat-divider" />
          <div className="stat">
            <div className="stat-val accent">${totalValue.toFixed(2)}</div>
            <div className="stat-label">Total Value</div>
          </div>
          <div className="stat-divider" />
          <button className="btn-refresh" onClick={fetchProducts}>↻ Refresh</button>
        </div>
      </header>

      {/* Layout */}
      <div className="app-layout">

        {/* Sidebar */}
        <aside className="sidebar">
          <div className="panel">
            <div className="panel-header">
              <span className="panel-dot" />
              <h2 className="panel-title">Add Product</h2>
            </div>
            <div className="fields">
              <div>
                <label className="field-label">ID (optional)</label>
                <input
                  className="field-input"
                  placeholder="Auto-generated if empty"
                  value={form.id}
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                />
              </div>
              <div>
                <label className="field-label">Product Name *</label>
                <input
                  className="field-input"
                  placeholder="e.g. Wireless Headphones"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                />
              </div>
              <div>
                <label className="field-label">Description</label>
                <input
                  className="field-input"
                  placeholder="Short description..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div className="row-2">
                <div>
                  <label className="field-label">Price ($) *</label>
                  <input
                    className="field-input"
                    placeholder="0.00"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">Quantity *</label>
                  <input
                    className="field-input"
                    placeholder="0"
                    type="number"
                    min="0"
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  />
                </div>
              </div>
              <button className="btn-add" onClick={handleAdd}>
                <span>＋</span> Add Product
              </button>
            </div>
          </div>

          <div className="info-card">
            <div className="info-title">Track. Manage. Grow.</div>
            <div className="info-text">
              Connected to FastAPI backend at{" "}
              <span className="brand">localhost:8000</span>. Full CRUD via REST API.
            </div>
            <div className="powered-by">POWERED BY <span className="brand">DONG</span></div>
          </div>
        </aside>

        {/* Main Table */}
        <main className="main-area">
          <div className="table-panel">
            <div className="table-topbar">
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <span className="panel-dot" />
                <h2 className="panel-title">
                  Products <span className="badge">{filtered.length}</span>
                </h2>
              </div>
              <input
                className="search-input"
                placeholder="🔍  Search by id, name or description..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="table-wrap">
              {loading ? (
                <div className="empty-state">
                  <div className="empty-icon">⏳</div>
                  <div>Loading from localhost:8000...</div>
                </div>
              ) : (
                <table className="products-table">
                  <thead>
                    <tr>
                      {[
                        ["id",          "ID"],
                        ["name",        "NAME"],
                        ["description", "DESCRIPTION"],
                        ["price",       "PRICE"],
                        ["quantity",    "QTY"],
                      ].map(([key, label]) => (
                        <th key={key} onClick={() => toggleSort(key)}>
                          {label} <SortIcon col={key} sortConfig={sortConfig} />
                        </th>
                      ))}
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          <div className="empty-state">
                            <div className="empty-icon">📭</div>
                            <div>No products found.</div>
                            <div className="empty-sub">Add your first product using the form.</div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filtered.map((p) =>
                        editingId === p.id ? (
                          <tr key={p.id}>
                            <td className="td-id"><span className="id-badge">{p.id}</span></td>
                            <td>
                              <input className="inline-input" value={editForm.name}
                                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                            </td>
                            <td>
                              <input className="inline-input" value={editForm.description}
                                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
                            </td>
                            <td>
                              <input className="inline-input inline-input-sm" type="number" value={editForm.price}
                                onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} />
                            </td>
                            <td>
                              <input className="inline-input inline-input-xs" type="number" value={editForm.quantity}
                                onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} />
                            </td>
                            <td>
                              <div className="actions">
                                <button className="btn-save" onClick={() => handleSave(p.id)}>✓ Save</button>
                                <button className="btn-cancel-row" onClick={() => setEditingId(null)}>✕</button>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          <tr key={p.id}>
                            <td className="td-id"><span className="id-badge">{p.id}</span></td>
                            <td className="td-name">{p.name}</td>
                            <td className="td-desc">{p.description || <em style={{ opacity: 0.4 }}>—</em>}</td>
                            <td className="td-price">${parseFloat(p.price).toFixed(2)}</td>
                            <td><span className={getQtyClass(p.quantity)}>{p.quantity}</span></td>
                            <td>
                              <div className="actions">
                                <button className="btn-edit" onClick={() => handleEdit(p)}>✏ Edit</button>
                                <button className="btn-delete" onClick={() => setDeleteConfirm(p.id)}>🗑</button>
                              </div>
                            </td>
                          </tr>
                        )
                      )
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;