const state = {
  modules: [],
  category: "ALL",
  search: "",
  selectedModule: null,
  settings: [],
};

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function toast(msg, isError = false) {
  const el = document.createElement("div");
  el.className = `toast ${isError ? "error" : ""}`;
  el.textContent = msg;
  $("toastContainer").appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function setConnectionUI(online, label) {
  $("connDot").className = `dot ${online ? "online" : "offline"}`;
  $("connLabel").textContent = label;
  $("connUrl").textContent = pikaBridge.apiBase;
}

function domToGlfwKey(e) {
  if (e.code.startsWith("Key")) return e.code.charCodeAt(3);
  if (e.code.startsWith("Digit")) return e.code.charCodeAt(5);
  const map = {
    Space: 32, Enter: 257, Tab: 258, Backspace: 259, Escape: 256,
    ShiftLeft: 340, ControlLeft: 341, AltLeft: 342,
    ShiftRight: 344, ControlRight: 345, AltRight: 346,
    ArrowRight: 262, ArrowLeft: 263, ArrowDown: 264, ArrowUp: 265,
  };
  if (map[e.code]) return map[e.code];
  if (e.code.startsWith("F")) {
    const n = parseInt(e.code.slice(1), 10);
    if (n >= 1 && n <= 12) return 289 + n;
  }
  return e.keyCode || 0;
}

async function syncAll() {
  try {
    let status = await pikaBridge.getStatus();

    // Auto-authenticate with patched client default credentials if needed
    if (!status.authenticated && !pikaBridge.token) {
      try {
        await pikaBridge.login("3Qi", "Admin3Qi");
        status = await pikaBridge.getStatus();
      } catch (_) {}
    }

    setConnectionUI(true, status.authenticated ? "Connected (Auth)" : "Connected");
    $("clientVersion").textContent = `v${status.version || "1.21.11"} • Port ${status.serverPort || 3001}`;
    $("statusDump").textContent = JSON.stringify(status, null, 2);

    if (Array.isArray(status.modules) && status.modules.length) {
      state.modules = status.modules;
    } else {
      state.modules = await pikaBridge.getModules();
    }

    rebuildCategoryNav();
    renderModules();
    loadConfigsUI();
    loadSystemUI();

    if (state.selectedModule) {
      selectModule(state.selectedModule);
    }
  } catch (err) {
    setConnectionUI(false, "Bridge Offline");
    $("statusDump").textContent =
      `Error connecting to ${pikaBridge.apiBase}:\n${err.message}\n\n` +
      `1. Launch the game and press your ClickGUI keybind once (starts port 3001).\n` +
      `2. Run your local bridge on port 8081.\n` +
      `3. Click Refresh.`;
  }
}

function rebuildCategoryNav() {
  const nav = $("categoryNav");
  const counts = { ALL: state.modules.length };
  for (const m of state.modules) {
    const cat = (m.category || "misc").toLowerCase();
    counts[cat] = (counts[cat] || 0) + 1;
  }

  nav.innerHTML = `<div class="nav-heading">Categories</div>`;
  for (const [cat, count] of Object.entries(counts)) {
    const btn = document.createElement("button");
    btn.className = `nav-item ${state.category === cat ? "active" : ""}`;
    btn.dataset.view = "modules";
    btn.dataset.category = cat;
    btn.innerHTML = `${cat === "ALL" ? "All Modules" : escapeHtml(cat)} <span class="badge">${count}</span>`;
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      $("view-modules").classList.add("active");
      state.category = cat;
      renderModules();
    });
    nav.appendChild(btn);
  }
}

function renderModules() {
  const grid = $("moduleGrid");
  grid.innerHTML = "";

  const q = state.search.toLowerCase();
  const filtered = state.modules.filter((m) => {
    const cat = (m.category || "misc").toLowerCase();
    const catOk = state.category === "ALL" || cat === state.category;
    const textOk = !q || m.name.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q);
    return catOk && textOk;
  });

  if (!filtered.length) {
    grid.innerHTML = `<div class="inspector-empty">No modules found. Start the local bridge and click Refresh.</div>`;
    return;
  }

  for (const mod of filtered) {
    const card = document.createElement("div");
    card.className = `module-card ${mod.enabled ? "enabled" : ""} ${state.selectedModule === mod.name ? "selected" : ""}`;
    card.innerHTML = `
      <div class="module-top">
        <div>
          <div class="module-name">${escapeHtml(mod.name)}</div>
          <div class="module-cat">${escapeHtml(mod.category || "misc")}</div>
        </div>
        <button class="switch ${mod.enabled ? "on" : ""}" aria-label="Toggle ${escapeHtml(mod.name)}"></button>
      </div>
      <div class="module-desc">${escapeHtml(mod.description || "No description")}</div>
    `;

    card.querySelector(".switch").addEventListener("click", async (e) => {
      e.stopPropagation();
      const next = !mod.enabled;
      try {
        await pikaBridge.toggleModule(mod.name, next);
        mod.enabled = next;
        renderModules();
        toast(`${mod.name} ${next ? "enabled" : "disabled"}`);
      } catch (err) {
        toast(err.message, true);
      }
    });

    card.addEventListener("click", () => selectModule(mod.name));
    grid.appendChild(card);
  }
}

