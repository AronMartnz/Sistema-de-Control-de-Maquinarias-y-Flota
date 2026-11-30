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

  document.addEventListener("DOMContentLoaded", () => {
    const originalRender = window.renderizarModuloRespaldos;
    if (typeof originalRender === "function") {
      window.renderizarModuloRespaldos = function(...args) {
        const result = originalRender.apply(this, args);
        if (sessionStorage.getItem("corssen_modulo_respaldos_desbloqueado") === "true") {
          window.cargarAuditoriaCambios(true);
        }
        return result;
      };
    }
  });
})();
