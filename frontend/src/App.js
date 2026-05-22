import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import "./App.css";

// ─────────────────────────────────────────────
//  CONCEPT: Axios instance with auto token inject
//
//  Every request automatically carries the
//  access token in the Authorization header.
//  You never have to add it manually each time.
// ─────────────────────────────────────────────
const api = axios.create({
  baseURL: "http://localhost:8000",
});

// ─────────────────────────────────────────────
//  CONCEPT: Access token stored in memory (not localStorage)
//
//  Why NOT localStorage?
//    - localStorage can be read by any JS on the page
//    - If there is an XSS attack, the token is stolen
//
//  Why memory (a JS variable)?
//    - Cleared automatically when tab/browser closes
//    - Not accessible by other scripts
//
//  The refresh token lives in an httpOnly cookie
//  (set by the server) — JS cannot touch it at all.
// ─────────────────────────────────────────────
let accessToken = null; // stored in memory, NOT localStorage

// ─────────────────────────────────────────────
//  CONCEPT: Request interceptor
//
//  Before every API call, this runs automatically
//  and attaches the access token to the header.
//  Like a security guard stamping every envelope
//  before it leaves your desk.
// ─────────────────────────────────────────────
api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

// ─────────────────────────────────────────────
//  CONCEPT: Response interceptor (auto-refresh)
//
//  When the server returns 401 (token expired),
//  this silently:
//    1. Calls /auth/refresh using the httpOnly cookie
//    2. Gets a new access token
//    3. Retries the original failed request
//
//  The user never sees a "please log in again" screen
//  just because 15 minutes passed.
// ─────────────────────────────────────────────
api.interceptors.response.use(
  (response) => response, // success — pass through

  async (error) => {
    const original = error.config;

    // If token expired AND we haven't already retried
    if (
      error.response?.status === 401 &&
      error.response?.data?.detail === "Token expired" &&
      !original._retry
    ) {
      original._retry = true; // prevent infinite retry loop

      try {
        // Ask server for a new access token using the refresh cookie
        const res = await axios.post(
          "http://localhost:8000/auth/refresh",
          {},
          { withCredentials: true } // sends the httpOnly cookie
        );

        accessToken = res.data.access_token; // store new token in memory
        original.headers.Authorization = `Bearer ${accessToken}`;

        return api(original); // retry original request with new token
      } catch {
        // Refresh also failed → session truly expired → force logout
        accessToken = null;
        window.location.reload();
      }
    }

    return Promise.reject(error);
  }
);