async function selectModule(moduleName) {
  state.selectedModule = moduleName;
  renderModules();
  const inspector = $("inspector");
  inspector.innerHTML = `<div class="inspector-empty">Loading settings for ${escapeHtml(moduleName)}...</div>`;

  try {
    const settings = await pikaBridge.getSettings(moduleName);
    state.settings = settings;
    renderInspector(moduleName, settings);
  } catch (err) {
    inspector.innerHTML = `<div class="inspector-empty">Failed to load settings: ${escapeHtml(err.message)}</div>`;
  }
}

function renderInspector(moduleName, settings) {
  const inspector = $("inspector");
  inspector.innerHTML = `<h3>${escapeHtml(moduleName)}</h3>`;

  if (!settings.length) {
    inspector.innerHTML += `<div class="muted">This module has no configurable settings.</div>`;
    return;
  }

  for (const s of settings) {
    if (s.visible === false) continue;
    const row = document.createElement("div");
    row.className = "setting-row";

    if (s.type === "bool") {
      row.innerHTML = `
        <div class="setting-head">
          <span>${escapeHtml(s.name)}</span>
          <button class="switch ${s.value ? "on" : ""}"></button>
        </div>
        ${s.description ? `<div class="setting-desc">${escapeHtml(s.description)}</div>` : ""}
      `;
      row.querySelector(".switch").addEventListener("click", async () => {
        try {
          await pikaBridge.updateSetting(moduleName, s.name, !s.value);
          selectModule(moduleName);
        } catch (err) { toast(err.message, true); }
      });
    } else if (s.type === "int" || s.type === "float") {
      const step = s.decimals > 0 ? Math.pow(10, -s.decimals) : 1;
      row.innerHTML = `
        <div class="setting-head">
          <span>${escapeHtml(s.name)}</span>
          <span class="val-chip">${Number(s.value).toFixed(s.decimals || 0)}</span>
        </div>
        <div class="range-row">
          <input type="range" min="${s.min}" max="${s.max}" step="${step}" value="${s.value}" />
        </div>
      `;
      const input = row.querySelector("input");
      const chip = row.querySelector(".val-chip");
      input.addEventListener("input", () => { chip.textContent = Number(input.value).toFixed(s.decimals || 0); });
      input.addEventListener("change", async () => {
        try {
          await pikaBridge.updateSetting(moduleName, s.name, Number(input.value));
        } catch (err) { toast(err.message, true); }
      });
    } else if (s.type === "minmax") {
      const step = s.increment || 1;
      row.innerHTML = `
        <div class="setting-head">
          <span>${escapeHtml(s.name)}</span>
          <span class="val-chip">${s.valueMin} – ${s.valueMax}</span>
        </div>
        <div class="range-row">
          <small>Min</small>
          <input class="mm-min" type="range" min="${s.min}" max="${s.max}" step="${step}" value="${s.valueMin}" />
        </div>
        <div class="range-row">
          <small>Max</small>
          <input class="mm-max" type="range" min="${s.min}" max="${s.max}" step="${step}" value="${s.valueMax}" />
        </div>
      `;
      const minIn = row.querySelector(".mm-min");
      const maxIn = row.querySelector(".mm-max");
      const chip = row.querySelector(".val-chip");
      const push = async () => {
        const minV = Math.min(Number(minIn.value), Number(maxIn.value));
        const maxV = Math.max(Number(minIn.value), Number(maxIn.value));
        chip.textContent = `${minV} – ${maxV}`;
        try {
          await pikaBridge.updateSetting(moduleName, s.name, { min: minV, max: maxV });
        } catch (err) { toast(err.message, true); }
      };
      minIn.addEventListener("change", push);
      maxIn.addEventListener("change", push);
    } else if (s.type === "dropdown") {
      row.innerHTML = `
        <div class="setting-head"><span>${escapeHtml(s.name)}</span></div>
        <select>${(s.modes || []).map((m, i) => `<option value="${i}" ${i === s.value ? "selected" : ""}>${escapeHtml(m)}</option>`).join("")}</select>
      `;
      row.querySelector("select").addEventListener("change", async (e) => {
        try {
          await pikaBridge.updateSetting(moduleName, s.name, Number(e.target.value));
          selectModule(moduleName);
        } catch (err) { toast(err.message, true); }
      });
    } else if (s.type === "keybind") {
      row.innerHTML = `
        <div class="setting-head">
          <span>${escapeHtml(s.name)}</span>
          <span class="val-chip">${escapeHtml(s.keyName || "NONE")} (${escapeHtml(s.modeName || "Toggle")})</span>
        </div>
        <div class="btn-row">
          <button class="btn btn-sm btn-ghost btn-bind">Rebind Key</button>
          <button class="btn btn-sm btn-ghost btn-mode">Mode: ${escapeHtml(s.modeName || "Toggle")}</button>
          <button class="btn btn-sm btn-danger btn-reset">Reset</button>
        </div>
      `;
      const bindBtn = row.querySelector(".btn-bind");
      bindBtn.addEventListener("click", () => {
        bindBtn.textContent = "Press any key...";
        const onKey = async (e) => {
          e.preventDefault();
          window.removeEventListener("keydown", onKey, true);
          const code = domToGlfwKey(e);
          try {
            await pikaBridge.setKeybind(moduleName, s.name, code);
            selectModule(moduleName);
          } catch (err) { toast(err.message, true); }
        };
        window.addEventListener("keydown", onKey, true);
      });
      row.querySelector(".btn-mode").addEventListener("click", async () => {
        try {
          await pikaBridge.toggleKeybindMode(moduleName, s.name);
          selectModule(moduleName);
        } catch (err) { toast(err.message, true); }
      });
      row.querySelector(".btn-reset").addEventListener("click", async () => {
        try {
          await pikaBridge.resetKeybind(moduleName, s.name);
          selectModule(moduleName);
        } catch (err) { toast(err.message, true); }
      });
    } else if (s.type === "color") {
      row.innerHTML = `
        <div class="setting-head"><span>${escapeHtml(s.name)}</span><span class="val-chip">HSB</span></div>
        <div class="range-row"><small>H</small><input class="c-h" type="range" min="0" max="1" step="0.01" value="${s.hue ?? 0}" /></div>
        <div class="range-row"><small>S</small><input class="c-s" type="range" min="0" max="1" step="0.01" value="${s.sat ?? 1}" /></div>
        <div class="range-row"><small>B</small><input class="c-b" type="range" min="0" max="1" step="0.01" value="${s.bri ?? 1}" /></div>
      `;
      const pushColor = async () => {
        try {
          await pikaBridge.updateSetting(moduleName, s.name, {
            hue: Number(row.querySelector(".c-h").value),
            sat: Number(row.querySelector(".c-s").value),
            bri: Number(row.querySelector(".c-b").value),
          });
        } catch (err) { toast(err.message, true); }
      };
      row.querySelectorAll("input").forEach((i) => i.addEventListener("change", pushColor));
    }

    inspector.appendChild(row);
  }
}

