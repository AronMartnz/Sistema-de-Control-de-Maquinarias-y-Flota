import express from "express";
import path from "path";
import fs from "fs";
import bcrypt from "bcryptjs";

const app = express();
let PORT = 3000;
const portArgIdx = process.argv.indexOf("--port");
if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = parseInt(process.argv[portArgIdx + 1], 10);
    if (!isNaN(parsed) && parsed !== 8080) PORT = parsed;
}

// Configuración básica
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Log de peticiones y protección de archivos sensibles
app.use((req, res, next) => {
    if (req.path.toLowerCase() === "/usuarios.json") {
        return res.status(403).json({ error: "ACCESO_DENEGADO", mensaje: "Acceso prohibido." });
    }
    console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
    next();
});

const archivoUsuarios = path.join(process.cwd(), "usuarios.json");
const archivoConfigServicio = path.join(process.cwd(), "config_servicio.json");

// Función para leer configuración del servicio y cuota mensual
function leerConfigServicio(): {
    estadoServicio: "activo" | "suspendido";
    motivo: string;
    fechaModificacion: string;
    modificadoPor: string;
} {
    try {
        if (!fs.existsSync(archivoConfigServicio)) {
            const defaultConfig = {
                estadoServicio: "activo" as const,
                motivo: "Cuota mensual de respaldos y mantenimientos al día",
                fechaModificacion: new Date().toISOString(),
                modificadoPor: "admin"
            };
            fs.writeFileSync(archivoConfigServicio, JSON.stringify(defaultConfig, null, 4), "utf8");
            return defaultConfig;
        }

        const contenido = fs.readFileSync(archivoConfigServicio, "utf8");
        const parsed = JSON.parse(contenido);
        return {
            estadoServicio: parsed.estadoServicio === "suspendido" ? "suspendido" : "activo",
            motivo: parsed.motivo || "Cuota mensual de respaldos y mantenimientos pendiente de regularización",
            fechaModificacion: parsed.fechaModificacion || new Date().toISOString(),
            modificadoPor: parsed.modificadoPor || "admin"
        };
    } catch (error) {
        console.error("Error leyendo config_servicio.json:", error);
        return {
            estadoServicio: "activo",
            motivo: "Cuota mensual de respaldos y mantenimientos al día",
            fechaModificacion: new Date().toISOString(),
            modificadoPor: "admin"
        };
    }
}

// Función para guardar configuración del servicio
function guardarConfigServicio(config: any): boolean {
    try {
        fs.writeFileSync(archivoConfigServicio, JSON.stringify(config, null, 4), "utf8");
        const publicDir = path.join(process.cwd(), "public");
        if (fs.existsSync(publicDir)) {
            try {
                fs.writeFileSync(path.join(publicDir, "config_servicio.json"), JSON.stringify(config, null, 4), "utf8");
            } catch (_) {}
        }
        return true;
    } catch (error) {
        console.error("Error guardando config_servicio.json:", error);
        return false;
    }
}

const archivoConfigMantenimiento = path.join(process.cwd(), "config_mantenimiento.json");

function leerConfigMantenimiento(): any {
    try {
        if (!fs.existsSync(archivoConfigMantenimiento)) {
            const defaultConfig = {
                mantenimientoActivo: false,
                titulo: "Mantenimiento y Corrección de Errores del Sistema",
                motivo: "Mantenimiento preventivo, optimización de base de datos y corrección de incidencias",
                fechaInicio: "2026-09-30",
                horaInicio: "22:00",
                fechaFinEstimada: "2026-10-01",
                horaFinEstimada: "02:00",
                duracionEstimada: "4 horas",
                mensajePersonalizado: "La plataforma se encuentra temporalmente fuera de servicio por labores programadas de mantenimiento y optimización técnica ejecutadas por el Administrador General.",
                audienciaBloqueo: "todos_excepto_admin",
                usuariosBloqueados: ["daniel", "operador"],
                excepcionAdmin: "admin",
                clienteNotificacion: {
                    nombre: "Daniel Corssen",
                    empresa: "Corssen Logística y Maquinarias",
                    email: "contacto@corssen.cl",
                    whatsapp: "+56912345678"
                },
                calendario: [],
                historialAvisos: []
            };
            fs.writeFileSync(archivoConfigMantenimiento, JSON.stringify(defaultConfig, null, 2), "utf8");
            return defaultConfig;
        }
        return JSON.parse(fs.readFileSync(archivoConfigMantenimiento, "utf8"));
    } catch (e) {
        console.error("Error leyendo config_mantenimiento.json:", e);
        return {
            mantenimientoActivo: false,
            audienciaBloqueo: "todos_excepto_admin",
            usuariosBloqueados: ["daniel", "operador"]
        };
    }
}

function guardarConfigMantenimiento(cfg: any): boolean {
    try {
        fs.writeFileSync(archivoConfigMantenimiento, JSON.stringify(cfg, null, 2), "utf8");
        const publicDir = path.join(process.cwd(), "public");
        if (fs.existsSync(publicDir)) {
            try {
                fs.writeFileSync(path.join(publicDir, "config_mantenimiento.json"), JSON.stringify(cfg, null, 2), "utf8");
            } catch (_) {}
        }
        return true;
    } catch (e) {
        console.error("Error guardando config_mantenimiento.json:", e);
        return false;
    }
}

// Función para leer usuarios
function leerUsuarios(): any[] | null {
    try {
        if (!fs.existsSync(archivoUsuarios)) {
            const defaultUsers = [
                {
                    usuario: "admin",
                    password: "$2b$10$uYTOyaJeHb9FQfOosVFElehPB3AntqhXGSMUTUbJGjYTXv.KLx/x2", // admin
                    nombre: "Administrador General",
                    rol: "admin",
                    avatar: "avatar-admin",
                    estado: "activo"
                },
                {
                    usuario: "operador",
                    password: "$2b$10$qac5xGf7UI3udD4j88V/O.OiWQUFBa5qJX3Yb.V5YpbmMR8FWzYL6", // 1234
                    nombre: "Operador Principal",
                    rol: "operador",
                    avatar: "avatar-mecanico",
                    estado: "activo"
                }
            ];
            fs.writeFileSync(archivoUsuarios, JSON.stringify(defaultUsers, null, 4), "utf8");
            return defaultUsers;
        }

        const contenido = fs.readFileSync(archivoUsuarios, "utf8");
        const parsed = JSON.parse(contenido);
        // Garantizar que todos tengan avatar, estado y corregir posibles erratas en nombres
        let modificado = false;
        parsed.forEach((u: any) => {
            if (!u.avatar) {
                u.avatar = (u.rol === "admin") ? "avatar-admin" : "avatar-mecanico";
                modificado = true;
            }
            if (u.nombre && u.nombre.includes("Corsser")) {
                u.nombre = u.nombre.replace(/Corsser/gi, "Corssen");
                modificado = true;
            }
            if (!u.estado) {
                u.estado = "activo";
                modificado = true;
            }
            if (String(u.usuario).toLowerCase() === "admin") {
                u.estado = "activo"; // El administrador nunca está suspendido
            }
        });
        if (modificado) {
            fs.writeFileSync(archivoUsuarios, JSON.stringify(parsed, null, 4), "utf8");
        }
        return parsed;
    } catch (error) {
        console.error("Error leyendo usuarios.json:", error);
        return null;
    }
}

// Función para guardar usuarios
function guardarUsuarios(usuarios: any[]): boolean {
    try {
        fs.writeFileSync(archivoUsuarios, JSON.stringify(usuarios, null, 4), "utf8");
        return true;
    } catch (error) {
        console.error("Error guardando usuarios.json:", error);
        return false;
    }
}

// Middleware para verificar permisos de Administrador
function verificarAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
    const usuarioHeader = req.headers["x-usuario"];

    if (!usuarioHeader) {
        return res.status(401).json({ mensaje: "No estás autenticado. Falta encabezado de usuario." });
    }

    const usuarios = leerUsuarios();
    if (!usuarios) {
        return res.status(500).json({ mensaje: "Error al leer la base de datos de usuarios." });
    }

    const usuarioEncontrado = usuarios.find(
        u => String(u.usuario).toLowerCase() === String(usuarioHeader).toLowerCase()
    );

    if (!usuarioEncontrado) {
        return res.status(401).json({ mensaje: "El usuario especificado no existe." });
    }

    if (String(usuarioEncontrado.rol).toLowerCase() !== "admin") {
        return res.status(403).json({ mensaje: "No tienes permisos de administrador." });
    }

    next();
}


