// modules/recruitment/config.js
"use strict";

module.exports = {
    // Canal oficial de citas
    appointmentChannelId: process.env.CHANNEL_RECRUITMENT_APPOINTMENTS || process.env.CHANNEL_APPOINTMENTS || process.env.CHANNEL_CITAS || null,

    // Roles de instructores para citas (fallback adicional al sistema de permisos)
    instructorRoles: (process.env.ROLE_INSTRUCTORS_IDS || process.env.ROLE_INSTRUCTOR_IDS || "")
        .split(",")
        .map(id => id.trim())
        .filter(Boolean),

    // Paleta institucional
    colors: {
        primary: "#2d5a27",
        success: "#2ecc71",
        warning: "#f1c40f",
        danger: "#e74c3c",
        info: "#3498db"
    },

    // Escudo institucional
    shieldUrl: process.env.INSTITUTION_SHIELD_URL || "https://i.imgur.com/8Qp2z5A.png",

    // Estados activos y finales de procesos (Fase 1 = Ticket, Fase 2 = Anuncio, Fase 3 = Cita)
    PROCESS_STATUS: {
        FASE_1_COMPLETADA: "FASE_1_COMPLETADA",
        FASE_2_COMPLETADA: "FASE_2_COMPLETADA",
        FASES_COMPLETADAS: "FASES_COMPLETADAS",
        APROBADO: "APROBADO",
        RECHAZADO: "RECHAZADO",
        CANCELADO: "CANCELADO"
    },

    // Estados de citas
    APPOINTMENT_STATUS: {
        PENDIENTE_ASIGNACION: "PENDIENTE_ASIGNACION",
        CITA_ASIGNADA: "CITA_ASIGNADA",
        CITA_APLAZADA: "CITA_APLAZADA",
        CITA_CANCELADA: "CITA_CANCELADA",
        CITA_REALIZADA: "CITA_REALIZADA"
    }
};
