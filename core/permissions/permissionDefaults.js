// core/permissions/permissionDefaults.js
"use strict";

/**
 * Categorías oficiales de acceso del sistema militar (V2 — Modelo Unificado):
 *
 * - OPEN:               Público / Tropa general. Todo miembro puede ejecutarlo.
 * - ROLE_SCOPED:        Controlado por roles o usuarios asignados (+ Alto Mando / Admin siempre autorizado).
 * - ADMIN_RESTRICTED:   Restringido al Alto Mando / Generales (+ roles/usuarios explícitamente autorizados).
 */
const CATEGORIES = {
    OPEN: "OPEN",
    ROLE_SCOPED: "ROLE_SCOPED",
    ADMIN_RESTRICTED: "ADMIN_RESTRICTED"
};

/**
 * Funciones públicas/de consulta/auto-servicio que SIEMPRE están abiertas a todo el servidor
 * y no saturan la matriz de administración de permisos.
 */
const PUBLIC_FEATURES = new Set([
    "reclutamiento_estado",
    "cita_consultar",
    "ascensos_consultar",
    "ascensos_solicitar",
    "verify_request",
    "ticket_user",
    "tactical_rsvp",
    "recruit_applicant"
]);

/**
 * Definición canónica unificada de comandos y capacidades del bot (18 entradas en 1 sola vista).
 * Cada entrada unifica su comando principal, subcomandos administrativos y botones interactivos.
 */