const auditFilePath = path.join(process.cwd(), "backups", "audit_log.json");
function leerAuditLocal(): any[] {
    try {
        if (fs.existsSync(auditFilePath)) {
            const parsed = JSON.parse(fs.readFileSync(auditFilePath, "utf8"));
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (_) {}
    return [];
}
function registrarAuditLocal(req: express.Request, moduleKey: string, moduleName: string, recordId: string, action: string, beforeObj: any, afterObj: any) {
    try {
        const actor = String(req.headers["x-usuario"] || "sistema").toLowerCase().trim();
        const usuarios = leerUsuarios() || [];
        const found = usuarios.find((u: any) => String(u.usuario || "").toLowerCase() === actor);
        const oldO = beforeObj && typeof beforeObj === "object" ? beforeObj : {};
        const newO = afterObj && typeof afterObj === "object" ? afterObj : {};
        const fields = [...new Set([...Object.keys(oldO), ...Object.keys(newO)])].filter(f => JSON.stringify(oldO[f]) !== JSON.stringify(newO[f]));
        if (action === "UPDATE" && fields.length === 0) return;
        const list = leerAuditLocal();
        list.unshift({
            id: "AUD-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
            actor,
            actor_name: found?.nombre || actor,
            role: String(found?.rol || "operador").toLowerCase(),
            module_key: moduleKey,
            module_name: moduleName,
            record_id: recordId,
            action,
            changed_fields: fields,
            before: beforeObj ?? null,
            after: afterObj ?? null,
            created_at: Date.now()
        });
        try { fs.mkdirSync(path.dirname(auditFilePath), { recursive: true }); } catch (_) {}
        fs.writeFileSync(auditFilePath, JSON.stringify(list.slice(0, 5000), null, 2), "utf8");
    } catch (_) {}
}

function verificarPermisoProgramaMantencion(req: express.Request, res: express.Response, next: express.NextFunction) {
    const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
    if (!usuarioHeader) {
        return res.status(401).json({ mensaje: "No estás autenticado. Falta encabezado de usuario." });
    }
    const usuarios = leerUsuarios();
    if (!usuarios) {
        return res.status(500).json({ mensaje: "Error al leer la base de datos de usuarios." });
    }
    const usuarioEncontrado = usuarios.find(
        u => String(u.usuario).toLowerCase() === usuarioHeader
    );
    if (!usuarioEncontrado) {
        return res.status(401).json({ mensaje: "El usuario especificado no existe." });
    }
    const rolLower = String(usuarioEncontrado.rol || "").toLowerCase().trim();
    const userLower = String(usuarioEncontrado.usuario || "").toLowerCase().trim();
    const nombreLower = String(usuarioEncontrado.nombre || "").toLowerCase().trim();
    if (rolLower === "admin" || userLower.startsWith("rodrigo") || nombreLower.startsWith("rodrigo")) {
        return next();
    }
    return res.status(403).json({ mensaje: "No tienes permisos para editar en el Programa de Mantención." });
}

// =====================================================
// RUTAS API
// =====================================================

// Health check
app.get(["/api/health", "/health", "/prueba"], (req, res) => {
    res.json({ status: "ok", service: "CORSSEN Logística API" });
});

// Login
app.post("/api/login", async (req, res) => {
    try {
        const { usuario, password } = req.body;

        if (!usuario || !password) {
            return res.status(400).json({ mensaje: "Usuario y contraseña son obligatorios." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo base de datos de usuarios." });
        }

        const usuarioEncontrado = usuarios.find(
            u => String(u.usuario).toLowerCase() === String(usuario).toLowerCase().trim()
        );

        if (!usuarioEncontrado) {
            return res.status(401).json({ mensaje: "Usuario o contraseña incorrectos." });
        }

        // Comparar contraseña con bcrypt o fallback seguro
        let passwordCorrecta = false;
        if (usuarioEncontrado.password.startsWith("$2a$") || usuarioEncontrado.password.startsWith("$2b$")) {
            passwordCorrecta = await bcrypt.compare(password, usuarioEncontrado.password);
        } else {
            // Si estaba en texto plano, compatibilizar y migrar a hash
            passwordCorrecta = (password === usuarioEncontrado.password);
            if (passwordCorrecta) {
                usuarioEncontrado.password = await bcrypt.hash(password, 10);
                guardarUsuarios(usuarios);
            }
        }

        if (!passwordCorrecta) {
            return res.status(401).json({ mensaje: "Usuario o contraseña incorrectos." });
        }

        // Solo el Administrador General (usuario "admin") tiene acceso garantizado permanente
        // Daniel y operadores corresponden a la cuenta cliente y quedan suspendidos si la cuota no está al día
        const esSuperAdmin = (usuarioEncontrado.usuario.toLowerCase() === "admin");
        const configServicio = leerConfigServicio();

        // VALIDACIÓN DE SUSPENSIÓN POR CUOTA MENSUAL O VENTANA DE MANTENIMIENTO ACTIVA
        if (!esSuperAdmin) {
            // 0. Validación de Ventana de Mantenimiento Activa (Exclusivo: solo 'admin' puede ingresar)
            const configMantenimiento = leerConfigMantenimiento();
            if (configMantenimiento && configMantenimiento.mantenimientoActivo) {
                const bloquearTodos = configMantenimiento.audienciaBloqueo === "todos_excepto_admin";
                const uNorm = usuarioEncontrado.usuario.toLowerCase().trim();
                const enListaBloqueados = Array.isArray(configMantenimiento.usuariosBloqueados) && 
                    configMantenimiento.usuariosBloqueados.some((u: string) => u.toLowerCase() === uNorm);

                if (bloquearTodos || enListaBloqueados) {
                    return res.status(403).json({
                        error: "MANTENIMIENTO_ACTIVO",
                        mantenimiento: true,
                        suspendido: true,
                        titulo: configMantenimiento.titulo || "Ventana de Mantenimiento en Progreso",
                        mensaje: configMantenimiento.mensajePersonalizado || "La plataforma se encuentra temporalmente fuera de servicio por labores programadas de mantenimiento y optimización técnica.",
                        motivo: configMantenimiento.motivo || "Trabajos técnicos y optimización programada",
                        fechaFinEstimada: configMantenimiento.fechaFinEstimada || "",
                        horaFinEstimada: configMantenimiento.horaFinEstimada || ""
                    });
                }
            }

            // 1. Suspensión global de servicio por no pago de cuota de respaldos y mantenimiento
            if (configServicio.estadoServicio === "suspendido") {
                return res.status(403).json({
                    error: "SERVICIO_SUSPENDIDO",
                    mensaje: "Acceso suspendido temporalmente por concepto de cuota mensual de respaldos y mantenimientos pendiente de regularización.",
                    motivo: configServicio.motivo || "Cuota mensual de respaldos y mantenimientos pendiente de pago",
                    suspendido: true
                });
            }

            // 2. Suspensión individual del usuario
            if (usuarioEncontrado.estado === "suspendido") {
                return res.status(403).json({
                    error: "USUARIO_SUSPENDIDO",
                    mensaje: "Tu cuenta de usuario ha sido suspendida temporalmente por la administración.",
                    motivo: "Acceso individual suspendido por concepto de cuota de servicio o mantención",
                    suspendido: true
                });
            }
        }

        res.json({
            mensaje: "Inicio de sesión correcto",
            usuario: usuarioEncontrado.usuario,
            nombre: usuarioEncontrado.nombre,
            rol: usuarioEncontrado.rol,
            avatar: usuarioEncontrado.avatar || (usuarioEncontrado.rol === "admin" ? "avatar-admin" : "avatar-mecanico"),
            estado: usuarioEncontrado.estado || "activo",
            estadoServicio: configServicio.estadoServicio
        });
    } catch (error) {
        console.error("Error en login:", error);
        res.status(500).json({ mensaje: "Error interno del servidor en login." });
    }
});

// Obtener usuarios (Solo admin)
app.get("/api/usuarios", verificarAdmin, (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || (req as any).usuario || "").toLowerCase().trim();
        const esAdminGeneral = (usuarioHeader === "admin");
        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error al leer usuarios." });
        }

        // Ocultar totalmente el usuario 'admin' (Administrador General) para que Daniel y operadores no lo vean
        const usuariosVisibles = esAdminGeneral
            ? usuarios
            : usuarios.filter((u: any) => String(u.usuario || "").toLowerCase().trim() !== "admin");

        const usuariosSeguros = usuariosVisibles.map((u: any) => {
            const uLower = String(u.usuario || "").toLowerCase().trim();
            const passVisible = u.password_plana || (!String(u.password || "").startsWith("$2") ? u.password : (uLower === "admin" ? "admin123" : "1234"));
            return {
                usuario: u.usuario,
                nombre: u.nombre,
                rol: u.rol,
                avatar: u.avatar || (u.rol === "admin" ? "avatar-admin" : "avatar-mecanico"),
                estado: uLower === "admin" ? "activo" : (u.estado || "activo"),
                ...(esAdminGeneral ? { password_visible: passVisible } : {})
            };
        });

        res.json(usuariosSeguros);
    } catch (error) {
        console.error("Error al obtener usuarios:", error);
        res.status(500).json({ mensaje: "Error al obtener la lista de usuarios." });
    }
});

// Crear usuario (Solo admin)
app.post("/api/usuarios", verificarAdmin, async (req, res) => {
    try {
        const { usuario, nombre, password, rol, avatar } = req.body;

        if (!usuario || !nombre || !password || !rol) {
            return res.status(400).json({ mensaje: "Todos los campos son obligatorios." });
        }

        if (String(usuario).toLowerCase().trim() === "admin") {
            return res.status(400).json({ mensaje: "El nombre de usuario 'admin' está reservado por el sistema." });
        }

        if (password.length < 4) {
            return res.status(400).json({ mensaje: "La contraseña debe tener al menos 4 caracteres." });
        }

        if (rol !== "admin" && rol !== "operador") {
            return res.status(400).json({ mensaje: "El rol seleccionado debe ser 'admin' u 'operador'." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo usuarios." });
        }

        const usuarioExiste = usuarios.some(
            u => String(u.usuario).toLowerCase() === String(usuario).toLowerCase().trim()
        );

        if (usuarioExiste) {
            return res.status(409).json({ mensaje: "El nombre de usuario ya está registrado." });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const avatarAsignado = avatar && typeof avatar === "string" && avatar.trim().length > 0 
            ? avatar.trim() 
            : (rol === "admin" ? "avatar-admin" : "avatar-mecanico");

        usuarios.push({
            usuario: usuario.trim(),
            password: passwordHash,
            password_plana: String(password).trim(),
            nombre: nombre.trim(),
            rol: rol,
            avatar: avatarAsignado,
            estado: "activo"
        });

        guardarUsuarios(usuarios);

        res.json({ mensaje: "Usuario creado correctamente.", avatar: avatarAsignado });
    } catch (error) {
        console.error("Error creando usuario:", error);
        res.status(500).json({ mensaje: "Error interno del servidor al crear usuario." });
    }
});

// Actualizar avatar de un usuario (Admin o el propio usuario)
app.patch("/api/usuarios/:usuario/avatar", async (req, res) => {
    try {
        const usuarioHeader = req.headers["x-usuario"];
        const usuarioObjetivo = decodeURIComponent(req.params.usuario).trim();
        const { avatar } = req.body;

        if (!usuarioHeader) {
            return res.status(401).json({ mensaje: "No autenticado." });
        }

        if (!avatar || typeof avatar !== "string" || avatar.trim().length === 0) {
            return res.status(400).json({ mensaje: "El avatar o imagen es obligatorio." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo usuarios." });
        }

        const solicitante = usuarios.find(
            u => String(u.usuario).toLowerCase() === String(usuarioHeader).toLowerCase()
        );

        if (!solicitante) {
            return res.status(401).json({ mensaje: "Usuario solicitante no existe." });
        }

        const esMismoUsuario = String(usuarioHeader).toLowerCase() === String(usuarioObjetivo).toLowerCase();
        const esAdmin = String(solicitante.rol).toLowerCase() === "admin";

        if (String(usuarioObjetivo).toLowerCase() === "admin" && String(usuarioHeader).toLowerCase() !== "admin") {
            return res.status(403).json({ mensaje: "Acceso denegado: No tienes permisos para modificar este avatar." });
        }

        if (!esMismoUsuario && !esAdmin) {
            return res.status(403).json({ mensaje: "No tienes permiso para modificar el avatar de otro usuario." });
        }

        const indice = usuarios.findIndex(
            u => String(u.usuario).toLowerCase() === String(usuarioObjetivo).toLowerCase()
        );

        if (indice === -1) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        usuarios[indice].avatar = avatar;
        guardarUsuarios(usuarios);

        res.json({ 
            mensaje: "Imagen de perfil actualizada correctamente.", 
            usuario: usuarios[indice].usuario,
            avatar: usuarios[indice].avatar 
        });
    } catch (error) {
        console.error("Error actualizando avatar:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar avatar." });
    }
});

// Actualizar avatar del perfil propio activo
app.patch("/api/perfil/avatar", async (req, res) => {
    try {
        const usuarioHeader = req.headers["x-usuario"];
        const { avatar } = req.body;

        if (!usuarioHeader) {
            return res.status(401).json({ mensaje: "No autenticado." });
        }

        if (!avatar || typeof avatar !== "string" || avatar.trim().length === 0) {
            return res.status(400).json({ mensaje: "El avatar es obligatorio." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo usuarios." });
        }

        const indice = usuarios.findIndex(
            u => String(u.usuario).toLowerCase() === String(usuarioHeader).toLowerCase()
        );

        if (indice === -1) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        usuarios[indice].avatar = avatar;
        guardarUsuarios(usuarios);

        res.json({ 
            mensaje: "Tu imagen de perfil ha sido actualizada.", 
            usuario: usuarios[indice].usuario,
            avatar: usuarios[indice].avatar 
        });
    } catch (error) {
        console.error("Error actualizando avatar de perfil:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar avatar." });
    }
});

// Cambiar contraseña (Solo admin)
app.patch("/api/usuarios/:usuario/password", verificarAdmin, async (req, res) => {
    try {
        const usuarioObjetivo = decodeURIComponent(req.params.usuario).trim();
        const solicitanteHeader = String(req.headers["x-usuario"] || (req as any).usuario || "").toLowerCase().trim();
        if (usuarioObjetivo.toLowerCase() === "admin" && solicitanteHeader !== "admin") {
            return res.status(403).json({ mensaje: "Acceso denegado: No tiene permisos para modificar la contraseña de este usuario." });
        }

        const { nuevaPassword } = req.body;

        if (!nuevaPassword || nuevaPassword.length < 4) {
            return res.status(400).json({ mensaje: "La contraseña debe tener al menos 4 caracteres." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo usuarios." });
        }

        const indice = usuarios.findIndex(
            u => String(u.usuario).toLowerCase() === usuarioObjetivo.toLowerCase()
        );

        if (indice === -1) {
            return res.status(404).json({ mensaje: "El usuario no existe." });
        }

        usuarios[indice].password = await bcrypt.hash(nuevaPassword, 10);
        usuarios[indice].password_plana = String(nuevaPassword).trim();
        guardarUsuarios(usuarios);

        res.json({ mensaje: "Contraseña cambiada correctamente." });
    } catch (error) {
        console.error("Error cambiando contraseña:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar la contraseña." });
    }
});

// Eliminar usuario (Solo admin)
app.delete("/api/usuarios/:usuario", verificarAdmin, (req, res) => {
    try {
        const usuarioEliminar = decodeURIComponent(req.params.usuario);

        if (usuarioEliminar.toLowerCase() === "admin") {
            return res.status(403).json({ mensaje: "El usuario administrador principal no se puede eliminar." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo usuarios." });
        }

        const usuariosActualizados = usuarios.filter(
            u => String(u.usuario).toLowerCase() !== String(usuarioEliminar).toLowerCase().trim()
        );

        if (usuariosActualizados.length === usuarios.length) {
            return res.status(404).json({ mensaje: "El usuario no existe." });
        }

        guardarUsuarios(usuariosActualizados);
        res.json({ mensaje: "Usuario eliminado correctamente." });
    } catch (error) {
        console.error("Error eliminando usuario:", error);
        res.status(500).json({ mensaje: "Error interno al eliminar usuario." });
    }
});

// Actualizar datos de un usuario (Nombre y Rol - PUT/POST/PATCH - Solo Admin)
const handlerActualizarUsuario = (req: express.Request, res: express.Response) => {
    try {
        const usuarioObjetivo = decodeURIComponent(req.params.usuario).trim();
        const solicitanteHeader = String(req.headers["x-usuario"] || (req as any).usuario || "").toLowerCase().trim();
        if (usuarioObjetivo.toLowerCase() === "admin" && solicitanteHeader !== "admin") {
            return res.status(403).json({ mensaje: "Acceso denegado: El usuario Administrador General no puede ser modificado." });
        }

        let { nombre, rol } = req.body;

        if (!nombre || typeof nombre !== "string" || nombre.trim().length === 0) {
            return res.status(400).json({ mensaje: "El nombre es obligatorio." });
        }

        nombre = nombre.trim();
        if (nombre.includes("Corsser")) {
            nombre = nombre.replace(/Corsser/gi, "Corssen");
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo base de datos de usuarios." });
        }

        const usuarioIndex = usuarios.findIndex(
            u => String(u.usuario).toLowerCase() === usuarioObjetivo.toLowerCase()
        );

        if (usuarioIndex === -1) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        usuarios[usuarioIndex].nombre = nombre;
        if (rol && (rol === "admin" || rol === "operador")) {
            if (usuarioObjetivo.toLowerCase() !== "admin") {
                usuarios[usuarioIndex].rol = rol;
            }
        }

        if (req.body.estado && (req.body.estado === "activo" || req.body.estado === "suspendido")) {
            if (usuarioObjetivo.toLowerCase() !== "admin") {
                usuarios[usuarioIndex].estado = req.body.estado;
            }
        }

        guardarUsuarios(usuarios);
        res.json({ mensaje: "Datos de usuario actualizados correctamente.", usuario: usuarios[usuarioIndex] });
    } catch (error) {
        console.error("Error actualizando usuario:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar usuario." });
    }
};

app.put("/api/usuarios/:usuario", verificarAdmin, handlerActualizarUsuario);
app.post("/api/usuarios/:usuario", verificarAdmin, handlerActualizarUsuario);
app.patch("/api/usuarios/:usuario", verificarAdmin, handlerActualizarUsuario);

// Endpoint: Obtener estado global del servicio y cuota mensual
app.get("/api/servicio/estado", (req, res) => {
    try {
        const config = leerConfigServicio();
        res.json(config);
    } catch (error) {
        console.error("Error obteniendo estado del servicio:", error);
        res.status(500).json({ mensaje: "Error al obtener estado del servicio." });
    }
});

// Endpoint: Cambiar estado global del servicio (Solo Administrador General 'admin' - Suspender / Reactivar acceso a clientes)
app.post("/api/servicio/estado", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({
                error: "NO_AUTORIZADO",
                mensaje: "Acceso denegado: Solo el Administrador General (admin) tiene autorización para suspender o reactivar el servicio."
            });
        }

        const { estadoServicio, motivo } = req.body;
        if (estadoServicio !== "activo" && estadoServicio !== "suspendido") {
            return res.status(400).json({ mensaje: "El estado debe ser 'activo' o 'suspendido'." });
        }

        const configActual = leerConfigServicio();
        const nuevaConfig = {
            estadoServicio,
            motivo: (motivo && String(motivo).trim()) || (estadoServicio === "suspendido" ? "Cuota mensual de respaldos y mantenimientos pendiente de pago" : "Cuota mensual de respaldos y mantenimientos al día"),
            fechaModificacion: new Date().toISOString(),
            modificadoPor: usuarioHeader
        };

        guardarConfigServicio(nuevaConfig);

        const accionTxt = estadoServicio === "suspendido"
            ? "Acceso de clientes suspendido preventivamente por cuota mensual de respaldos y mantenimiento."
            : "Acceso de clientes reactivado con éxito (cuota al día).";

        res.json({
            mensaje: accionTxt,
            config: nuevaConfig
        });
    } catch (error) {
        console.error("Error actualizando estado del servicio:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar estado del servicio." });
    }
});

// Endpoint: Alternar suspensión individual de un usuario cliente/operador (Solo Administrador General 'admin')
const handleSuspensionUsuario = (req: any, res: any) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || req.body?.adminUsuario || req.body?.usuarioAdmin || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({
                error: "NO_AUTORIZADO",
                mensaje: "Acceso denegado: Solo el Administrador General (admin) puede suspender o reactivar usuarios."
            });
        }

        const usuarioObjetivo = decodeURIComponent(req.params.usuario).trim().toLowerCase();
        const { estado } = req.body;

        if (usuarioObjetivo === "admin") {
            return res.status(403).json({ mensaje: "El Administrador General tiene acceso permanente y no puede ser suspendido." });
        }

        if (estado !== "activo" && estado !== "suspendido") {
            return res.status(400).json({ mensaje: "El estado debe ser 'activo' o 'suspendido'." });
        }

        const usuarios = leerUsuarios();
        if (!usuarios) {
            return res.status(500).json({ mensaje: "Error leyendo base de datos de usuarios." });
        }

        const idx = usuarios.findIndex(u => u.usuario.toLowerCase() === usuarioObjetivo);
        if (idx === -1) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        usuarios[idx].estado = estado;
        guardarUsuarios(usuarios);

        const msg = estado === "suspendido"
            ? `Inicio de sesión suspendido para '${usuarios[idx].usuario}' por cuota de respaldo/mantenimiento.`
            : `Inicio de sesión reactivado para '${usuarios[idx].usuario}'.`;

        res.json({ mensaje: msg, usuario: usuarios[idx].usuario, estado });
    } catch (error) {
        console.error("Error cambiando estado individual de usuario:", error);
        res.status(500).json({ mensaje: "Error interno al modificar estado del usuario." });
    }
};
app.patch("/api/usuarios/:usuario/estado", handleSuspensionUsuario);
app.post("/api/usuarios/:usuario/estado", handleSuspensionUsuario);

// ========================================================
// ENDPOINTS: CONTROL DE VENTANA DE MANTENIMIENTO Y CALENDARIO (EXCLUSIVO ADMIN GENERAL)
// ========================================================
app.get("/api/mantenimiento/config", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        const cfg = leerConfigMantenimiento();

        if (usuarioHeader === "admin") {
            return res.json(cfg);
        }

        res.json({
            mantenimientoActivo: !!cfg.mantenimientoActivo,
            titulo: cfg.titulo || "Mantenimiento del Sistema",
            motivo: cfg.motivo || "Labores técnicas de optimización",
            fechaInicio: cfg.fechaInicio || "",
            horaInicio: cfg.horaInicio || "",
            fechaFinEstimada: cfg.fechaFinEstimada || "",
            horaFinEstimada: cfg.horaFinEstimada || "",
            duracionEstimada: cfg.duracionEstimada || "",
            mensajePersonalizado: cfg.mensajePersonalizado || ""
        });
    } catch (error) {
        console.error("Error obteniendo config de mantenimiento:", error);
        res.status(500).json({ error: "Error al obtener configuración de mantenimiento." });
    }
});

