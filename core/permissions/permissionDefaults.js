// core/permissions/permissionDefaults.js
"use strict";

const CATEGORIES = {
    ADMINISTRATIVO: "ADMINISTRATIVO",
    OPERATIVO: "OPERATIVO",
    CONSULTA: "CONSULTA",
    PERSONALIZADO: "PERSONALIZADO"
};

/**
 * Definición central de todas las funcionalidades, comandos y módulos del bot.
 * Sirve como fallback seguro y como plantilla de inicialización en la base de datos.
 */
const DEFAULT_PERMISSIONS = {
    // ========================================================
    // MÓDULO: PERMISSIONS
    // ========================================================
    "permisos": {
        module: "permissions",
        name: "Administración de Permisos",
        description: "Consultar, probar y configurar roles y accesos del bot",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],   // Por defecto Mando y Administradores de Discord
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: ARRESTS (Operativo)
    // ========================================================
    "arresto": {
        module: "arrests",
        name: "Registrar Arresto Civil",
        description: "Asentar procedimiento de arresto de infractores con pruebas",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [], // Abierto a todos los integrantes activos
        allowed_users: [],
        require_institutional_role: false, // Requiere @EjercitoNacional
        enabled: true
    },

    // ========================================================
    // MÓDULO: SUPPLIES (Operativo / Administrativo)
    // ========================================================
    "abastecer": {
        module: "supplies",
        name: "Registrar Abastecimiento Propio",
        description: "Registrar cargas logísticas de patrulla realizadas por el soldado",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [], // Abierto a todos los integrantes activos
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "abastecer_otro": {
        module: "supplies",
        name: "Registrar Abastecimiento de Terceros",
        description: "Permite asentar abastecimientos en nombre de otro efectivo",
        category: CATEGORIES.ADMINISTRATIVO, // Por defecto Mando; configurable a suboficiales o roles operativos desde Discord
        allowed_roles: [], // Configurable a roles operativos o Mando
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: HOURS (Operativo / Administrativo / Consulta)
    // ========================================================
    "horas": {
        module: "hours",
        name: "Control de Guardia y Turno de Horas",
        description: "Iniciar, pausar y finalizar servicio militar en el panel en vivo",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "horas_consultar": {
        module: "hours",
        name: "Consultar Horas de Servicio",
        description: "Comando /horas para ver el tiempo acumulado propio o de otro soldado",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "hours_admin": {
        module: "hours",
        name: "Panel de Mando de Horas",
        description: "Administrar turnos de terceros, forzar salidas y gestionar bloqueos",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "backup": {
        module: "hours",
        name: "Copias de Seguridad (Backup)",
        description: "Comando /backup para generar volcado de seguridad de horas y base de datos",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: ABSENCES (Operativo / Administrativo)
    // ========================================================
    "ausencias_reportar": {
        module: "absences",
        name: "Reportar Ausencia / Inactividad",
        description: "Solicitar permiso temporal justificado o reincorporarse",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [], // Abierto a todos los integrantes activos
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ausenciaspanel": {
        module: "absences",
        name: "Desplegar Panel de Ausencias",
        description: "Comando /ausenciaspanel para publicar el panel de control de inactividades",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: PROFILES (Consulta)
    // ========================================================
    "expediente": {
        module: "profiles",
        name: "Consultar Hoja de Vida / Expediente",
        description: "Comando /expediente para revisar estadísticas, condecoraciones y rango",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: PERSONNEL (Administrativo / Consulta)
    // ========================================================
    "personal": {
        module: "personnel",
        name: "Administración General de Personal",
        description: "Acceso al comando /personal y subcomandos institucionales",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "personal_baja": {
        module: "personnel",
        name: "Ejecutar Baja Institucional",
        description: "Dar de baja a un integrante, retirar roles y actualizar expediente",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "personal_veto": {
        module: "personnel",
        name: "Aplicar y Retirar Vetos",
        description: "Imponer vetos temporales o permanentes de ingreso a la facción",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "personal_consultar": {
        module: "personnel",
        name: "Consultar Ficha y Listados de Personal",
        description: "Ver detalles internos, historiales de bajas y filtros de integrantes",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "personal_gestionar": {
        module: "personnel",
        name: "Panel de Gestión de Personal",
        description: "Comando /personal gestionar para abrir la ficha de un militar",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: SANCTIONS (Administrativo)
    // ========================================================
    "sancionar": {
        module: "sanctions",
        name: "Régimen Disciplinario / Sancionar",
        description: "Comando /sancionar para aplicar advertencias o llamados de atención",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "sanctions_manage": {
        module: "sanctions",
        name: "Gestión de Expedientes Disciplinarios",
        description: "Anular advertencias, resetear expedientes y consultar auditoría",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "sancionar_roles": {
        module: "sanctions",
        name: "Configurar Roles Disciplinarios",
        description: "Comando /sancionar roles para definir el rol separador y los 4 roles de faltas",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: SENDCENTER (Administrativo)
    // ========================================================
    "sendcenter": {
        module: "sendCenter",
        name: "Centro de Transmisión Militar",
        description: "Comando /sendcenter para emitir comunicados oficiales decorados",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: TACTICAL (Administrativo / Operativo)
    // ========================================================
    "tactical_deploy": {
        module: "tactical",
        name: "Despliegue de Convocatorias Tácticas",
        description: "Emitir alertas operativas y convocatorias de combate",
        category: CATEGORIES.ADMINISTRATIVO, // Por defecto Mando; configurable
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "tactical_rsvp": {
        module: "tactical",
        name: "Confirmar Asistencia Táctica",
        description: "Registrar asistencia / retardo a convocatorias tácticas",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: TICKETS (Administrativo / Operativo / Consulta)
    // ========================================================
    "panel": {
        module: "tickets",
        name: "Administración de Paneles de Atención",
        description: "Comando /panel para crear, editar y configurar paneles dinámicos",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ticketpanel": {
        module: "tickets",
        name: "Desplegar Panel Rápido de Tickets",
        description: "Comando /ticketpanel para desplegar paneles clásicos",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "crearticketseccion": {
        module: "tickets",
        name: "Crear Sección de Tickets",
        description: "Comando /crearticketseccion para añadir secciones de atención",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ticket": {
        module: "tickets",
        name: "Comando General de Tickets",
        description: "Acceso al comando /ticket para gestionar, reclamar y administrar tickets",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ticket_manage": {
        module: "tickets",
        name: "Gestión Operativa de Tickets",
        description: "Reclamar ticket, añadir miembros y expulsar usuarios de canales de atención",
        category: CATEGORIES.OPERATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ticket_user": {
        module: "tickets",
        name: "Uso Personal de Tickets",
        description: "Abrir, cerrar o solicitar transcripción de su propio ticket de atención",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: VERIFY (Administrativo / Consulta)
    // ========================================================
    "verificacionpanel": {
        module: "verify",
        name: "Desplegar Panel de Verificación",
        description: "Comando /verificacionpanel para publicar el botón de verificación militar",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "verificacion_limpiar": {
        module: "verify",
        name: "Limpiar / Borrar Verificaciones",
        description: "Comando /verificacion limpiar para reiniciar solicitudes y perfiles verificados",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "verificacion_canal_hilos": {
        module: "verify",
        name: "Configurar Canal de Hilos de Verificación",
        description: "Comando /verificacion canal-hilos para establecer el canal o foro de discusiones",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "verify_decision": {
        module: "verify",
        name: "Aprobar / Rechazar Verificaciones",
        description: "Resolver solicitudes de identidad, asignar placas y apodos militares",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "verify_request": {
        module: "verify",
        name: "Solicitar Verificación de Identidad",
        description: "Abrir formulario de verificación militar para aspirantes o nuevos soldados",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: RECRUITMENT (Administrativo / Operativo / Consulta)
    // ========================================================
    "reclutamiento": {
        module: "recruitment",
        name: "Comando General de Reclutamiento",
        description: "Acceso al comando /reclutamiento y subcomandos de selección institucional",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "reclutamiento_iniciar": {
        module: "recruitment",
        name: "Iniciar Proceso de Reclutamiento",
        description: "Comando /reclutamiento iniciar para aperturar la fase 1 de un aspirante",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "reclutamiento_fase": {
        module: "recruitment",
        name: "Habilitar Fases de Selección",
        description: "Comando /reclutamiento fase para autorizar el avance a Fase 2 o 3",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "reclutamiento_estado": {
        module: "recruitment",
        name: "Consultar Estado de Reclutamiento",
        description: "Comando /reclutamiento estado para revisar el progreso de un aspirante",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "reclutamiento_cancelar": {
        module: "recruitment",
        name: "Cancelar Proceso de Reclutamiento",
        description: "Comando /reclutamiento cancelar para anular el proceso con motivo",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "reclutamiento_finalizar": {
        module: "recruitment",
        name: "Finalizar Proceso de Reclutamiento",
        description: "Comando /reclutamiento finalizar para emitir dictamen (aprobado/rechazado)",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "cita": {
        module: "recruitment",
        name: "Comando General de Citas",
        description: "Acceso al comando /cita para consultar, listar y agendar citas militares",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "cita_consultar": {
        module: "recruitment",
        name: "Consultar Citas de Reclutamiento",
        description: "Comando /cita consultar para revisar citas agendadas de aspirantes",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "recruitment_appointment_manage": {
        module: "recruitment",
        name: "Gestión de Citas (Instructores)",
        description: "Asignar, aplazar y cancelar citas desde el canal gestion-de-citas",
        category: CATEGORIES.ADMINISTRATIVO, // Alto Mando y roles de instructores autorizados
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },

    // ========================================================
    // MÓDULO: PROMOTIONS (Ascensos Post-Ceremonia)
    // ========================================================
    "ascensos": {
        module: "promotions",
        name: "Gestión de Ascensos Institucionales",
        description: "Comando /ascensos para administrar paneles, recepción y acreditación de ascensos",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ascensos_panel": {
        module: "promotions",
        name: "Publicar Panel de Solicitud de Ascensos",
        description: "Comando /ascensos panel para desplegar el botón oficial de solicitud",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ascensos_ventana": {
        module: "promotions",
        name: "Control de Ventana de Recepción",
        description: "Comando /ascensos ventana para abrir o cerrar recepción tras ceremonia",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ascensos_canal": {
        module: "promotions",
        name: "Configurar Canal de Despacho",
        description: "Comando /ascensos canal para fijar el canal donde Alto Mando recibe solicitudes",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ascensos_gestionar": {
        module: "promotions",
        name: "Aprobar o Rechazar Ascensos",
        description: "Botones y controles para aplicar roles y resolver solicitudes de ascenso",
        category: CATEGORIES.ADMINISTRATIVO,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    },
    "ascensos_consultar": {
        module: "promotions",
        name: "Consultar Estado de Solicitud de Ascenso",
        description: "Comando /ascensos consultar para revisar el trámite de ascenso",
        category: CATEGORIES.CONSULTA,
        allowed_roles: [],
        allowed_users: [],
        require_institutional_role: false,
        enabled: true
    }
};

module.exports = {
    CATEGORIES,
    DEFAULT_PERMISSIONS
};
