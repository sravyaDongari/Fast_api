import React, { useState, useEffect, useMemo } from "react";
import axios from "axios";
import "./App.css";

// ── Axios instance ──
const api = axios.create({
  baseURL: "http://localhost:8000",
});

function SortIcon({ col, sortConfig }) {
  if (sortConfig.key !== col)
    return <span className="sort-icon">⇅</span>;

  return (
    <span className="sort-icon active">
      {sortConfig.dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

function App() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    quantity: "",
  });

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [toast, setToast] = useState(null);
  const [sortConfig, setSortConfig] = useState({
    key: "id",
    dir: "asc",
  });

  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [loading, setLoading] = useState(false);

  // ── Toast helper ──
  const showToast = (msg, type = "success") => {
    setToast({ msg, type });

    setTimeout(() => {
      setToast(null);
    }, 2500);
  };

  // ── Fetch products from backend ──
  const fetchProducts = async () => {
    setLoading(true);

    try {
      const res = await api.get("/products");
      setProducts(res.data);
    } catch (err) {
      console.log(err);
      showToast("Failed to fetch products", "error");
    } finally {
      setLoading(false);
    }
  };

  // ── Load on startup ──
  useEffect(() => {
    fetchProducts();
  }, []);

  // ── Add product ──
  const handleAdd = async () => {
    if (!form.name.trim()) {
      return showToast("Product name is required", "error");
    }

    if (!form.price || isNaN(form.price)) {
      return showToast("Valid price required", "error");
    }

    if (!form.quantity || isNaN(form.quantity)) {
      return showToast("Valid quantity required", "error");
    }

    try {
      await api.post("/products", {
        name: form.name,
        description: form.description,
        price: Number(form.price),
        quantity: Number(form.quantity),
      });

      setForm({
        name: "",
        description: "",
        price: "",
        quantity: "",
      });

      await fetchProducts();

      showToast("Product added successfully");
    } catch (err) {
      console.log(err);
      showToast("Failed to add product", "error");
    }
  };

  // ── Edit start ──
  const handleEdit = (p) => {
    setEditingId(p.id);

    setEditForm({
      id: p.id,
      name: p.name,
      description: p.description,
      price: p.price,
      quantity: p.quantity,
    });
  };

  // ── Save update ──
  const handleSave = async (id) => {
    try {
      await api.put(`/products/${id}`, {
        id: id,
        name: editForm.name,
        description: editForm.description,
        price: Number(editForm.price),
        quantity: Number(editForm.quantity),
      });

      setEditingId(null);

      await fetchProducts();

      showToast("Product updated");
    } catch (err) {
      console.log(err.response?.data);
      showToast("Failed to update product", "error");
    }
  };

  // ── Delete product ──
  const handleDelete = async (id) => {
    try {
      await api.delete(`/products/${id}`);

      setDeleteConfirm(null);

      await fetchProducts();

      showToast("Product deleted", "info");
    } catch (err) {
      console.log(err);
      showToast("Delete failed", "error");
    }
  };

  // ── Sorting ──
  const toggleSort = (key) => {
    setSortConfig((prev) =>
      prev.key === key
        ? {
            key,
            dir: prev.dir === "asc" ? "desc" : "asc",
          }
        : {
            key,
            dir: "asc",
          }
    );
  };

  // ── Filter + sort ──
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

        if (
          sortConfig.key === "price" ||
          sortConfig.key === "quantity"
        ) {
          av = Number(av);
          bv = Number(bv);
        }

        if (av < bv) return sortConfig.dir === "asc" ? -1 : 1;
        if (av > bv) return sortConfig.dir === "asc" ? 1 : -1;

        return 0;
      });
  }, [products, search, sortConfig]);

  // ── Total value ──
  const totalValue = products.reduce(
    (s, p) => s + Number(p.price) * p.quantity,
    0
  );

  // ── Qty badge ──
  const getQtyClass = (qty) => {
    if (qty > 10) return "qty-badge qty-high";
    if (qty > 0) return "qty-badge qty-mid";

    return "qty-badge qty-low";
  };

  return (
    <div className="app-root">

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.type}`}>
          {toast.msg}
        </div>
      )}

      {/* Delete modal */}
      {deleteConfirm && (
        <div className="overlay">
          <div className="modal">
            <h3>Delete Product?</h3>

            <div className="modal-actions">
              <button onClick={() => setDeleteConfirm(null)}>
                Cancel
              </button>

              <button onClick={() => handleDelete(deleteConfirm)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="app-header">
        <h1>Product Management</h1>

        <button onClick={fetchProducts}>
          Refresh
        </button>
      </header>

      {/* Form */}
      <div className="panel">

        <input
          placeholder="Product name"
          value={form.name}
          onChange={(e) =>
            setForm({
              ...form,
              name: e.target.value,
            })
          }
        />

        <input
          placeholder="Description"
          value={form.description}
          onChange={(e) =>
            setForm({
              ...form,
              description: e.target.value,
            })
          }
        />

        <input
          type="number"
          placeholder="Price"
          value={form.price}
          onChange={(e) =>
            setForm({
              ...form,
              price: e.target.value,
            })
          }
        />

        <input
          type="number"
          placeholder="Quantity"
          value={form.quantity}
          onChange={(e) =>
            setForm({
              ...form,
              quantity: e.target.value,
            })
          }
        />

        <button onClick={handleAdd}>
          Add Product
        </button>
      </div>

      {/* Search */}
      <input
        className="search-input"
        placeholder="Search..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {/* Table */}
      {loading ? (
        <h2>Loading...</h2>
      ) : (
        <table className="products-table">

          <thead>
            <tr>
              {[
                ["id", "ID"],
                ["name", "NAME"],
                ["description", "DESCRIPTION"],
                ["price", "PRICE"],
                ["quantity", "QTY"],
              ].map(([key, label]) => (
                <th
                  key={key}
                  onClick={() => toggleSort(key)}
                >
                  {label}{" "}
                  <SortIcon
                    col={key}
                    sortConfig={sortConfig}
                  />
                </th>
              ))}

              <th>ACTIONS</th>
            </tr>
          </thead>

          <tbody>
            {filtered.map((p) =>
              editingId === p.id ? (
                <tr key={p.id}>

                  <td>{p.id}</td>

                  <td>
                    <input
                      value={editForm.name}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          name: e.target.value,
                        })
                      }
                    />
                  </td>

                  <td>
                    <input
                      value={editForm.description}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          description: e.target.value,
                        })
                      }
                    />
                  </td>

                  <td>
                    <input
                      type="number"
                      value={editForm.price}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          price: e.target.value,
                        })
                      }
                    />
                  </td>

                  <td>
                    <input
                      type="number"
                      value={editForm.quantity}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          quantity: e.target.value,
                        })
                      }
                    />
                  </td>

                  <td>
                    <button onClick={() => handleSave(p.id)}>
                      Save
                    </button>

                    <button onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={p.id}>

                  <td>{p.id}</td>
                  <td>{p.name}</td>
                  <td>{p.description}</td>
                  <td>${Number(p.price).toFixed(2)}</td>

                  <td>
                    <span className={getQtyClass(p.quantity)}>
                      {p.quantity}
                    </span>
                  </td>

                  <td>
                    <button onClick={() => handleEdit(p)}>
                      Edit
                    </button>

                    <button onClick={() => setDeleteConfirm(p.id)}>
                      Delete
                    </button>
                  </td>
                </tr>
              )
            )}
          </tbody>

        </table>
      )}

      <h3>
        Total Inventory Value: $
        {totalValue.toFixed(2)}
      </h3>

    </div>
  );
}

export default App;