app.post("/api/mantenimiento/config", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({
                error: "NO_AUTORIZADO",
                mensaje: "Acceso denegado: Este módulo de control es exclusivo para el Administrador General (admin)."
            });
        }

        const cfgActual = leerConfigMantenimiento();
        const nuevaCfg = {
            ...cfgActual,
            ...req.body,
            fechaModificacion: new Date().toISOString(),
            modificadoPor: "admin"
        };
        guardarConfigMantenimiento(nuevaCfg);

        res.json({
            ok: true,
            mensaje: nuevaCfg.mantenimientoActivo
                ? "Ventana de mantenimiento ACTIVADA. Las conexiones de clientes y operadores están restringidas."
                : "Ventana de mantenimiento FINALIZADA. Plataforma operativa para todos los usuarios.",
            config: nuevaCfg
        });
    } catch (error: any) {
        console.error("Error guardando config de mantenimiento:", error);
        res.status(500).json({ error: error.message });
    }
});

app.post("/api/mantenimiento/calendario", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({ error: "NO_AUTORIZADO" });
        }

        const cfg = leerConfigMantenimiento();
        if (!Array.isArray(cfg.calendario)) cfg.calendario = [];

        const eventoId = req.body.id || ("MNT-" + Date.now());
        const evento = {
            id: eventoId,
            titulo: req.body.titulo || "Mantenimiento Programado",
            tipo: req.body.tipo || "PREVENTIVO",
            fecha: req.body.fecha || new Date().toISOString().split("T")[0],
            hora: req.body.hora || "22:00",
            duracion: req.body.duracion || "2 horas",
            estado: req.body.estado || "PROGRAMADO",
            motivo: req.body.motivo || "Optimización técnica y mantención",
            notificadoEmail: !!req.body.notificadoEmail,
            notificadoWhatsapp: !!req.body.notificadoWhatsapp,
            creadoEn: req.body.creadoEn || new Date().toISOString()
        };

        const idx = cfg.calendario.findIndex((e: any) => e.id === eventoId);
        if (idx >= 0) {
            cfg.calendario[idx] = { ...cfg.calendario[idx], ...evento };
        } else {
            cfg.calendario.unshift(evento);
        }

        guardarConfigMantenimiento(cfg);
        res.json({ ok: true, evento, calendario: cfg.calendario });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.delete("/api/mantenimiento/calendario/:id", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({ error: "NO_AUTORIZADO" });
        }

        const idEvento = req.params.id;
        const cfg = leerConfigMantenimiento();
        if (Array.isArray(cfg.calendario)) {
            cfg.calendario = cfg.calendario.filter((e: any) => e.id !== idEvento);
            guardarConfigMantenimiento(cfg);
        }
        res.json({ ok: true, mensaje: "Evento eliminado", calendario: cfg.calendario });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post("/api/mantenimiento/notificar", (req, res) => {
    try {
        const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
        if (usuarioHeader !== "admin") {
            return res.status(403).json({ error: "NO_AUTORIZADO" });
        }

        const cfg = leerConfigMantenimiento();
        if (!Array.isArray(cfg.historialAvisos)) cfg.historialAvisos = [];

        const registroAviso = {
            id: "NOTIF-" + Date.now(),
            canal: req.body.canal || "whatsapp",
            destinatario: req.body.destinatario || "",
            mensaje: req.body.mensaje || "",
            fechaEnvio: new Date().toLocaleDateString("es-CL"),
            horaEnvio: new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
            timestamp: Date.now(),
            eventoId: req.body.eventoId || null
        };

        cfg.historialAvisos.unshift(registroAviso);
        if (cfg.historialAvisos.length > 50) cfg.historialAvisos = cfg.historialAvisos.slice(0, 50);

        if (req.body.eventoId && Array.isArray(cfg.calendario)) {
            const ev = cfg.calendario.find((e: any) => e.id === req.body.eventoId);
            if (ev) {
                if (req.body.canal === "whatsapp") ev.notificadoWhatsapp = true;
                if (req.body.canal === "email") ev.notificadoEmail = true;
            }
        }

        guardarConfigMantenimiento(cfg);
        res.json({ ok: true, mensaje: "Aviso registrado exitosamente", registro: registroAviso });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

// ========================================================
// ENDPOINTS: PROGRAMA MAESTRO DE MANTENCIÓN Y EQUIPOS
// ========================================================
const archivoPrograma = path.join(process.cwd(), "programa.json");

function leerPrograma(): any[] {
    try {
        if (!fs.existsSync(archivoPrograma)) {
            return [];
        }
        const data = fs.readFileSync(archivoPrograma, "utf8");
        return JSON.parse(data);
    } catch (e) {
        console.error("Error leyendo programa.json:", e);
        return [];
    }
}

function guardarPrograma(prog: any[]): boolean {
    try {
        fs.writeFileSync(archivoPrograma, JSON.stringify(prog, null, 4), "utf8");
        return true;
    } catch (e) {
        console.error("Error guardando programa.json:", e);
        return false;
    }
}

app.get("/api/programa", (req, res) => {
    res.json(leerPrograma());
});

app.put("/api/programa/:cod", verificarPermisoProgramaMantencion, (req, res) => {
    try {
        const cod = decodeURIComponent(req.params.cod).trim();
        const datosEquipo = req.body || {};
        let programa = leerPrograma();

        const index = programa.findIndex(p => String(p.cod).toLowerCase() === cod.toLowerCase());
        const prevItem = index !== -1 ? { ...programa[index] } : null;
        const nextItem = index !== -1
            ? { ...programa[index], ...datosEquipo, cod: programa[index].cod, actualizado_en: new Date().toISOString() }
            : { ...datosEquipo, cod: cod, actualizado_en: new Date().toISOString() };
        if (index !== -1) {
            programa[index] = nextItem;
        } else {
            programa.push(nextItem);
        }

        guardarPrograma(programa);
        registrarAuditLocal(req, "corssen_programa_v2", "Programa de mantención", nextItem.cod, prevItem ? "UPDATE" : "CREATE", prevItem, nextItem);

        // Sincronizar de inmediato el último backup en disco para que /api/backup/obtener/ultimo tenga el estado actualizado
        try {
            const indexPath = path.join(backupsDir, "historial_backups.json");
            if (fs.existsSync(indexPath)) {
                const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
                if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                    const bPath = path.join(backupsDir, `${historial[0].id}.json`);
                    if (fs.existsSync(bPath)) {
                        const bData = JSON.parse(fs.readFileSync(bPath, "utf8"));
                        if (bData && bData.data && Array.isArray(bData.data.corssen_programa_v2)) {
                            const bIdx = bData.data.corssen_programa_v2.findIndex((p: any) => String(p.cod).toLowerCase() === cod.toLowerCase());
                            if (bIdx !== -1) {
                                bData.data.corssen_programa_v2[bIdx] = { ...bData.data.corssen_programa_v2[bIdx], ...datosEquipo, cod: bData.data.corssen_programa_v2[bIdx].cod };
                            } else {
                                bData.data.corssen_programa_v2.push({ ...datosEquipo, cod });
                            }
                            if (Array.isArray(bData.data.flota_maquinarias_v3) && datosEquipo.estado) {
                                const mIdx = bData.data.flota_maquinarias_v3.findIndex((m: any) => (m.numeroMaquinaria || m.id || "").toLowerCase() === cod.toLowerCase());
                                if (mIdx !== -1) {
                                    bData.data.flota_maquinarias_v3[mIdx].estado = datosEquipo.estado;
                                }
                            }
                            bData.timestamp = Date.now();
                            fs.writeFileSync(bPath, JSON.stringify(bData, null, 2), "utf8");
                        }
                    }
                }
            }
        } catch (eSyncBkp) {
            console.warn("Advertencia sincronizando último backup con programa:", eSyncBkp);
        }

        res.json({ mensaje: "Mantención de equipo actualizada con éxito", equipo: datosEquipo });
    } catch (error) {
        console.error("Error actualizando programa:", error);
        res.status(500).json({ mensaje: "Error interno al actualizar mantención del equipo." });
    }
});

app.delete("/api/programa/:cod", verificarAdmin, (req, res) => {
    try {
        const cod = decodeURIComponent(req.params.cod).trim().toLowerCase();
        let programa = leerPrograma();
        const prevItem = programa.find(p => String(p.cod).toLowerCase() === cod) || null;
        programa = programa.filter(p => String(p.cod).toLowerCase() !== cod);
        guardarPrograma(programa);
        if (prevItem) registrarAuditLocal(req, "corssen_programa_v2", "Programa de mantención", prevItem.cod || cod.toUpperCase(), "DELETE", prevItem, null);

        // Limpiar también del último backup en disco si existe
        try {
            const indexPath = path.join(backupsDir, "historial_backups.json");
            if (fs.existsSync(indexPath)) {
                const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
                if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                    const bPath = path.join(backupsDir, `${historial[0].id}.json`);
                    if (fs.existsSync(bPath)) {
                        const bData = JSON.parse(fs.readFileSync(bPath, "utf8"));
                        if (bData && bData.data) {
                            if (Array.isArray(bData.data.corssen_programa_v2)) {
                                bData.data.corssen_programa_v2 = bData.data.corssen_programa_v2.filter((p: any) => String(p.cod).toLowerCase() !== cod);
                            }
                            if (Array.isArray(bData.data.flota_maquinarias_v3)) {
                                bData.data.flota_maquinarias_v3 = bData.data.flota_maquinarias_v3.filter((m: any) => (m.numeroMaquinaria || m.id || "").toLowerCase() !== cod);
                            }
                            if (Array.isArray(bData.data.flota_vehiculos_v3)) {
                                bData.data.flota_vehiculos_v3 = bData.data.flota_vehiculos_v3.filter((v: any) => (v.codigo || v.id || v.patente || "").toLowerCase() !== cod);
                            }
                            bData.timestamp = Date.now();
                            fs.writeFileSync(bPath, JSON.stringify(bData, null, 2), "utf8");
                        }
                    }
                }
            }
        } catch (eSyncBkp) {
            console.warn("Advertencia limpiando backup tras delete programa:", eSyncBkp);
        }

        res.json({ mensaje: "Equipo eliminado del programa con éxito" });
    } catch (error) {
        console.error("Error eliminando equipo del programa:", error);
        res.status(500).json({ mensaje: "Error interno al eliminar equipo del programa." });
    }
});

// ==========================================
// ENDPOINTS DE FICHAS TÉCNICAS (MAQUINARIAS Y VEHÍCULOS)
// ==========================================
const archivoFichas = path.join(process.cwd(), "fichas.json");

function leerFichas(): Record<string, any> {
    try {
        if (fs.existsSync(archivoFichas)) {
            const data = fs.readFileSync(archivoFichas, "utf8");
            return JSON.parse(data);
        }
        // Fallback: seed desde el último backup si existe
        const indexPath = path.join(backupsDir, "historial_backups.json");
        if (fs.existsSync(indexPath)) {
            const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
            if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                const bPath = path.join(backupsDir, `${historial[0].id}.json`);
                if (fs.existsSync(bPath)) {
                    const bData = JSON.parse(fs.readFileSync(bPath, "utf8"));
                    if (bData?.data?.corssen_fichas_v2) {
                        guardarFichas(bData.data.corssen_fichas_v2);
                        return bData.data.corssen_fichas_v2;
                    }
                }
            }
        }
        return {};
    } catch (e) {
        console.error("Error leyendo fichas.json:", e);
        return {};
    }
}