const DEFAULT_PERMISSIONS = [
    // ========================================================
    // COMANDOS / CAPACIDADES ADMINISTRATIVAS (CONFIGURABLES)
    // ========================================================
    {
        feature_key: "reclutamiento",
        module_name: "recruitment",
        name: "/reclutamiento — Gestión de Reclutamiento",
        description: "Iniciar procesos, habilitar fases 2 y 3, cancelar, finalizar y configurar canal de citas.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "reclutamiento_iniciar",
            "reclutamiento_fase",
            "reclutamiento_cancelar",
            "reclutamiento_finalizar",
            "reclutamiento_canal_citas",
            "recruitment_manage",
            "RECRUIT_MANAGE"
        ]
    },
    {
        feature_key: "cita",
        module_name: "recruitment",
        name: "/cita — Agenda e Instructores",
        description: "Listar agenda, tomar/agendar, concluir y cancelar citas de instrucción militar.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "cita_listar",
            "cita_agendar",
            "cita_concluir",
            "cita_cancelar",
            "recruitment_appointment_manage",
            "RECRUIT_APPT_MANAGE"
        ]
    },
    {
        feature_key: "sancionar",
        module_name: "sanctions",
        name: "/sancionar — Sanciones y Roles",
        description: "Aplicar, consultar historial, retirar sanciones, configurar roles y gestionar paneles disciplinarios.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "sancionar_aplicar",
            "sancionar_historial",
            "sancionar_quitar",
            "sancionar_roles",
            "sanctions_manage"
        ]
    },
    {
        feature_key: "ascensos",
        module_name: "promotions",
        name: "/ascensos — Gestión de Ascensos",
        description: "Desplegar panel, abrir/cerrar ventana, vincular canal, ver pendientes y aprobar/rechazar ascensos.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "ascensos_panel",
            "ascensos_ventana",
            "ascensos_canal",
            "ascensos_pendientes",
            "ascensos_gestionar",
            "promotions_manage"
        ]
    },
    {
        feature_key: "personal",
        module_name: "personnel",
        name: "/personal — Administración de Personal",
        description: "Gestionar personal, listar, consultar fichas, historial, aplicar bajas y gestionar vetos.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "personal_gestionar",
            "personal_consultar",
            "personal_listar",
            "personal_historial",
            "personal_baja",
            "personal_veto",
            "personal_quitar_veto",
            "personnel_manage"
        ]
    },
    {
        feature_key: "verificacion",
        module_name: "verify",
        name: "/verificacion y /verificacionpanel — Verificaciones",
        description: "Publicar panel, limpiar verificaciones, fijar canal de hilos y aprobar/rechazar solicitudes.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "verificacionpanel",
            "verificacion_limpiar",
            "verificacion_canal_hilos",
            "verificacion_estado",
            "verify_decision",
            "verify_panel",
            "verify_manage"
        ]
    },
    {
        feature_key: "tickets",
        module_name: "tickets",
        name: "Tickets (/ticket, /panel, /ticketpanel, /crearticketseccion)",
        description: "Crear/administrar paneles y secciones, reclamar, añadir, remover, renombrar y transcribir tickets.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "ticket",
            "ticket_manage",
            "panel",
            "ticketpanel",
            "crearticketseccion",
            "tickets_manage"
        ]
    },
    {
        feature_key: "horas_admin",
        module_name: "hours",
        name: "Horas Mando y /backup — Administración de Servicio",
        description: "Panel de mando táctico de horas (ajustes, cierres, bloqueos) y generación de /backup.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: [
            "backup",
            "hours_manage",
            "horas_panel_admin"
        ]
    },
    {
        feature_key: "ausenciaspanel",
        module_name: "absences",
        name: "/ausenciaspanel — Panel de Ausencias",
        description: "Desplegar el panel público interactivo de reporte de ausencias militares.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: ["absences_panel"]
    },
    {
        feature_key: "sendcenter",
        module_name: "sendCenter",
        name: "/sendcenter — Centro de Comunicados",
        description: "Redactar y enviar comunicados oficiales mediante el asistente de /sendcenter.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: ["SEND_CENTER"]
    },
    {
        feature_key: "abastecer_otro",
        module_name: "supplies",
        name: "/abastecer (Terceros) — Abastecer a Otros",
        description: "Registrar entregas de abastecimiento en nombre de otro efectivo militar.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    },
    {
        feature_key: "tactical_deploy",
        module_name: "tactical",
        name: "Alertas Tácticas (Botón de Despliegue)",
        description: "Activar botones de alerta táctica y despliegue operacional.",
        category: CATEGORIES.ROLE_SCOPED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    },
    {
        feature_key: "permisos",
        module_name: "permissions",
        name: "/permisos — Gestor de Permisos",
        description: "Administrar permisos por rol, por comando y por usuario en todo el sistema.",
        category: CATEGORIES.ADMIN_RESTRICTED,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: ["PERM_ADMIN"]
    },

    // ========================================================
    // FUNCIONES PÚBLICAS / TROPA GENERAL (ABIERTAS POR DEFECTO)
    // ========================================================
    {
        feature_key: "horas",
        module_name: "hours",
        name: "/horas — Servicio Activo y Consulta",
        description: "Iniciar/pausar/cerrar turno en el panel de horas y consultar /horas.",
        category: CATEGORIES.OPEN,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: ["horas_consultar", "hours_service"]
    },
    {
        feature_key: "expediente",
        module_name: "profiles",
        name: "/expediente — Hoja de Vida Militar",
        description: "Consultar el expediente militar e indicadores personales o de otro soldado.",
        category: CATEGORIES.OPEN,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    },
    {
        feature_key: "arresto",
        module_name: "arrests",
        name: "/arresto — Registro de Arrestos",
        description: "Registrar arrestos y procedimientos disciplinarios.",
        category: CATEGORIES.OPEN,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    },
    {
        feature_key: "abastecer",
        module_name: "supplies",
        name: "/abastecer — Abastecimiento Propio",
        description: "Registrar tus propios reportes de patrullaje y abastecimiento.",
        category: CATEGORIES.OPEN,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    },
    {
        feature_key: "ausencias_reportar",
        module_name: "absences",
        name: "Ausencias — Reportar / Finalizar (Botones)",
        description: "Permitir a la tropa reportar y cerrar sus propias ausencias desde el panel.",
        category: CATEGORIES.OPEN,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: 0,
        enabled: 1,
        aliases: []
    }
];

const DEFAULTS_MAP = new Map(DEFAULT_PERMISSIONS.map(p => [p.feature_key, p]));
const ALIAS_TO_CANONICAL = new Map();

for (const def of DEFAULT_PERMISSIONS) {
    ALIAS_TO_CANONICAL.set(def.feature_key, def.feature_key);
    for (const alias of def.aliases || []) {
        ALIAS_TO_CANONICAL.set(alias, def.feature_key);
    }
}

/**
 * Resuelve cualquier clave (legada, subcomando o botón) hacia su clave canónica unificada.
 */
function resolveCanonicalKey(featureKey) {
    const raw = String(featureKey || "").trim();
    if (!raw) return "";
    if (PUBLIC_FEATURES.has(raw)) return raw;
    if (ALIAS_TO_CANONICAL.has(raw)) return ALIAS_TO_CANONICAL.get(raw);
    return raw;
}

function getAllKnownAliases(canonicalKey) {
    const def = DEFAULTS_MAP.get(canonicalKey);
    if (!def) return [canonicalKey];
    return [def.feature_key, ...(def.aliases || [])];
}

module.exports = {
    CATEGORIES,
    PUBLIC_FEATURES,
    DEFAULT_PERMISSIONS,
    DEFAULTS_MAP,
    ALIAS_TO_CANONICAL,
    resolveCanonicalKey,
    getAllKnownAliases
};