async function loadConfigsUI() {
  try {
    const [cur, list] = await Promise.all([pikaBridge.currentConfig(), pikaBridge.listConfigs()]);
    $("activeConfigPill").textContent = `Config: ${cur.currentConfig || "default"}`;
    const box = $("localConfigList");
    box.innerHTML = "";
    for (const c of list) {
      const cfgName = c.name || c.filename.replace(/\.json$/i, "");
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `
        <div>
          <strong>${escapeHtml(cfgName)}</strong> ${c.isLastUsed ? '<span class="badge">Active</span>' : ""}
          <div class="muted">${escapeHtml(c.filename)} • ${c.size} bytes • ${escapeHtml(c.timestamp || "")}</div>
        </div>
        <div class="btn-row">
          <button class="btn btn-sm btn-primary btn-load">Load</button>
          <button class="btn btn-sm btn-danger btn-del">Delete</button>
        </div>
      `;
      item.querySelector(".btn-load").addEventListener("click", async () => {
        try { await pikaBridge.loadConfig(cfgName); toast(`Loaded ${cfgName}`); syncAll(); }
        catch (err) { toast(err.message, true); }
      });
      item.querySelector(".btn-del").addEventListener("click", async () => {
        try { await pikaBridge.deleteConfig(cfgName); toast(`Deleted ${cfgName}`); loadConfigsUI(); }
        catch (err) { toast(err.message, true); }
      });
      box.appendChild(item);
    }
  } catch (_) {}
}