function guardarFichas(fichas: Record<string, any>): boolean {
    try {
        fs.writeFileSync(archivoFichas, JSON.stringify(fichas, null, 4), "utf8");
        return true;
    } catch (e) {
        console.error("Error guardando fichas.json:", e);
        return false;
    }
}

app.get("/api/fichas", (req, res) => {
    res.json(leerFichas());
});

app.get("/api/fichas/:cod", (req, res) => {
    const cod = decodeURIComponent(req.params.cod).trim().toUpperCase();
    const fichas = leerFichas();
    if (fichas[cod]) {
        res.json({ codigo: cod, ...fichas[cod] });
    } else {
        res.status(404).json({ error: `Ficha técnica no encontrada para ${cod}` });
    }
});

app.put("/api/fichas/:cod", verificarAdmin, (req, res) => {
    try {
        const cod = decodeURIComponent(req.params.cod).trim().toUpperCase();
        const datosFicha = req.body || {};
        let fichas = leerFichas();
        fichas[cod] = { ...datosFicha, codigo: cod, actualizado_en: new Date().toISOString() };
        guardarFichas(fichas);

        // Sincronizar de inmediato el último backup en disco para que /api/backup/obtener/ultimo tenga la ficha actualizada
        try {
            const indexPath = path.join(backupsDir, "historial_backups.json");
            if (fs.existsSync(indexPath)) {
                const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
                if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                    const bPath = path.join(backupsDir, `${historial[0].id}.json`);
                    if (fs.existsSync(bPath)) {
                        const bData = JSON.parse(fs.readFileSync(bPath, "utf8"));
                        if (bData && bData.data) {
                            if (!bData.data.corssen_fichas_v2 || typeof bData.data.corssen_fichas_v2 !== "object") {
                                bData.data.corssen_fichas_v2 = {};
                            }
                            bData.data.corssen_fichas_v2[cod] = fichas[cod];
                            bData.timestamp = Date.now();
                            fs.writeFileSync(bPath, JSON.stringify(bData, null, 2), "utf8");
                        }
                    }
                }
            }
        } catch (eSyncBkp) {
            console.warn("Advertencia sincronizando último backup con ficha:", eSyncBkp);
        }

        res.json({ mensaje: `Ficha técnica de ${cod} guardada con éxito en el servidor`, ficha: fichas[cod] });
    } catch (error) {
        console.error("Error guardando ficha técnica:", error);
        res.status(500).json({ mensaje: "Error interno al guardar ficha técnica." });
    }
});

app.delete("/api/fichas/:cod", verificarAdmin, (req, res) => {
    try {
        const cod = decodeURIComponent(req.params.cod).trim().toUpperCase();
        let fichas = leerFichas();
        if (fichas[cod]) {
            delete fichas[cod];
            guardarFichas(fichas);

            // Sincronizar de inmediato el último backup en disco
            try {
                const indexPath = path.join(backupsDir, "historial_backups.json");
                if (fs.existsSync(indexPath)) {
                    const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
                    if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                        const bPath = path.join(backupsDir, `${historial[0].id}.json`);
                        if (fs.existsSync(bPath)) {
                            const bData = JSON.parse(fs.readFileSync(bPath, "utf8"));
                            if (bData?.data?.corssen_fichas_v2?.[cod]) {
                                delete bData.data.corssen_fichas_v2[cod];
                                bData.timestamp = Date.now();
                                fs.writeFileSync(bPath, JSON.stringify(bData, null, 2), "utf8");
                            }
                        }
                    }
                }
            } catch (eSyncBkp) {
                console.warn("Advertencia sincronizando eliminación en último backup:", eSyncBkp);
            }

            res.json({ mensaje: `Ficha técnica de ${cod} eliminada del servidor` });
        } else {
            res.status(404).json({ error: "Ficha no encontrada" });
        }
    } catch (error) {
        console.error("Error eliminando ficha técnica:", error);
        res.status(500).json({ mensaje: "Error interno al eliminar ficha técnica." });
    }
});

// ==========================================
// ENDPOINTS DE COPIAS DE SEGURIDAD Y BACKUPS
// ==========================================
const backupsDir = path.join(process.cwd(), "backups");
if (!fs.existsSync(backupsDir)) {
    try { fs.mkdirSync(backupsDir, { recursive: true }); } catch (_) {}
}

app.post("/api/backup/guardar", (req, res) => {
    try {
        const body = req.body || {};
        const backupId = body.id || ("SNP-SERVER-" + Date.now());
        const timestamp = body.timestamp || Date.now();
        const fecha = body.fecha || new Date().toLocaleDateString("es-CL");
        const hora = body.hora || new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

        const snapshotMeta = {
          id: backupId,
          fecha: fecha,
          hora: hora,
          timestamp: timestamp,
          motivo: body.motivo || "Copia de Seguridad Automática",
          tipo: body.tipo || "AUTOMATICO_SERVIDOR",
          usuario: body.usuario || "Sistema Corssen",
          resumen: body.resumen || {},
          origen: "Servidor Node"
        };

        const archivoPath = path.join(backupsDir, `${backupId}.json`);
        fs.writeFileSync(archivoPath, JSON.stringify({ ...snapshotMeta, data: body.data }, null, 2), "utf8");

        // Sincronizar fichas.json y programa.json con el estado recibido si están presentes
        if (body.data?.corssen_fichas_v2 && typeof body.data.corssen_fichas_v2 === "object") {
            try {
                const fActuales = leerFichas();
                guardarFichas({ ...fActuales, ...body.data.corssen_fichas_v2 });
            } catch (_) {}
        }
        if (body.data?.corssen_programa_v2 && Array.isArray(body.data.corssen_programa_v2)) {
            try {
                guardarPrograma(body.data.corssen_programa_v2);
            } catch (_) {}
        }

        // Guardar index de historial
        const indexPath = path.join(backupsDir, "historial_backups.json");
        let historial: any[] = [];
        if (fs.existsSync(indexPath)) {
            try { historial = JSON.parse(fs.readFileSync(indexPath, "utf8")); } catch (_) {}
        }
        historial.unshift(snapshotMeta);
        if (historial.length > 30) historial = historial.slice(0, 30);
        fs.writeFileSync(indexPath, JSON.stringify(historial, null, 2), "utf8");

        res.json({ mensaje: "Copia de seguridad guardada exitosamente en el servidor", id: backupId, snapshot: snapshotMeta });
    } catch (err: any) {
        console.error("Error guardando backup:", err);
        res.status(500).json({ error: "Error al procesar respaldo: " + err.message });
    }
});