// ─────────────────────────────────────────────
//  SortIcon — unchanged from your original
// ─────────────────────────────────────────────
function SortIcon({ col, sortConfig }) {
  if (sortConfig.key !== col)
    return <span className="sort-icon">⇅</span>;
  return (
    <span className="sort-icon active">
      {sortConfig.dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

// ─────────────────────────────────────────────
//  CONCEPT: AuthPage component
//
//  Shown when the user is NOT logged in.
//  Has two modes: "login" and "register"
//  toggled by the tab at the top.
//
//  On login:
//    - POST /auth/login with email + password
//    - Server returns access_token in JSON body
//    - Server sets httpOnly refresh cookie automatically
//    - We store access_token in memory
//    - Call onSuccess() to show the main app
//
//  On register:
//    - POST /auth/register to create account
//    - Automatically log in after registering
// ─────────────────────────────────────────────
function AuthPage({ onSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState(""); // only used for register
  const [role, setRole] = useState("user"); // "user" or "admin" — only on register
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    // Basic validation
    if (!email.trim() || !password.trim()) {
      return setError("Email and password are required");
    }
    if (mode === "register" && !name.trim()) {
      return setError("Name is required");
    }

    setError("");
    setLoading(true);

    try {
      if (mode === "register") {
        // ── STEP 1: Create account ──
        await axios.post("http://localhost:8000/auth/register", {
          name,
          email,
          password,
          role,   // send chosen role to backend
        });
        // ── STEP 2: Auto-login after registering ──
      }

      // Login (runs for both login tab AND after register)
      const res = await axios.post(
        "http://localhost:8000/auth/login",
        // URLSearchParams because FastAPI's OAuth2PasswordRequestForm
        // expects form data, not JSON
        new URLSearchParams({ username: email, password }),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          withCredentials: true, // tells browser to save the httpOnly cookie
        }
      );

      // Store access token in memory
      accessToken = res.data.access_token;

      // Tell App component we are now logged in
      onSuccess(res.data.user);
    } catch (err) {
      setError(err.response?.data?.detail || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  // Allow Enter key to submit
  const handleKeyDown = (e) => {
    if (e.key === "Enter") handleSubmit();
  };

  return (
    <div className="auth-root">
      <div className="auth-card">

        {/* App title */}
        <div className="auth-header">
          <h1>Product Tracker</h1>
          <p>Manage your inventory</p>
        </div>

        {/* Login / Register tab switcher */}
        <div className="auth-tabs">
          <button
            className={mode === "login" ? "active" : ""}
            onClick={() => { setMode("login"); setError(""); }}
          >
            Login
          </button>
          <button
            className={mode === "register" ? "active" : ""}
            onClick={() => { setMode("register"); setError(""); }}
          >
            Register
          </button>
        </div>

        {/* Name + Role fields — only shown on Register tab */}
        {mode === "register" && (
          <>
            <input
              className="auth-input"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
            />

            {/* Role selector — choose Admin or User at signup */}
            <select
              className="auth-input auth-select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
          </>
        )}

        <input
          className="auth-input"
          type="email"
          placeholder="Email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={handleKeyDown}
        />

        <input
          className="auth-input"
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={handleKeyDown}
        />

        {/* Error message */}
        {error && <div className="auth-error">{error}</div>}

        <button
          className="auth-btn"
          onClick={handleSubmit}
          disabled={loading}
        >
          {loading
            ? "Please wait..."
            : mode === "login"
            ? "Log in"
            : "Create account"}
        </button>

      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
//  Main App component
// ─────────────────────────────────────────────
function App() {
  // ─────────────────────────────────────────────
  //  CONCEPT: currentUser state
  //
  //  null  → not logged in → show AuthPage
  //  {...} → logged in     → show product dashboard
  //
  //  We also try a silent refresh on page load.
  //  If the refresh token cookie is still valid,
  //  the user won't need to log in again even after
  //  refreshing the page.
  // ─────────────────────────────────────────────
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false); // prevents flash of login screen

  // On app start — try to restore session silently
  useEffect(() => {
    const restoreSession = async () => {
      try {
        // Try to get a new access token using the stored refresh cookie
        const res = await axios.post(
          "http://localhost:8000/auth/refresh",
          {},
          { withCredentials: true }
        );
        accessToken = res.data.access_token;
        setCurrentUser(res.data.user);
      } catch {
        // No valid session — user needs to log in
        accessToken = null;
      } finally {
        setAuthChecked(true); // done checking, now render
      }
    };
    restoreSession();
  }, []);

  // ─────────────────────────────────────────────
  //  CONCEPT: Logout
  //
  //  1. Call /auth/logout on the server
  //     → server marks refresh token as revoked in DB
  //  2. Clear access token from memory
  //  3. Clear user state → AuthPage shows again
  //
  //  Even if the access token is stolen after logout,
  //  it expires in 15 minutes and can't be refreshed.
  // ─────────────────────────────────────────────
  const handleLogout = async () => {
    try {
      await api.post("/auth/logout", {}, { withCredentials: true });
    } catch {
      // Even if server call fails, clear local state
    }
    accessToken = null;
    setCurrentUser(null);
  };

  // ================================================================
  //  ADMIN PANEL STATE  (only used when role === "admin")
  // ================================================================

  // List of all users — fetched from GET /admin/users
  const [users, setUsers] = useState([]);

  // true while loading the users list
  const [usersLoading, setUsersLoading] = useState(false);

  // Controls whether the admin panel section is visible
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  // ----------------------------------------------------------------
  //  fetchUsers
  //  Calls GET /admin/users — only works if current user is admin.
  //  Token is auto-attached by the axios interceptor.
  // ----------------------------------------------------------------
  const fetchUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await api.get("/admin/users");
      setUsers(res.data);
    } catch (err) {
      showToast("Failed to load users", "error");
    } finally {
      setUsersLoading(false);
    }
  };

  // ----------------------------------------------------------------
  //  handleRoleChange
  //  Calls PUT /admin/users/{id}/role with the new role.
  //  After success, refreshes the users list so UI updates instantly.
  // ----------------------------------------------------------------
  const handleRoleChange = async (userId, newRole) => {
    try {
      await api.put(`/admin/users/${userId}/role`, { role: newRole });
      showToast(`Role updated to ${newRole}`);
      fetchUsers(); // refresh the list
    } catch (err) {
      showToast(err.response?.data?.detail || "Failed to update role", "error");
    }
  };



  // ── All your original product state ──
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
  const [sortConfig, setSortConfig] = useState({ key: "id", dir: "asc" });
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [loading, setLoading] = useState(false);

  // ── Toast helper — unchanged ──
  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2500);
  };

  // ── Fetch products — wrapped in useCallback so it can safely go in useEffect deps ──
  // useCallback means: React won’t recreate this function on every render.
  // Without it, fetchProducts would be a "new" function each render,
  // causing the useEffect below to run in an infinite loop.
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/products");
      setProducts(res.data);
    } catch (err) {
      showToast("Failed to fetch products", "error");
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch products when user logs in.
  // fetchProducts is stable (useCallback) so adding it to deps is safe.
  useEffect(() => {
    if (currentUser) fetchProducts();
  }, [currentUser, fetchProducts]);

  // ── Add product — unchanged logic ──
  const handleAdd = async () => {
    if (!form.name.trim()) return showToast("Product name is required", "error");
    if (!form.price || isNaN(form.price)) return showToast("Valid price required", "error");
    if (!form.quantity || isNaN(form.quantity)) return showToast("Valid quantity required", "error");

    try {
      await api.post("/products", {
        name: form.name,
        description: form.description,
        price: Number(form.price),
        quantity: Number(form.quantity),
      });
      setForm({ name: "", description: "", price: "", quantity: "" });
      await fetchProducts();
      showToast("Product added successfully");
    } catch (err) {
      showToast(err.response?.data?.detail || "Failed to add product", "error");
    }
  };

  // ── Edit / Save / Delete — unchanged logic ──
  const handleEdit = (p) => {
    setEditingId(p.id);
    setEditForm({ id: p.id, name: p.name, description: p.description, price: p.price, quantity: p.quantity });
  };

  const handleSave = async (id) => {
    try {
      await api.put(`/products/${id}`, {
        id,
        name: editForm.name,
        description: editForm.description,
        price: Number(editForm.price),
        quantity: Number(editForm.quantity),
      });
      setEditingId(null);
      await fetchProducts();
      showToast("Product updated");
    } catch (err) {
      showToast("Failed to update product", "error");
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/products/${id}`);
      setDeleteConfirm(null);
      await fetchProducts();
      showToast("Product deleted", "info");
    } catch (err) {
      showToast("Delete failed", "error");
    }
  };

  // ── Sort — unchanged ──
  const toggleSort = (key) => {
    setSortConfig((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
  };

  // ── Filter + sort — unchanged ──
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
          av = Number(av);
          bv = Number(bv);
        }
        if (av < bv) return sortConfig.dir === "asc" ? -1 : 1;
        if (av > bv) return sortConfig.dir === "asc" ? 1 : -1;
        return 0;
      });
  }, [products, search, sortConfig]);

  const totalValue = products.reduce((s, p) => s + Number(p.price) * p.quantity, 0);

  const getQtyClass = (qty) => {
    if (qty > 10) return "qty-badge qty-high";
    if (qty > 0) return "qty-badge qty-mid";
    return "qty-badge qty-low";
  };

  // ─────────────────────────────────────────────
  //  RENDER LOGIC
  //
  //  1. Still checking session → blank screen
  //     (prevents flash between login and dashboard)
  //  2. Not logged in → show AuthPage
  //  3. Logged in → show product dashboard
  // ─────────────────────────────────────────────
  if (!authChecked) {
    // Still checking if session exists — show nothing briefly
    return <div className="app-root" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
      <p style={{ color: "#888" }}>Loading...</p>
    </div>;
  }

  if (!currentUser) {
    return (
      <AuthPage
        onSuccess={(user) => setCurrentUser(user)}
      />
    );
  }

  // ── Logged-in dashboard ──
  return (
    <div className="app-root">

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.type}`}>{toast.msg}</div>
      )}

      {/* Delete modal */}
      {deleteConfirm && (
        <div className="overlay">
          <div className="modal">
            <h3>Delete Product?</h3>
            <div className="modal-actions">
              <button onClick={() => setDeleteConfirm(null)}>Cancel</button>
              <button onClick={() => handleDelete(deleteConfirm)}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="app-header">
        <h1>Product Management</h1>

        <div className="header-right">
          <span className="user-badge">
            {currentUser.name}
            <span className={`role-badge role-${currentUser.role}`}>
              {currentUser.role}
            </span>
          </span>

          <button onClick={fetchProducts}>Refresh</button>

          {/* Admin panel button — only shown to admins */}
          {currentUser.role === "admin" && (
            <button
              className="admin-btn"
              onClick={() => {
                setShowAdminPanel(!showAdminPanel);
                if (!showAdminPanel) fetchUsers(); // load users when opening
              }}
            >
              {showAdminPanel ? "Close Admin" : "Manage Users"}
            </button>
          )}

          <button className="logout-btn" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      {/* ============================================================
          ADMIN PANEL
          Only renders when:
            1. current user is admin
            2. showAdminPanel is true (clicked "Manage Users")

          Shows a table of all users with a role toggle button.
          Admin cannot change their own role (blocked by backend too).
      ============================================================ */}
      {currentUser.role === "admin" && showAdminPanel && (
        <div className="admin-panel">
          <h2 className="admin-title">User Management</h2>

          {usersLoading ? (
            <p className="admin-loading">Loading users...</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>NAME</th>
                  <th>EMAIL</th>
                  <th>ROLE</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.id}</td>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      {/* Role badge — same style as header */}
                      <span className={`role-badge role-${u.role}`}>
                        {u.role}
                      </span>
                    </td>
                    <td>
                      {/* Cannot change your own role */}
                      {u.id === currentUser.id ? (
                        <span className="admin-self">You</span>
                      ) : u.role === "user" ? (
                        // Currently a user → button to make admin
                        <button
                          className="role-btn make-admin"
                          onClick={() => handleRoleChange(u.id, "admin")}
                        >
                          Make Admin
                        </button>
                      ) : (
                        // Currently admin → button to demote to user
                        <button
                          className="role-btn make-user"
                          onClick={() => handleRoleChange(u.id, "user")}
                        >
                          Make User
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Add product form — unchanged */}
      <div className="panel">
        <input
          placeholder="Product name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <input
          placeholder="Description"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
        <input
          type="number"
          placeholder="Price"
          value={form.price}
          onChange={(e) => setForm({ ...form, price: e.target.value })}
        />
        <input
          type="number"
          placeholder="Quantity"
          value={form.quantity}
          onChange={(e) => setForm({ ...form, quantity: e.target.value })}
        />
        <button onClick={handleAdd}>Add Product</button>
      </div>

      {/* Search */}
      <input
        className="search-input"
        placeholder="Search..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {/* Table — unchanged */}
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
                <th key={key} onClick={() => toggleSort(key)}>
                  {label} <SortIcon col={key} sortConfig={sortConfig} />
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
                    <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                  </td>
                  <td>
                    <input value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
                  </td>
                  <td>
                    <input type="number" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} />
                  </td>
                  <td>
                    <input type="number" value={editForm.quantity} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} />
                  </td>
                  <td>
                    <button onClick={() => handleSave(p.id)}>Save</button>
                    <button onClick={() => setEditingId(null)}>Cancel</button>
                  </td>
                </tr>
              ) : (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>{p.name}</td>
                  <td>{p.description}</td>
                  <td>${Number(p.price).toFixed(2)}</td>
                  <td>
                    <span className={getQtyClass(p.quantity)}>{p.quantity}</span>
                  </td>
                  <td>
                    <button onClick={() => handleEdit(p)}>Edit</button>
                    <button onClick={() => setDeleteConfirm(p.id)}>Delete</button>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      )}

      <h3>Total Inventory Value: ${totalValue.toFixed(2)}</h3>

    </div>
  );
}

export default App;