async function loadCloudUI() {
  const box = $("cloudConfigList");
  box.innerHTML = `<div class="muted">Loading ConfigHub...</div>`;
  try {
    const list = await pikaBridge.listCloudConfigs();
    box.innerHTML = "";
    for (const c of list) {
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `
        <div>
          <strong>${escapeHtml(c.title || c.file)}</strong>
          <div class="muted">${escapeHtml(c.description || c.file)}</div>
        </div>
        <button class="btn btn-sm btn-primary">Download &amp; Load</button>
      `;
      item.querySelector("button").addEventListener("click", async () => {
        try { await pikaBridge.loadCloudConfig(c.file); toast(`Loaded cloud config: ${c.title || c.file}`); syncAll(); }
        catch (err) { toast(err.message, true); }
      });
      box.appendChild(item);
    }
  } catch (err) {
    box.innerHTML = `<div class="muted">Failed: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadSystemUI() {
  try {
    const [acct, disc] = await Promise.all([pikaBridge.getAccountStatus(), pikaBridge.getDiscordStatus()]);
    $("accountInfo").innerHTML = `
      <div class="muted">Account: <strong>${escapeHtml(acct.accountName || acct.name || "User")}</strong> (${acct.loggedIn ? "Logged In" : "Ready"})</div>
      <div class="muted">License: <strong>${escapeHtml(acct.licenseStatus || "Active")}</strong></div>
      <div class="muted">Discord: <strong>${disc.verified ? "Verified" : "Unverified"}</strong></div>
    `;
  } catch (_) {}
}

// Static Management Navigation
document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const view = btn.dataset.view;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    $(`view-${view}`).classList.add("active");
    if (view === "configs") loadConfigsUI();
    else if (view === "cloud") loadCloudUI();
    else if (view === "system") loadSystemUI();
  });
});

$("searchInput").addEventListener("input", (e) => { state.search = e.target.value; renderModules(); });
$("btnRefresh").addEventListener("click", syncAll);
$("btnRefreshScripts").addEventListener("click", async () => {
  try { await pikaBridge.refreshScripts(); toast("Scripts refreshed"); syncAll(); }
  catch (err) { toast(err.message, true); }
});

// Bridge Modal
$("btnBridgeModal").addEventListener("click", () => {
  $("inputApiUrl").value = pikaBridge.apiBase;
  $("inputToken").value = pikaBridge.token;
  $("bridgeModal").classList.remove("hidden");
});
$("btnCloseBridge").addEventListener("click", () => $("bridgeModal").classList.add("hidden"));
$("btnSaveBridge").addEventListener("click", () => {
  pikaBridge.setConfig($("inputApiUrl").value, $("inputToken").value);
  $("bridgeModal").classList.add("hidden");
  syncAll();
});
$("btnAutoDetect").addEventListener("click", async () => {
  const found = await pikaBridge.autoDetect();
  if (found) {
    $("inputApiUrl").value = found;
    toast(`Detected bridge at ${found}`);
  } else {
    toast("No local bridge or client found on ports 8081/3001", true);
  }
});

// Login Modal
$("btnAuthModal").addEventListener("click", () => $("authModal").classList.remove("hidden"));
$("btnCloseAuth").addEventListener("click", () => $("authModal").classList.add("hidden"));
$("btnSubmitLogin").addEventListener("click", async () => {
  try {
    await pikaBridge.login($("loginUser").value, $("loginPass").value);
    $("authModal").classList.add("hidden");
    toast("Authenticated");
    syncAll();
  } catch (err) {
    toast(err.message, true);
  }
});

// Configs & Cloud actions
$("btnSaveConfig").addEventListener("click", async () => {
  const name = $("newConfigName").value.trim() || "default";
  try { await pikaBridge.saveConfig(name); toast(`Saved ${name}`); loadConfigsUI(); }
  catch (err) { toast(err.message, true); }
});
$("btnReloadCloud").addEventListener("click", loadCloudUI);
$("btnUploadCloud").addEventListener("click", async () => {
  try {
    await pikaBridge.uploadCloudConfig($("cloudLocalName").value, $("cloudTitle").value, $("cloudDesc").value);
    toast("Uploaded to ConfigHub");
    loadCloudUI();
  } catch (err) { toast(err.message, true); }
});

// System buttons
$("btnDiscordAuth").addEventListener("click", async () => {
  try { const r = await pikaBridge.getDiscordAuthUrl(); if (r.url) window.open(r.url, "_blank"); }
  catch (err) { toast(err.message, true); }
});
$("btnDiscordReset").addEventListener("click", async () => {
  try { await pikaBridge.resetDiscord(); toast("Discord reset"); loadSystemUI(); }
  catch (err) { toast(err.message, true); }
});
$("btnLogout").addEventListener("click", async () => {
  try { await pikaBridge.logout(); toast("Logged out"); syncAll(); }
  catch (err) { toast(err.message, true); }
});
$("btnSelfDestruct").addEventListener("click", async () => {
  if (!confirm("Trigger self-destruct on the running client?")) return;
  try { await pikaBridge.selfDestruct(); toast("Self-destruct initiated"); }
  catch (err) { toast(err.message, true); }
});

// Boot
syncAll();