app.get("/api/backup/historial", (req, res) => {
    try {
        const indexPath = path.join(backupsDir, "historial_backups.json");
        let historial: any[] = [];
        if (fs.existsSync(indexPath)) {
            historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
        }
        res.json(historial);
    } catch (err: any) {
        res.status(500).json({ error: "Error leyendo historial de backups" });
    }
});

app.get("/api/backup/estado", (req, res) => {
    try {
        const indexPath = path.join(backupsDir, "historial_backups.json");
        let historial: any[] = [];
        if (fs.existsSync(indexPath)) {
            historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
        }
        res.json({
            estado: "ACTIVO",
            servicios: {
                d1_sql: true,
                kv_storage: true,
                cron_triggers: true
            },
            cron_configuracion: {
                frecuencia: "Cada hora (0 * * * *)",
                descripcion: "Disparado automáticamente por Cloudflare Cron Triggers"
            },
            ultimo_respaldo: historial.length > 0 ? historial[0] : null,
            total_respaldos_guardados: historial.length
        });
    } catch (err: any) {
        res.status(500).json({ error: "Error obteniendo estado de respaldos" });
    }
});

app.post("/api/backup/cron-ejecutar", (req, res) => {
    try {
        const indexPath = path.join(backupsDir, "historial_backups.json");
        let historial: any[] = [];
        if (fs.existsSync(indexPath)) {
            historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
        }
        const ultimo = historial.length > 0 ? historial[0] : null;
        const timestamp = Date.now();
        const backupId = "SNP-CRON-" + timestamp;
        const snapshotMeta = {
            id: backupId,
            fecha: new Date().toLocaleDateString("es-CL"),
            hora: new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            timestamp: timestamp,
            motivo: "Respaldo Automático Programado (Cloudflare Cron)",
            tipo: "CRON_AUTOMATICO",
            usuario: "Cloudflare Cron Trigger",
            resumen: ultimo?.resumen || {},
            origen: "Servidor Node & Cloudflare"
        };
        const archivoPath = path.join(backupsDir, `${backupId}.json`);
        fs.writeFileSync(archivoPath, JSON.stringify({ ...snapshotMeta, data: {} }, null, 2), "utf8");
        historial.unshift(snapshotMeta);
        if (historial.length > 30) historial = historial.slice(0, 30);
        fs.writeFileSync(indexPath, JSON.stringify(historial, null, 2), "utf8");
        res.json({ ok: true, id: backupId, snapshot: snapshotMeta });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/backup/obtener/:id", (req, res) => {
    try {
        let bId = req.params.id;
        const esUltimo = (bId === "ultimo");
        if (esUltimo) {
            const indexPath = path.join(backupsDir, "historial_backups.json");
            if (fs.existsSync(indexPath)) {
                const historial = JSON.parse(fs.readFileSync(indexPath, "utf8"));
                if (Array.isArray(historial) && historial.length > 0 && historial[0].id) {
                    bId = historial[0].id;
                }
            }
        }
        const archivoPath = path.join(backupsDir, `${bId}.json`);
        if (fs.existsSync(archivoPath)) {
            const data = JSON.parse(fs.readFileSync(archivoPath, "utf8"));
            // Si se solicita el último backup, reconciliar con programa.json para garantizar consistencia total
            if (esUltimo && data && data.data) {
                const programaActual = leerPrograma();
                if (Array.isArray(programaActual) && programaActual.length > 0) {
                    if (!Array.isArray(data.data.corssen_programa_v2)) data.data.corssen_programa_v2 = [];
                    programaActual.forEach((progItem: any) => {
                        if (!progItem.cod) return;
                        const pIdx = data.data.corssen_programa_v2.findIndex((p: any) => String(p.cod).toLowerCase() === String(progItem.cod).toLowerCase());
                        if (pIdx !== -1) {
                            data.data.corssen_programa_v2[pIdx] = { ...data.data.corssen_programa_v2[pIdx], ...progItem };
                        } else {
                            data.data.corssen_programa_v2.push(progItem);
                        }
                        if (Array.isArray(data.data.flota_maquinarias_v3) && progItem.estado) {
                            const mIdx = data.data.flota_maquinarias_v3.findIndex((m: any) => (m.numeroMaquinaria || m.id || "").toLowerCase() === String(progItem.cod).toLowerCase());
                            if (mIdx !== -1) {
                                data.data.flota_maquinarias_v3[mIdx].estado = progItem.estado;
                            }
                        }
                    });
                }

                // Reconciliar con fichas técnicas
                const fichasActuales = leerFichas();
                if (fichasActuales && typeof fichasActuales === "object") {
                    if (!data.data.corssen_fichas_v2 || typeof data.data.corssen_fichas_v2 !== "object") {
                        data.data.corssen_fichas_v2 = {};
                    }
                    if (!Array.isArray(data.data.flota_vehiculos_v3)) data.data.flota_vehiculos_v3 = [];
                    if (!Array.isArray(data.data.flota_maquinarias_v3)) data.data.flota_maquinarias_v3 = [];

                    Object.entries(fichasActuales).forEach(([cod, fData]: [string, any]) => {
                        if (!cod || !fData) return;
                        const codUpper = cod.toUpperCase();
                        data.data.corssen_fichas_v2[cod] = { ...data.data.corssen_fichas_v2[cod], ...fData };
                        const nombreFinal = fData.nombre || codUpper;
                        const marcaFinal = fData.marca || "";
                        const modeloFinal = fData.modelo || "";
                        const patLimpia = (fData.patente || (fData.motor && fData.motor.includes("-") ? fData.motor.replace(/patente:\s*/gi, "").trim() : codUpper));
                        const capacidadFinal = fData.capacidad && fData.capacidad !== "-" ? fData.capacidad : "";
                        const anioFinal = fData.anio && fData.anio !== "-" ? (parseInt(fData.anio) || 2024) : 2024;
                        const estadoFinal = fData.estado || "Operativo";
                        const respFinal = fData.responsable || "Aron Martinez";
                        const catFinal = (fData.categoria || "").toUpperCase();

                        const esVehiculo = codUpper.startsWith("CAM") || codUpper.startsWith("CMN") || catFinal === "MÓVILES";
                        if (esVehiculo) {
                            const vIdx = data.data.flota_vehiculos_v3.findIndex((v: any) => (v.codigo || v.id || v.patente || "").toUpperCase() === codUpper);
                            const vItem = {
                                id: codUpper,
                                codigo: codUpper,
                                nombre: nombreFinal,
                                patente: patLimpia,
                                marca: marcaFinal || "Vehículo",
                                modelo: modeloFinal || "Pickup",
                                capacidad: capacidadFinal || "1 TON",
                                anio: anioFinal,
                                combustible: "Diésel",
                                kilometraje: parseInt(String(fData.horometro || '0').replace(/\D/g, '')) || 0,
                                estado: estadoFinal,
                                responsable: respFinal
                            };
                            if (vIdx !== -1) {
                                data.data.flota_vehiculos_v3[vIdx] = { ...data.data.flota_vehiculos_v3[vIdx], ...vItem };
                            } else {
                                data.data.flota_vehiculos_v3.push(vItem);
                            }
                        } else if (catFinal !== "AUXILIARES" && catFinal !== "MARÍTIMO") {
                            const mIdx = data.data.flota_maquinarias_v3.findIndex((m: any) => (m.numeroMaquinaria || m.id || m.codigo || "").toUpperCase() === codUpper);
                            const mItem = {
                                id: codUpper,
                                numeroMaquinaria: codUpper,
                                patenteMaquinaria: patLimpia,
                                tipoMaquinaria: nombreFinal,
                                marcaMaquinaria: marcaFinal || "Maquinaria",
                                modeloMaquinaria: modeloFinal || "Estándar",
                                capacidadMaquinaria: capacidadFinal || "Pesado",
                                anioMaquinaria: anioFinal,
                                combustibleMaquinaria: "Diésel",
                                horometro: parseInt(String(fData.horometro || '0').replace(/\D/g, '')) || 0,
                                estado: estadoFinal,
                                responsable: respFinal
                            };
                            if (mIdx !== -1) {
                                data.data.flota_maquinarias_v3[mIdx] = { ...data.data.flota_maquinarias_v3[mIdx], ...mItem };
                            } else {
                                data.data.flota_maquinarias_v3.push(mItem);
                            }
                        }
                    });
                }
            }
            return res.json(data);
        }
        res.status(404).json({ error: "Respaldo no encontrado" });
    } catch (err: any) {
        res.status(500).json({ error: "Error leyendo archivo de respaldo" });
    }
});

// Prueba del servidor
app.get("/prueba", (req, res) => {
    res.send("EL SERVIDOR DE CONTROL DE FLOTA ESTA FUNCIONANDO CORRECTAMENTE");
});

// Archivos estáticos y rutas
const publicPath = path.join(process.cwd(), "public");

// Endpoint para descarga directa del Standalone HTML
app.get(["/descargar-html", "/api/descargar-html"], (req, res) => {
    const htmlPath = path.join(publicPath, "corssen_sistema_flota_offline.html");
    if (fs.existsSync(htmlPath)) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.download(htmlPath, "corssen_control_flota_completo.html");
    }
    // Fallback si no existe: empaquetar index + style + script
    try {
        const indexHtml = fs.readFileSync(path.join(publicPath, "index.html"), "utf8");
        const styleCss = fs.readFileSync(path.join(publicPath, "style.css"), "utf8");
        const scriptJs = fs.readFileSync(path.join(publicPath, "script.js"), "utf8");
        let standalone = indexHtml.replace('<link rel="stylesheet" href="/style.css">', `<style>\n${styleCss}\n</style>`);
        standalone = standalone.replace('<script src="/script.js"></script>', `<script>\n${scriptJs}\n</script>`);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="corssen_control_flota_completo.html"');
        return res.send(standalone);
    } catch (err) {
        return res.status(500).json({ error: "Error generando archivo HTML" });
    }
});

// Endpoint para descarga directa del ZIP
app.get(["/descargar-zip", "/api/descargar-zip", "/proyecto_control_flota.zip", "/corssen_logistica_v1.zip", "/archivos_corregidos_corssen.zip", "/corssen_flota.zip"], (req, res) => {
    const zipPath = path.join(publicPath, "archivos_corregidos_corssen.zip");
    if (fs.existsSync(zipPath)) {
        res.setHeader("Content-Type", "application/zip");
        return res.download(zipPath, "archivos_corregidos_corssen.zip");
    }
    const altZip = path.join(publicPath, "proyecto_control_flota.zip");
    if (fs.existsSync(altZip)) {
        res.setHeader("Content-Type", "application/zip");
        return res.download(altZip, "proyecto_control_flota.zip");
    }
    return res.status(404).json({ error: "Archivo ZIP no disponible" });
});

// Endpoints para descarga forzada de archivos individuales como attachment
app.get(["/descargar-script", "/api/descargar-script"], (req, res) => {
    const file = path.join(process.cwd(), "script.js");
    if (fs.existsSync(file)) {
        return res.download(file, "script.js");
    }
    return res.status(404).send("script.js no encontrado");
});

app.get(["/descargar-worker", "/api/descargar-worker"], (req, res) => {
    const file = path.join(process.cwd(), "worker.js");
    if (fs.existsSync(file)) {
        return res.download(file, "worker.js");
    }
    return res.status(404).send("worker.js no encontrado");
});

app.get(["/descargar-servidor", "/api/descargar-servidor"], (req, res) => {
    const file = path.join(process.cwd(), "server.ts");
    if (fs.existsSync(file)) {
        return res.download(file, "server.ts");
    }
    return res.status(404).send("server.ts no encontrado");
});

// =========================================================
// API DE CHAT EN VIVO DE SOPORTE TÉCNICO EN LA APLICACIÓN
// Permite chatear en tiempo real sin salir a aplicaciones externas
// =========================================================
const archivoChatSoporte = path.join(process.cwd(), "soporte_mensajes.json");

