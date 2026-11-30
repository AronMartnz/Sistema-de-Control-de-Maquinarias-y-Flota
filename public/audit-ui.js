(() => {
  const PAGE_SIZE = 50;
  let auditEvents = [];
  let auditTotal = 0;
  let auditOffset = 0;
  let auditBusy = false;

  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);

  function setMessage(message, isError = false) {
    const body = byId("tbodyAuditoriaCambios");
    if (body) body.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:${isError ? "#b42318" : "#64748b"};">${escapeHtml(message)}</td></tr>`;
  }

  function ensureAuditPanel() {
    if (byId("panelAuditoriaCambios")) return true;
    const host = byId("vistaContenidoRespaldos") || byId("respaldosMantencion");
    if (!host) return false;
    const panel = document.createElement("section");
    panel.id = "panelAuditoriaCambios";
    panel.className = "caja-tabla";
    panel.style.cssText = "margin-top:24px;border:1px solid #dbe5f2;border-radius:16px;overflow:hidden;background:#fff;";
    panel.innerHTML = `
      <div class="caja-header" style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;">
        <div><h3 style="margin:0 0 5px;">🧾 Historial de cambios por módulo</h3>
        <span id="resumenAuditoriaCambios" style="font-size:12px;color:#64748b;">Registro de usuarios, registros y campos modificados.</span></div>
        <button type="button" class="btn-secundario" onclick="cargarAuditoriaCambios(true)">↻ Actualizar historial</button>
      </div>
      <div style="padding:10px 18px;color:#63728a;font-size:12px;">La auditoría registra cambios desde la activación; no genera historial retroactivo.</div>
      <div style="padding:8px 18px 16px;display:flex;flex-wrap:wrap;gap:9px;align-items:center;">
        <input id="filtroAuditoriaTexto" type="search" placeholder="Buscar usuario, módulo o registro…" oninput="filtrarAuditoriaCambios()" style="min-width:220px;flex:1;padding:9px 11px;border:1px solid #dbe3ed;border-radius:8px;">
        <select id="filtroAuditoriaModulo" onchange="cargarAuditoriaCambios(true)" style="padding:9px 10px;border:1px solid #dbe3ed;border-radius:8px;"><option value="">Todos los módulos</option></select>
        <select id="filtroAuditoriaUsuario" onchange="cargarAuditoriaCambios(true)" style="padding:9px 10px;border:1px solid #dbe3ed;border-radius:8px;"><option value="">Todos los usuarios</option></select>
        <select id="filtroAuditoriaAccion" onchange="cargarAuditoriaCambios(true)" style="padding:9px 10px;border:1px solid #dbe3ed;border-radius:8px;"><option value="">Todas las acciones</option><option value="CREATE">Creación</option><option value="UPDATE">Edición</option><option value="DELETE">Eliminación</option></select>
        <input id="filtroAuditoriaDesde" type="date" aria-label="Desde" onchange="cargarAuditoriaCambios(true)" style="padding:8px 9px;border:1px solid #dbe3ed;border-radius:8px;">
        <input id="filtroAuditoriaHasta" type="date" aria-label="Hasta" onchange="cargarAuditoriaCambios(true)" style="padding:8px 9px;border:1px solid #dbe3ed;border-radius:8px;">
      </div>
      <div class="tabla-responsive"><table class="tabla-general" style="min-width:840px;width:100%;"><thead><tr><th>Usuario</th><th>Acción</th><th>Módulo</th><th>Registro</th><th>Fecha y hora</th><th>Detalle</th></tr></thead>
      <tbody id="tbodyAuditoriaCambios"><tr><td colspan="6" style="text-align:center;padding:24px;color:#64748b;">Cargando historial…</td></tr></tbody></table></div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;color:#64748b;font-size:12px;">
        <span id="paginacionAuditoriaTexto">—</span><div style="display:flex;gap:8px;">
        <button type="button" class="btn-secundario" id="btnAuditoriaAnterior" onclick="cambiarPaginaAuditoria(-1)" disabled>‹ Anterior</button>
        <button type="button" class="btn-secundario" id="btnAuditoriaSiguiente" onclick="cambiarPaginaAuditoria(1)" disabled>Siguiente ›</button></div>
      </div>`;
    host.appendChild(panel);
    return true;
  }

  function getFilters() {
    const fromText = byId("filtroAuditoriaDesde")?.value || "";
    const toText = byId("filtroAuditoriaHasta")?.value || "";
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(auditOffset) });
    const module = byId("filtroAuditoriaModulo")?.value || "";
    const actor = byId("filtroAuditoriaUsuario")?.value || "";
    const action = byId("filtroAuditoriaAccion")?.value || "";
    if (module) params.set("module", module);
    if (actor) params.set("actor", actor);
    if (action) params.set("action", action);
    if (fromText) {
      const from = Date.parse(fromText + "T00:00:00");
      if (Number.isFinite(from)) params.set("from", String(from));
    }
    if (toText) {
      const to = Date.parse(toText + "T00:00:00");
      if (Number.isFinite(to)) params.set("to", String(to + 86400000 - 1));
    }
    return params;
  }

  function addFilterOptions(select, rows, valueKey, labelKey, firstLabel) {
    if (!select) return;
    const selected = select.value;
    const unique = new Map();
    rows.forEach((row) => {
      const value = row[valueKey];
      if (value) unique.set(value, row[labelKey] || value);
    });
    select.innerHTML = `<option value="">${escapeHtml(firstLabel)}</option>` +
      [...unique.entries()].map(([value, label]) =>
        `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`
      ).join("");
    if (unique.has(selected)) select.value = selected;
  }

  function formatDate(timestamp) {
    try {
      return new Intl.DateTimeFormat("es-CL", {
        dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago"
      }).format(new Date(Number(timestamp)));
    } catch (_) {
      return new Date(Number(timestamp)).toLocaleString("es-CL");
    }
  }

  function displayValue(value) {
    if (value === undefined) return "—";
    if (value === null) return "Sin valor";
    const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    return text.length > 6000 ? text.slice(0, 6000) + "\n… (contenido resumido)" : text;
  }

  function renderDetails(event) {
    const fields = Array.isArray(event.changed_fields) ? event.changed_fields : [];
    if (!fields.length) return "<span style='color:#8290a4'>Sin detalle de campos</span>";
    const before = event.before && typeof event.before === "object" ? event.before : {};
    const after = event.after && typeof event.after === "object" ? event.after : {};
    return `<details class="audit-change-details"><summary>Ver ${fields.length} campo(s)</summary>
      <div style="overflow:auto;margin-top:8px;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr><th style="text-align:left;padding:6px;border-bottom:1px solid #e5eaf1;">Campo</th><th style="text-align:left;padding:6px;border-bottom:1px solid #e5eaf1;">Antes</th><th style="text-align:left;padding:6px;border-bottom:1px solid #e5eaf1;">Después</th></tr></thead>
          <tbody>${fields.map((field) => `<tr>
            <td style="vertical-align:top;padding:7px;border-bottom:1px solid #eef1f5;font-weight:700;">${escapeHtml(field)}</td>
            <td style="vertical-align:top;padding:7px;border-bottom:1px solid #eef1f5;white-space:pre-wrap;max-width:280px;overflow-wrap:anywhere;">${escapeHtml(displayValue(before[field]))}</td>
            <td style="vertical-align:top;padding:7px;border-bottom:1px solid #eef1f5;white-space:pre-wrap;max-width:280px;overflow-wrap:anywhere;">${escapeHtml(displayValue(after[field]))}</td>
          </tr>`).join("")}</tbody>
        </table>
      </div></details>`;
  }

  function renderEvents() {
    const body = byId("tbodyAuditoriaCambios");
    if (!body) return;
    const query = (byId("filtroAuditoriaTexto")?.value || "").trim().toLowerCase();
    const visible = query ? auditEvents.filter((event) =>
      [event.actor_name, event.actor, event.module_name, event.record_id, event.action]
        .join(" ").toLowerCase().includes(query)
    ) : auditEvents;
    if (!visible.length) {
      setMessage(query ? "No hay eventos que coincidan con la búsqueda." : "Todavía no hay cambios registrados para estos filtros.");
    } else {
      const actionLabel = { CREATE: "Creó registro", UPDATE: "Editó registro", DELETE: "Eliminó registro", RESTORE: "Restauró registro" };
      const actionColor = { CREATE: "#16845b", UPDATE: "#a76c18", DELETE: "#b54747", RESTORE: "#365fc7" };
      body.innerHTML = visible.map((event) => {
        const label = actionLabel[event.action] || event.action;
        const color = actionColor[event.action] || "#536176";
        return `<tr>
          <td><strong>${escapeHtml(event.actor_name || event.actor)}</strong><br><small style="color:#8b97a9;">@${escapeHtml(event.actor)}</small></td>
          <td><span style="display:inline-block;padding:4px 8px;border-radius:999px;background:#f4f6fa;color:${color};font-size:11px;font-weight:700;">${escapeHtml(label)}</span></td>
          <td>${escapeHtml(event.module_name)}</td>
          <td><strong>${escapeHtml(event.record_id)}</strong></td>
          <td>${escapeHtml(formatDate(event.created_at))}</td>
          <td>${renderDetails(event)}</td>
        </tr>`;
      }).join("");
    }
    const first = auditTotal ? auditOffset + 1 : 0;
    const last = Math.min(auditOffset + PAGE_SIZE, auditTotal);
    const count = byId("paginacionAuditoriaTexto");
    if (count) count.textContent = auditTotal ? `Mostrando ${first}–${last} de ${auditTotal} eventos` : "Sin eventos";
    const prev = byId("btnAuditoriaAnterior");
    const next = byId("btnAuditoriaSiguiente");
    if (prev) prev.disabled = auditOffset <= 0;
    if (next) next.disabled = auditOffset + PAGE_SIZE >= auditTotal;
    const summary = byId("resumenAuditoriaCambios");
    if (summary) summary.textContent = auditTotal
      ? `${auditTotal.toLocaleString("es-CL")} eventos disponibles · ordenados del más reciente al más antiguo.`
      : "El historial se completa automáticamente cuando los usuarios crean, editan o eliminan registros.";
  }

  window.cargarAuditoriaCambios = async function(resetPage = false) {
    if (resetPage) auditOffset = 0;
    ensureAuditPanel();
    if (auditBusy) return;
    auditBusy = true;
    setMessage("Cargando historial de cambios…");
    try {
      const response = await fetch("/api/audit?" + getFilters().toString(), {
        method: "GET", credentials: "same-origin", cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.mensaje || data.error || "No se pudo cargar el historial.");
      auditEvents = Array.isArray(data.events) ? data.events : [];
      auditTotal = Number(data.total) || 0;
      addFilterOptions(byId("filtroAuditoriaModulo"), auditEvents, "module_key", "module_name", "Todos los módulos");
      addFilterOptions(byId("filtroAuditoriaUsuario"), auditEvents, "actor", "actor_name", "Todos los usuarios");
      renderEvents();
    } catch (error) {
      setMessage(error?.message || "No se pudo cargar la auditoría. Intenta nuevamente.", true);
    } finally {
      auditBusy = false;
    }
  };

  window.filtrarAuditoriaCambios = renderEvents;
  window.cambiarPaginaAuditoria = function(direction) {
    auditOffset = Math.max(0, auditOffset + Number(direction || 0) * PAGE_SIZE);
    window.cargarAuditoriaCambios(false);
  };

  let auditPanelLoaded = false;
  function syncAuditPanel() {
    const host = byId("vistaContenidoRespaldos") || byId("respaldosMantencion");
    if (!host) return;
    ensureAuditPanel();
    const content = byId("vistaContenidoRespaldos");
    const section = byId("respaldosMantencion");
    const unlockedByState = sessionStorage.getItem("corssen_modulo_respaldos_desbloqueado") === "true";
    const visible = content && section &&
      getComputedStyle(content).display !== "none" &&
      getComputedStyle(section).display !== "none";
    if ((unlockedByState || visible) && !auditPanelLoaded) {
      auditPanelLoaded = true;
      window.cargarAuditoriaCambios(true);
    }
  }

  // Mount immediately: this script is loaded after the backup host is in the document.
  syncAuditPanel();

  document.addEventListener("DOMContentLoaded", () => {
    const originalRender = window.renderizarModuloRespaldos;
    if (typeof originalRender === "function") {
      window.renderizarModuloRespaldos = function(...args) {
        const result = originalRender.apply(this, args);
        syncAuditPanel();
        return result;
      };
    }
    syncAuditPanel();
    // Keep the panel present if backup rendering replaces the section,
    // and detect when the protected content becomes visible.
    const auditObserver = new MutationObserver(syncAuditPanel);
    auditObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    });
  });
})();