function leerMensajesChatSoporte(): any[] {
    try {
        if (!fs.existsSync(archivoChatSoporte)) {
            const bienvenida = [
                {
                    id: "MSG-INIT-001",
                    usuario: "aron_soporte",
                    nombre: "Aron Martinez (ServiTec Pro)",
                    rol: "admin",
                    texto: "👋 ¡Hola! Bienvenido al chat directo de soporte técnico de Corssen Logística. Puedes escribir tus dudas técnicas, requerimientos de flota o consultar por fallas aquí mismo sin salir del sistema.",
                    timestamp: new Date().toISOString(),
                    hora: new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
                    esSoporte: true,
                    origen: "sistema"
                }
            ];
            fs.writeFileSync(archivoChatSoporte, JSON.stringify(bienvenida, null, 2), "utf8");
            return bienvenida;
        }
        const data = fs.readFileSync(archivoChatSoporte, "utf8");
        return JSON.parse(data);
    } catch (e) {
        console.error("Error leyendo soporte_mensajes.json:", e);
        return [];
    }
}

function guardarMensajesChatSoporte(mensajes: any[]): boolean {
    try {
        fs.writeFileSync(archivoChatSoporte, JSON.stringify(mensajes, null, 2), "utf8");
        const publicDir = path.join(process.cwd(), "public");
        if (fs.existsSync(publicDir)) {
            try {
                fs.writeFileSync(path.join(publicDir, "soporte_mensajes.json"), JSON.stringify(mensajes, null, 2), "utf8");
            } catch (_) {}
        }
        return true;
    } catch (e) {
        console.error("Error guardando soporte_mensajes.json:", e);
        return false;
    }
}

app.get(["/api/soporte/mensajes", "/api/chat/mensajes"], (req, res) => {
    try {
        const todos = leerMensajesChatSoporte();
        const usuarioFiltro = typeof req.query.usuario === "string" ? req.query.usuario.toLowerCase().trim() : "";
        
        let mensajes = todos;
        if (usuarioFiltro && usuarioFiltro !== "admin" && usuarioFiltro !== "todos") {
            mensajes = todos.filter(m => 
                (m.usuario && m.usuario.toLowerCase() === usuarioFiltro) ||
                (m.destinatario && m.destinatario.toLowerCase() === usuarioFiltro) ||
                (m.id === "MSG-INIT-001")
            );
        }

        const pendientesAdmin = todos.filter(m => !m.esSoporte && m.necesitaAtencionHumana && !m.leidoPorAdmin);

        res.json({
            ok: true,
            canal: "in_app_soporte_servitec",
            agente: "Aron Martinez (ServiTec Pro)",
            estado: "conectado",
            mensajes: mensajes,
            total: mensajes.length,
            pendientesAdminCount: pendientesAdmin.length,
            ultimosPendientes: pendientesAdmin.slice(-5)
        });
    } catch (err: any) {
        res.status(500).json({ error: "Error al consultar mensajes de soporte: " + err.message });
    }
});

// Endpoint para el Centro de Mensajes del Administrador: Lista de conversaciones agrupadas por usuario
app.get("/api/soporte/conversaciones", (req, res) => {
    try {
        const todos = leerMensajesChatSoporte();
        
        // Usuarios base para soporte
        const usuariosBase: Record<string, { usuario: string; nombre: string; rol: string; avatar: string }> = {
            "daniel": { usuario: "daniel", nombre: "Daniel Corssen", rol: "Operador / Jefe Flota", avatar: "👤" },
            "rodrigo": { usuario: "rodrigo", nombre: "Rodrigo Silva", rol: "Mecánico de Terreno", avatar: "🔧" },
            "operador": { usuario: "operador", nombre: "Operador Principal", rol: "Operador de Turno", avatar: "🚜" }
        };

        const conversaciones: Record<string, any> = {};

        // Inicializar con usuarios base
        Object.values(usuariosBase).forEach(u => {
            conversaciones[u.usuario] = {
                usuario: u.usuario,
                nombre: u.nombre,
                rol: u.rol,
                avatar: u.avatar,
                ultimoMensaje: "Canal de soporte en línea abierto.",
                ultimaHora: "Hoy",
                ultimoTimestamp: 0,
                sinLeer: 0,
                necesitaAtencion: false,
                totalMensajes: 0
            };
        });

        // Procesar mensajes cronológicos
        todos.forEach(m => {
            const uId = (!m.esSoporte ? m.usuario : m.destinatario) || "operador";
            if (uId === "admin" || uId === "aron_soporte") return;

            if (!conversaciones[uId]) {
                conversaciones[uId] = {
                    usuario: uId,
                    nombre: m.nombre || uId,
                    rol: m.rol || "operador",
                    avatar: "👤",
                    ultimoMensaje: "",
                    ultimaHora: "",
                    ultimoTimestamp: 0,
                    sinLeer: 0,
                    necesitaAtencion: false,
                    totalMensajes: 0
                };
            }

            const c = conversaciones[uId];
            c.totalMensajes++;
            c.ultimoMensaje = m.texto;
            c.ultimaHora = m.hora || "";
            c.ultimoTimestamp = new Date(m.timestamp || Date.now()).getTime();

            if (!m.esSoporte && m.necesitaAtencionHumana && !m.leidoPorAdmin) {
                c.sinLeer++;
                c.necesitaAtencion = true;
            }
        });

        const lista = Object.values(conversaciones).sort((a, b) => b.ultimoTimestamp - a.ultimoTimestamp);

        res.json({
            ok: true,
            conversaciones: lista,
            total: lista.length,
            totalPendientes: lista.filter(c => c.necesitaAtencion).length
        });
    } catch (err: any) {
        res.status(500).json({ error: "Error obteniendo conversaciones: " + err.message });
    }
});

// Marcar conversación de un usuario como leída por el Administrador
app.post("/api/soporte/marcar-leido", (req, res) => {
    try {
        const body = req.body || {};
        const usuarioTarget = (body.usuario || "").toLowerCase().trim();
        const todos = leerMensajesChatSoporte();

        let modificados = 0;
        todos.forEach(m => {
            if (!m.esSoporte && (!usuarioTarget || (m.usuario && m.usuario.toLowerCase() === usuarioTarget))) {
                m.leidoPorAdmin = true;
                modificados++;
            }
        });

        if (modificados > 0) {
            guardarMensajesChatSoporte(todos);
        }

        res.json({ ok: true, mensaje: "Mensajes marcados como leídos", modificados });
    } catch (err: any) {
        res.status(500).json({ error: "Error al marcar leídos: " + err.message });
    }
});

app.post(["/api/soporte/mensajes", "/api/chat/mensajes"], (req, res) => {
    try {
        const body = req.body || {};
        const texto = (body.texto || "").trim();
        if (!texto) {
            return res.status(400).json({ error: "El campo texto es obligatorio" });
        }

        const mensajes = leerMensajesChatSoporte();
        const idMsg = "MSG-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
        const hora = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
        const remitente = String(body.usuario || req.headers["x-usuario"] || "operador").toLowerCase().trim();
        const esSoporte = Boolean(body.esSoporte || remitente === "admin" || remitente === "aron");
        
        // Obtener nombre completo del remitente desde base de datos de usuarios
        const usuarios = leerUsuarios() || [];
        const usuarioEncontrado = usuarios.find(u => u.usuario.toLowerCase() === remitente);

        let nombreRemitente = body.nombre || usuarioEncontrado?.nombre;
        if (!nombreRemitente || nombreRemitente.trim() === "") {
            if (remitente === "admin" || remitente === "aron") nombreRemitente = "Aron Martinez (Administrador General)";
            else if (remitente === "daniel") nombreRemitente = "Daniel Corssen";
            else if (remitente === "rodrigo") nombreRemitente = "Rodrigo Silva";
            else nombreRemitente = "Operador Principal";
        }

        const destinatario = body.destinatario || (esSoporte ? "daniel" : "admin");

        const tLower = texto.toLowerCase();
        const pideAtencionHumana = tLower.includes("aron") || tLower.includes("humano") || tLower.includes("contacto") || tLower.includes("soporte") || tLower.includes("hablar") || tLower.includes("admin") || Boolean(body.necesitaAtencionHumana);

        const nuevoMensaje = {
            id: idMsg,
            usuario: remitente,
            nombre: nombreRemitente,
            rol: usuarioEncontrado?.rol || body.rol || (esSoporte ? "admin" : "operador"),
            texto: texto,
            timestamp: new Date().toISOString(),
            hora: hora,
            esSoporte: esSoporte,
            destinatario: destinatario,
            necesitaAtencionHumana: !esSoporte && pideAtencionHumana,
            leidoPorAdmin: esSoporte ? true : false
        };

        mensajes.push(nuevoMensaje);

        // Si el admin respondió a un usuario, marcar mensajes previos de ese usuario como leídos
        if (esSoporte && destinatario) {
            mensajes.forEach(m => {
                if (m.usuario && m.usuario.toLowerCase() === destinatario.toLowerCase()) {
                    m.leidoPorAdmin = true;
                }
            });
        }

        // Si el mensaje fue enviado por el operador/Daniel/Rodrigo, evaluar si el bot ofrece contexto adicional
        let respuestaAutomatica = null;
        if (!esSoporte) {
            let respuestaTexto = "";
            let tituloContexto = "";

            if (tLower.includes("ficha") || tLower.includes("filtro") || tLower.includes("baldwin") || tLower.includes("donaldson") || (tLower.includes("aceite") && tLower.includes("motor"))) {
                tituloContexto = "Fichas Técnicas & Filtros";
                respuestaTexto = "En el módulo de Fichas Técnicas puedes consultar la matriz completa de equivalencias multimarca (Baldwin, Donaldson, Fleetguard y Mann). Los cambios guardados por el Administrador ya persisten en el servidor.";
            } else if (tLower.includes("camion") || tLower.includes("camioneta") || tLower.includes("flota") || tLower.includes("cmn-") || tLower.includes("cam-") || tLower.includes("patente")) {
                tituloContexto = "Flota & Unidades Registradas";
                respuestaTexto = "Las unidades dadas de alta (camionetas, camiones y maquinaria pesada) se sincronizan en la tabla de Flota Registrada y en el Programa Maestro.";
            } else if (tLower.includes("combustible") || tLower.includes("estanque") || tLower.includes("litro") || tLower.includes("diesel") || tLower.includes("400")) {
                tituloContexto = "Control de Combustible (Estanque 400L)";
                respuestaTexto = "El estanque de 400L descuenta en tiempo real los despachos realizados a cada equipo y emite alerta si el saldo baja de 100L.";
            } else if (tLower.includes("respaldo") || tLower.includes("backup") || tLower.includes("restaurar")) {
                tituloContexto = "Puntos de Restauración y Respaldos";
                respuestaTexto = "Los respaldos no se aplican automáticamente para no interrumpir tus labores. El Administrador General dispone del botón '🚀 Aplicar este Punto' para ejecutar restauraciones cuando sea necesario.";
            } else {
                tituloContexto = "Solicitud Transmitida al Administrador";
                respuestaTexto = `🔔 Tu consulta ha sido notificada en tiempo real a <strong>Aron Martinez (Administrador General)</strong>. Te responderá directamente a través de este chat interno en la plataforma.`;
                nuevoMensaje.necesitaAtencionHumana = true;
            }

            respuestaAutomatica = {
                id: "MSG-RESP-" + Date.now(),
                usuario: "aron_soporte",
                nombre: "Aron Martinez (ServiTec Pro)",
                rol: "admin",
                texto: respuestaTexto,
                tituloContexto: tituloContexto,
                timestamp: new Date().toISOString(),
                hora: new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
                esSoporte: true,
                autoRespuesta: true,
                destinatario: remitente,
                leidoPorAdmin: true
            };
            mensajes.push(respuestaAutomatica);
        }

        // Limitar historial a los últimos 200 mensajes
        const mensajesGuardados = mensajes.length > 200 ? mensajes.slice(-200) : mensajes;
        guardarMensajesChatSoporte(mensajesGuardados);

        res.json({
            ok: true,
            mensajeEnviado: nuevoMensaje,
            respuestaInmediata: respuestaAutomatica,
            todosLosMensajes: mensajesGuardados
        });
    } catch (err: any) {
        res.status(500).json({ error: "Error enviando mensaje de soporte: " + err.message });
    }
});

app.delete(["/api/soporte/mensajes", "/api/chat/mensajes"], (req, res) => {
    try {
        const bienvenida = [
            {
                id: "MSG-INIT-001",
                usuario: "aron_soporte",
                nombre: "Aron Martinez (ServiTec Pro)",
                rol: "admin",
                texto: "👋 ¡Hola! Bienvenido al canal directo de soporte técnico y comunicación interna de Corssen Logística. Puedes escribir tus dudas técnicas o requerimientos aquí mismo.",
                timestamp: new Date().toISOString(),
                hora: new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
                esSoporte: true,
                destinatario: "todos",
                leidoPorAdmin: true
            }
        ];
        guardarMensajesChatSoporte(bienvenida);
        res.json({ ok: true, mensaje: "Historial de chat de soporte reiniciado con éxito", mensajes: bienvenida });
    } catch (err: any) {
        res.status(500).json({ error: "Error reiniciando chat: " + err.message });
    }
});

// Middleware para deshabilitar caché en desarrollo y asegurar que siempre se carguen los cambios más recientes

app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
});

// Servir archivos estáticos tanto desde la raíz como desde public sin caché
const staticOptions = {
    etag: false,
    lastModified: false,
    maxAge: 0,
    setHeaders: (res: express.Response) => {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
    }
};
app.use(express.static(process.cwd(), staticOptions));
app.use(express.static(publicPath, staticOptions));

// Rutas de páginas HTML
app.get("/login", (req, res) => {
    const rootLogin = path.join(process.cwd(), "login.html");
    if (fs.existsSync(rootLogin)) return res.sendFile(rootLogin);
    res.sendFile(path.join(publicPath, "login.html"));
});

app.get("/usuarios", (req, res) => {
    const rootUsuarios = path.join(process.cwd(), "usuarios.html");
    if (fs.existsSync(rootUsuarios)) return res.sendFile(rootUsuarios);
    res.sendFile(path.join(publicPath, "usuarios.html"));
});


const LOCAL_AUDIT_MODULE_NAMES: Record<string, string> = {
    corssen_programa_v2: "Programa de mantención",
    corssen_stock_v2: "Inventario de repuestos",
    corssen_fichas_v2: "Fichas técnicas",
    flota_vehiculos_v3: "Flota de vehículos",
    flota_maquinarias_v3: "Maquinaria pesada",
    flota_cargas: "Combustible y cargas",
    flota_mantenciones_v3: "Gestión de mantenciones",
    flota_inventario_v3: "Inventario de flota",
    corssen_tambores_aceite_v2: "Tambores de aceite",
    corssen_tambor_aceite_v1: "Tambor de aceite",
    corssen_historial_aceite_v1: "Historial de aceite",
    corssen_tanque_combustible_v1: "Estanque de combustible",
    corssen_historial_recargas_comb_v1: "Historial de combustible",
    corssen_kardex_v1: "Kardex de inventario",
    corssen_backups: "Respaldos en la nube",
    soporte_chat: "Soporte interno",
    usuarios: "Gestión de usuarios",
    corssen_config_mantenimiento: "Ventana de mantención"
};

function parseLocalTimeParts(rawTime: any): { hh: number; mi: number; ss: number } | null {
    if (typeof rawTime !== "string") return null;
    const m = rawTime.trim().toLowerCase().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\s*\.?\s*m\.?)?/);
    if (!m) return null;
    let hh = Number(m[1]);
    const mi = Number(m[2]), ss = Number(m[3] || 0);
    if (m[4] === "p" && hh < 12) hh += 12;
    if (m[4] === "a" && hh === 12) hh = 0;
    if (hh > 23 || mi > 59 || ss > 59) return null;
    return { hh, mi, ss };
}

function parseLocalAuditTs(rawDate: any, rawTime: any, fallback: number): number {
    if (typeof rawDate === "number" && Number.isFinite(rawDate) && rawDate > 0) return rawDate < 1e11 ? rawDate * 1000 : rawDate;
    const tp = parseLocalTimeParts(rawTime);
    if (typeof rawDate === "string") {
        const s = rawDate.trim();
        if (/^\d{10,13}$/.test(s)) { const n = Number(s); return n < 1e11 ? n * 1000 : n; }
        const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (dmy) {
            const h = dmy[4] !== undefined ? Number(dmy[4]) : (tp ? tp.hh : 12);
            const mi = dmy[5] !== undefined ? Number(dmy[5]) : (tp ? tp.mi : 0);
            const ss = dmy[6] !== undefined ? Number(dmy[6]) : (tp ? tp.ss : 0);
            const t = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), h, mi, ss);
            if (Number.isFinite(t)) return t;
        }
        const iso = Date.parse(s.includes(" ") && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s) ? s.replace(" ", "T") + "Z" : s);
        if (Number.isFinite(iso)) return iso;
    }
    if (typeof rawTime === "number" && Number.isFinite(rawTime) && rawTime > 0) return rawTime < 1e11 ? rawTime * 1000 : rawTime;
    return fallback;
}

function localAuditRecordId(item: any, idx: number): string {
    if (item && typeof item === "object") {
        for (const k of ["cod", "codigo", "id", "folioOT", "folio", "numeroMaquinaria", "numeroVehiculo", "patente", "placa", "codigoEquipo", "numeroSerie"]) {
            const v = item[k];
            if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
        }
    }
    return String(idx);
}

function localAuditMap(key: string, value: any): Map<string, any> {
    if (value === null || value === undefined) return new Map();
    if (Array.isArray(value)) return new Map(value.map((item, idx) => [localAuditRecordId(item, idx), item]));
    if (value && typeof value === "object") {
        if (["corssen_fichas_v2", "corssen_tambores_aceite_v2"].includes(key)) return new Map(Object.entries(value));
        return new Map([["registro_principal", value]]);
    }
    return new Map([["registro_principal", value]]);
}

function localAuditDiff(key: string, beforeVal: any, afterVal: any) {
    const before = localAuditMap(key, beforeVal);
    const after = localAuditMap(key, afterVal);
    const out: any[] = [];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
        const oldVal = before.get(id);
        const newVal = after.get(id);
        if (JSON.stringify(oldVal) === JSON.stringify(newVal)) continue;
        const action = oldVal === undefined ? "CREATE" : newVal === undefined ? "DELETE" : "UPDATE";
        const oldO = oldVal && typeof oldVal === "object" ? oldVal : { value: oldVal };
        const newO = newVal && typeof newVal === "object" ? newVal : { value: newVal };
        const fields = [...new Set([...Object.keys(oldO), ...Object.keys(newO)])].filter(f => JSON.stringify(oldO[f]) !== JSON.stringify(newO[f]));
        out.push({ id, action, fields, before: oldVal === undefined ? null : oldVal, after: newVal === undefined ? null : newVal });
    }
    return out;
}

let localAuditHydratedV3 = false;
function hidratarAuditLocalDesdeModulos(forceSync = false): any[] {
    const existing = leerAuditLocal();
    const hasV3 = existing.some(e => typeof e?.id === "string" && (e.id.startsWith("hist:corssen_backups:") || e.id.startsWith("hist:soporte:") || e.id.startsWith("hist:cfg:")));
    if (!forceSync && (localAuditHydratedV3 || hasV3)) return existing;

    const usuarios = (leerUsuarios() || []).map((u: any) => ({
        usuario: String(u.usuario || "").toLowerCase().trim(),
        nombre: String(u.nombre || u.usuario || "").trim(),
        rol: String(u.rol || "operador").toLowerCase().trim(),
        estado: u.estado,
        creado_en: u.creado_en,
        actualizado_en: u.actualizado_en
    }));
    const resolveActor = (raw: any, fallbackRole = "") => {
        const text = String(raw || "").trim();
        const low = text.toLowerCase();
        if (!low || low.includes("sistema") || low.includes("cron") || low.includes("automático") || low.includes("automatico")) {
            return { actor: "sistema", actor_name: text || "Sistema / Histórico", role: "sistema" };
        }
        for (const u of usuarios) {
            if (low === u.usuario || low === u.nombre.toLowerCase()) return { actor: u.usuario, actor_name: u.nombre || u.usuario, role: u.rol };
        }
        if (low.includes("alexis") || low.includes("aron") || low === "administrador" || low.includes("administrador general")) {
            const adm = usuarios.find(u => u.usuario === "admin") || { usuario: "admin", nombre: text || "Administrador General", rol: "admin" };
            return { actor: adm.usuario, actor_name: text || adm.nombre, role: adm.rol };
        }
        for (const u of usuarios) {
            const first = u.nombre.toLowerCase().split(/\s+/)[0];
            if (low.includes(u.usuario) || (first.length >= 4 && low.includes(first))) return { actor: u.usuario, actor_name: text || u.nombre, role: u.rol };
        }
        if (low.includes("rodrigo")) return { actor: "rodrigo", actor_name: text, role: "operador" };
        if (low.includes("daniel")) return { actor: "daniel", actor_name: text, role: "admin" };
        const slug = low.replace(/[^a-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "historial";
        const hint = ["admin", "operador"].includes(String(fallbackRole || "").toLowerCase()) ? String(fallbackRole).toLowerCase() : "sistema";
        return { actor: slug, actor_name: text, role: hint };
    };

    const byId = new Map<string, any>();
    for (const item of existing) if (item?.id) byId.set(item.id, item);
    const pushIfMissing = (id: string, actorInfo: any, key: string, recordId: string, action: string, fields: string[], beforeObj: any, afterObj: any, createdAt: number) => {
        if (byId.has(id)) return;
        byId.set(id, {
            id,
            actor: actorInfo.actor,
            actor_name: actorInfo.actor_name,
            role: actorInfo.role,
            module_key: key,
            module_name: LOCAL_AUDIT_MODULE_NAMES[key] || key,
            record_id: String(recordId),
            action,
            changed_fields: fields || [],
            before: beforeObj ?? null,
            after: afterObj ?? null,
            created_at: Number(createdAt) || Date.now()
        });
    };

    const stateKeysList = Object.keys(LOCAL_AUDIT_MODULE_NAMES);
    const hasKeys = (obj: any) => Boolean(obj && typeof obj === "object" && stateKeysList.some(k => obj[k] !== undefined));
    const isCron = (m: any) => String(m?.tipo || "").toUpperCase().includes("CRON") || String(m?.usuario || "").toLowerCase().includes("cron");
    const now = Date.now();
    let prevData: any = null;
    let lastBackupTs = 0;

    try {
        const metaMap = new Map<string, any>();
        const indexPath = path.join(backupsDir, "historial_backups.json");
        if (fs.existsSync(indexPath)) {
            const metas = JSON.parse(fs.readFileSync(indexPath, "utf8"));
            if (Array.isArray(metas)) for (const m of metas) if (m?.id) metaMap.set(m.id, m);
        }
        if (fs.existsSync(backupsDir)) {
            for (const f of fs.readdirSync(backupsDir)) {
                if (!f.endsWith(".json") || f === "historial_backups.json" || f === "audit_log.json") continue;
                const bid = f.replace(/\.json$/, "");
                if (!metaMap.has(bid)) metaMap.set(bid, { id: bid });
            }
        }
        const ordered = [...metaMap.values()].map(m => ({
            ...m,
            ts: parseLocalAuditTs(m.timestamp, m.hora, 0) || parseLocalAuditTs(m.fecha, m.hora, now)
        })).sort((a, b) => a.ts - b.ts);

        for (const meta of ordered) {
            const bPath = path.join(backupsDir, `${meta.id}.json`);
            if (!fs.existsSync(bPath)) {
                if (!isCron(meta)) {
                    pushIfMissing(`hist:corssen_backups:${meta.id}`, resolveActor(meta.usuario), "corssen_backups", meta.id, "CREATE", ["motivo", "tipo", "fecha", "hora", "usuario"], null, meta, meta.ts);
                }
                continue;
            }
            try {
                const snap = JSON.parse(fs.readFileSync(bPath, "utf8"));
                const curr = snap?.data && typeof snap.data === "object" ? snap.data : snap;
                const ts = parseLocalAuditTs(snap?.timestamp || meta.timestamp, snap?.hora || meta.hora, meta.ts);
                if (!hasKeys(curr)) {
                    if (!isCron(snap) && !isCron(meta)) {
                        pushIfMissing(`hist:corssen_backups:${meta.id}`, resolveActor(snap?.usuario || meta.usuario), "corssen_backups", meta.id, "CREATE", ["motivo", "tipo", "fecha", "hora", "usuario"], null, { motivo: snap?.motivo || meta.motivo, tipo: snap?.tipo || meta.tipo, fecha: snap?.fecha || meta.fecha, hora: snap?.hora || meta.hora }, ts);
                    }
                    continue;
                }
                lastBackupTs = Math.max(lastBackupTs, ts);
                let emitted = 0;
                if (prevData) {
                    const actorInfo = resolveActor(snap.usuario || meta.usuario);
                    for (const key of stateKeysList) {
                        if (curr[key] === undefined) continue;
                        for (const ch of localAuditDiff(key, prevData[key] ?? null, curr[key])) {
                            emitted++;
                            pushIfMissing(`bkp:${meta.id}:${key}:${ch.id}`, actorInfo, key, ch.id, ch.action, ch.fields, ch.before, ch.after, ts);
                        }
                    }
                }
                if (!isCron(snap) && !isCron(meta) && emitted === 0) {
                    pushIfMissing(`hist:corssen_backups:${meta.id}`, resolveActor(snap?.usuario || meta.usuario), "corssen_backups", meta.id, "CREATE", ["motivo", "tipo", "fecha", "hora", "usuario"], null, { motivo: snap?.motivo || meta.motivo, tipo: snap?.tipo || meta.tipo, fecha: snap?.fecha || meta.fecha, hora: snap?.hora || meta.hora }, ts);
                }
                prevData = curr;
            } catch (_) {}
        }
    } catch (_) {}

    const mergedState: Record<string, any> = prevData ? { ...prevData } : {};
    const progLocal = leerPrograma();
    if (Array.isArray(progLocal) && progLocal.length) mergedState.corssen_programa_v2 = progLocal;
    const fichasLocal = leerFichas();
    if (fichasLocal && Object.keys(fichasLocal).length) mergedState.corssen_fichas_v2 = fichasLocal;

    for (const key of ["flota_mantenciones_v3", "flota_cargas", "corssen_kardex_v1", "corssen_historial_aceite_v1", "corssen_historial_recargas_comb_v1", "flota_inventario_v3"]) {
        const list = mergedState[key];
        if (!Array.isArray(list)) continue;
        list.forEach((item: any, idx: number) => {
            if (!item || typeof item !== "object") return;
            const rid = localAuditRecordId(item, idx);
            const ts = parseLocalAuditTs(item.fechaHora || item.fechaRegistro || item.timestamp || item.created_at || item.fecha, item.hora, lastBackupTs || now);
            const actorInfo = resolveActor(item.usuario || item.responsable || item.tecnico || item.operador || item.conductor || item.mecanico || "");
            pushIfMissing(`hist:${key}:${rid}`, actorInfo, key, rid, "CREATE", Object.keys(item), null, item, ts);
        });
    }

    if (mergedState.corssen_fichas_v2 && typeof mergedState.corssen_fichas_v2 === "object") {
        for (const [cod, ficha] of Object.entries<any>(mergedState.corssen_fichas_v2)) {
            if (!ficha || typeof ficha !== "object") continue;
            if (Array.isArray(ficha.historial)) {
                ficha.historial.forEach((entry: any, idx: number) => {
                    if (!entry || typeof entry !== "object") return;
                    const ts = parseLocalAuditTs(entry.fechaHora || entry.fechaRegistro || entry.timestamp || entry.fecha, entry.hora, lastBackupTs || now);
                    const actorInfo = resolveActor(entry.usuario || entry.responsable || entry.tecnico || ficha.responsable || "");
                    pushIfMissing(`hist:corssen_fichas_v2:${cod}:h:${idx}`, actorInfo, "corssen_fichas_v2", cod, "UPDATE", ["historial"], null, { equipo: ficha.nombre || cod, registroHistorial: entry }, ts);
                });
            }
            if (ficha.actualizado_en) {
                const ts = parseLocalAuditTs(ficha.actualizado_en, null, lastBackupTs || now);
                pushIfMissing(`hist:corssen_fichas_v2:${cod}:d1`, resolveActor(ficha.responsable || ficha.usuario || ""), "corssen_fichas_v2", cod, "UPDATE", Object.keys(ficha), null, ficha, ts);
            }
        }
    }

    for (const key of ["corssen_programa_v2", "corssen_stock_v2", "flota_vehiculos_v3", "flota_maquinarias_v3"]) {
        const list = mergedState[key];
        if (!Array.isArray(list)) continue;
        list.forEach((item: any, idx: number) => {
            if (!item || typeof item !== "object") return;
            const rawTs = item.actualizado_en || item.fechaActualizacion || item.fechaRegistro || item.fecha;
            if (!rawTs) return;
            const rid = localAuditRecordId(item, idx);
            const ts = parseLocalAuditTs(rawTs, null, lastBackupTs || now);
            pushIfMissing(`hist:${key}:${rid}`, resolveActor(item.usuario || item.responsable || ""), key, rid, "UPDATE", Object.keys(item), null, item, ts);
        });
    }

    if (mergedState.corssen_tambores_aceite_v2 && typeof mergedState.corssen_tambores_aceite_v2 === "object") {
        for (const [did, drum] of Object.entries<any>(mergedState.corssen_tambores_aceite_v2)) {
            if (!drum || typeof drum !== "object") continue;
            const rawTs = drum.actualizado_en || drum.fechaUltimaRecarga || drum.fechaApertura;
            if (!rawTs) continue;
            pushIfMissing(`hist:corssen_tambores_aceite_v2:${did}`, resolveActor(drum.responsable || drum.usuario || ""), "corssen_tambores_aceite_v2", did, "CREATE", Object.keys(drum), null, drum, parseLocalAuditTs(rawTs, null, lastBackupTs || now));
        }
    }

    const tank = mergedState.corssen_tanque_combustible_v1;
    if (tank && typeof tank === "object" && (tank.fechaUltimaRecarga || tank.actualizado_en)) {
        pushIfMissing("hist:corssen_tanque_combustible_v1:principal", resolveActor(tank.responsable || ""), "corssen_tanque_combustible_v1", "registro_principal", "UPDATE", Object.keys(tank), null, tank, parseLocalAuditTs(tank.actualizado_en || tank.fechaUltimaRecarga, null, lastBackupTs || now));
    }

    try {
        const sopPath = path.join(process.cwd(), "soporte_mensajes.json");
        if (fs.existsSync(sopPath)) {
            const msgs = JSON.parse(fs.readFileSync(sopPath, "utf8"));
            if (Array.isArray(msgs)) {
                for (const m of msgs) {
                    if (!m?.id || m.id === "MSG-INIT-001" || m.esBot || m.autoRespuesta || m.origen === "sistema") continue;
                    const ts = parseLocalAuditTs(m.timestamp || m.fecha, m.hora, now);
                    pushIfMissing(`hist:soporte:${m.id}`, resolveActor(m.nombre || m.usuario || "", m.rol), "soporte_chat", m.id, "CREATE", ["usuario", "texto", "hora"], null, { usuario: m.usuario, texto: m.texto, hora: m.hora }, ts);
                }
            }
        }
    } catch (_) {}

    try {
        const cfgPath = path.join(process.cwd(), "config_mantenimiento.json");
        if (fs.existsSync(cfgPath)) {
            const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
            if (Array.isArray(cfg?.calendario)) {
                for (const ev of cfg.calendario) {
                    if (!ev?.id) continue;
                    const ts = parseLocalAuditTs(ev.creadoEn || ev.fecha, ev.hora, now);
                    pushIfMissing(`hist:cfg:${ev.id}`, resolveActor("admin", "admin"), "corssen_config_mantenimiento", ev.id, "CREATE", ["titulo", "fecha", "hora", "estado"], null, ev, ts);
                }
            }
            if (Array.isArray(cfg?.historialAvisos)) {
                for (const av of cfg.historialAvisos) {
                    if (!av?.id) continue;
                    const ts = parseLocalAuditTs(av.timestamp || av.fechaEnvio, av.horaEnvio, now);
                    pushIfMissing(`hist:cfg_av:${av.id}`, resolveActor("admin", "admin"), "corssen_config_mantenimiento", av.id, "CREATE", ["canal", "destinatario", "mensaje"], null, av, ts);
                }
            }
        }
    } catch (_) {}

    for (const u of usuarios) {
        const rawTs = u.actualizado_en || u.creado_en;
        if (!rawTs) continue;
        pushIfMissing(`hist:usr:${u.usuario}`, resolveActor(u.usuario, u.rol), "usuarios", u.usuario, "UPDATE", ["usuario", "nombre", "rol", "actualizado_en"], null, u, parseLocalAuditTs(rawTs, null, now));
    }

    const merged = [...byId.values()].sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0)).slice(0, 5000);
    try {
        fs.mkdirSync(path.dirname(auditFilePath), { recursive: true });
        fs.writeFileSync(auditFilePath, JSON.stringify(merged, null, 2), "utf8");
    } catch (_) {}
    localAuditHydratedV3 = true;
    return merged;
}

app.get("/api/audit", (req, res) => {
    const usuarioHeader = String(req.headers["x-usuario"] || "").toLowerCase().trim();
    if (usuarioHeader !== "admin") {
        return res.status(403).json({ error: "Acceso exclusivo del administrador general" });
    }
    const all = hidratarAuditLocalDesdeModulos(req.query.sync_history === "1");
    const q = String(req.query.q || "").trim().toLowerCase();
    const role = String(req.query.role || "").trim().toLowerCase();
    const moduleKey = String(req.query.module || "").trim();
    const actor = String(req.query.actor || "").trim().toLowerCase();
    const action = String(req.query.action || "").trim().toUpperCase();
    const from = Number(req.query.from);
    const to = Number(req.query.to);

    const filtered = all.filter(ev => {
        if (role && String(ev.role || "").toLowerCase() !== role) return false;
        if (moduleKey && ev.module_key !== moduleKey) return false;
        if (actor && String(ev.actor || "").toLowerCase() !== actor) return false;
        if (action && String(ev.action || "").toUpperCase() !== action) return false;
        if (Number.isFinite(from) && from > 0 && ev.created_at < from) return false;
        if (Number.isFinite(to) && to > 0 && ev.created_at > to) return false;
        if (q) {
            const hay = [ev.actor, ev.actor_name, ev.module_name, ev.record_id, ...(ev.changed_fields || [])].join(" ").toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
    const isExport = req.query.export === "1";
    const limit = isExport ? Math.min(5000, Math.max(1, Number(req.query.limit) || 5000)) : Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const offset = isExport ? 0 : Math.max(0, Number(req.query.offset) || 0);
    const adminCount = all.filter(e => String(e.role || "").toLowerCase() === "admin").length;
    const opCount = all.filter(e => String(e.role || "").toLowerCase() === "operador").length;
    const sisCount = all.filter(e => String(e.role || "").toLowerCase() === "sistema").length;
    const modMap = new Map<string, any>(Object.entries(LOCAL_AUDIT_MODULE_NAMES).map(([k, v]) => [k, { module_key: k, module_name: v }]));
    const actMap = new Map<string, any>();
    for (const e of all) {
        if (e.module_key && !modMap.has(e.module_key)) modMap.set(e.module_key, { module_key: e.module_key, module_name: e.module_name });
        if (e.actor && !actMap.has(e.actor.toLowerCase())) actMap.set(e.actor.toLowerCase(), { actor: e.actor, actor_name: e.actor_name || e.actor, role: e.role || "operador" });
    }
    res.json({
        ok: true,
        total: filtered.length,
        summary: {
            total_all: all.length,
            admin_count: adminCount,
            operador_count: opCount,
            sistema_count: sisCount,
            last_event_at: all[0]?.created_at || null
        },
        facets: {
            modules: [...modMap.values()],
            actors: [...actMap.values()]
        },
        events: filtered.slice(offset, offset + limit)
    });
});

app.get("*", (req, res) => {
    const rootIndex = path.join(process.cwd(), "index.html");
    if (fs.existsSync(rootIndex)) return res.sendFile(rootIndex);
    res.sendFile(path.join(publicPath, "index.html"));
});

const server = app.listen(PORT, "0.0.0.0", () => {
    console.log("=========================================");
    console.log("🚛 SISTEMA DE CONTROL DE FLOTA Y MAQUINARIA");
    console.log(`🌐 Servidor activo en http://localhost:${PORT}`);
    console.log(`  ➜  Local:   http://localhost:${PORT}/`);
    console.log(`  ➜  Network: http://0.0.0.0:${PORT}/`);
    console.log("=========================================");
});

// Manejo de señales de terminación para liberación inmediata de puertos
const cerrarServidor = () => {
    server.close(() => {
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
};

process.on("SIGTERM", cerrarServidor);
process.on("SIGINT", cerrarServidor);
