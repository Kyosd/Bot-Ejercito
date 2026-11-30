// modules/recruitment/config.js
"use strict";

module.exports = {
    // Canal oficial de citas
    appointmentChannelId: process.env.CHANNEL_RECRUITMENT_APPOINTMENTS || process.env.CHANNEL_APPOINTMENTS || process.env.CHANNEL_CITAS || null,

    // Roles de instructores para citas (fallback si no se configuran mediante el sistema de permisos)
    instructorRoles: (process.env.ROLE_INSTRUCTORS_IDS || process.env.ROLE_INSTRUCTOR_IDS || "")
        .split(",")
        .map(id => id.trim())
        .filter(Boolean),

    // Paleta institucional
    colors: {
        primary: "#2d5a27",   // Verde militar oficial
        success: "#2ecc71",   // Completado / Aprobado
        warning: "#f1c40f",   // Pendiente / En proceso
        danger: "#e74c3c",    // Cancelado / Rechazado
        info: "#3498db"       // Cita agendada / Notificación
    },

    // Escudo institucional
    shieldUrl: process.env.INSTITUTION_SHIELD_URL || "https://i.imgur.com/8Qp2z5A.png",

    // Estados de procesos
    PROCESS_STATUS: {
        PENDIENTE_INICIO: "PENDIENTE_INICIO",
        FASE_1_PENDIENTE: "FASE_1_PENDIENTE",
        FASE_1_COMPLETADA: "FASE_1_COMPLETADA",
        FASE_2_PENDIENTE: "FASE_2_PENDIENTE",
        FASE_2_COMPLETADA: "FASE_2_COMPLETADA",
        FASE_3_PENDIENTE: "FASE_3_PENDIENTE",
        FASES_COMPLETADAS: "FASES_COMPLETADAS",
        PENDIENTE_DECISION_FINAL: "PENDIENTE_DECISION_FINAL",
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
    },

    // Preguntas oficiales por fase (Exactamente 5 por fase para cumplir el límite de modales de Discord)
    PHASE_FORMS: {
        1: {
            title: "Reclutamiento - Fase 1: Datos y Disponibilidad",
            description: "Completa el formulario inicial de postulación al Ejército Nacional.",
            fields: [
                {
                    id: "field_name_age",
                    label: "Nombre completo y Edad (IC / OOC)",
                    placeholder: "Ej: Carlos Mendoza (24 años)",
                    style: "SHORT",
                    required: true,
                    maxLength: 100
                },
                {
                    id: "field_experience",
                    label: "Experiencia previa en facciones militares",
                    placeholder: "¿Has pertenecido antes a alguna fuerza armada o de seguridad?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_schedule",
                    label: "Disponibilidad horaria semanal",
                    placeholder: "Ej: Lunes a Viernes de 18:00 a 22:00 UTC",
                    style: "SHORT",
                    required: true,
                    maxLength: 150
                },
                {
                    id: "field_motivation",
                    label: "Motivación de ingreso a la institución",
                    placeholder: "¿Por qué deseas servir en el Ejército Nacional?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_commitment",
                    label: "¿Aceptas acatar órdenes y reglamentos? (Sí/No)",
                    placeholder: "Sí / No",
                    style: "SHORT",
                    required: true,
                    maxLength: 10
                }
            ]
        },
        2: {
            title: "Reclutamiento - Fase 2: Aptitud y Táctica",
            description: "Evaluación de conocimientos tácticos, mando y subordinación militar.",
            fields: [
                {
                    id: "field_subordination",
                    label: "Cadena de mando y subordinación",
                    placeholder: "Define con tus palabras la importancia del respeto a los superiores.",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_radio_codes",
                    label: "Comunicaciones y códigos de radio",
                    placeholder: "¿Conoces los protocolos de radio? Explica brevemente.",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_tactical_scenario",
                    label: "Situación táctica imprevista",
                    placeholder: "Si tu superior cae en combate durante una patrulla, ¿qué harías?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_stress_handling",
                    label: "Manejo de situaciones de alto estrés",
                    placeholder: "¿Cómo controlas tus emociones en fuego cruzado o presión extrema?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_induction_availability",
                    label: "¿Disponibilidad para inducción y tiro? (Sí/No)",
                    placeholder: "Sí / No",
                    style: "SHORT",
                    required: true,
                    maxLength: 10
                }
            ]
        },
        3: {
            title: "Reclutamiento - Fase 3: Ética y Juramento",
            description: "Evaluación final de lealtad, discreción y compromiso con la patria.",
            fields: [
                {
                    id: "field_patriotism",
                    label: "Disciplina y lealtad institucional",
                    placeholder: "¿Qué valor tiene para ti el honor y la defensa de la patria?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_confidentiality",
                    label: "¿Aceptas la estricta reserva militar? (Sí/No)",
                    placeholder: "Sí / No",
                    style: "SHORT",
                    required: true,
                    maxLength: 10
                },
                {
                    id: "field_deployment",
                    label: "Disposición para despliegues tácticos",
                    placeholder: "¿Estás dispuesto a responder a convocatorias tácticas inmediatas?",
                    style: "SHORT",
                    required: true,
                    maxLength: 150
                },
                {
                    id: "field_goals",
                    label: "Metas a mediano plazo en el Ejército",
                    placeholder: "¿A qué división o rango aspiras pertenecer en la institución?",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 500
                },
                {
                    id: "field_oath",
                    label: "Declaración y Juramento Final",
                    placeholder: "Escribe: Acepto someterme a las leyes y código militar del Ejército Nacional",
                    style: "PARAGRAPH",
                    required: true,
                    maxLength: 300
                }
            ]
        }
    }
};
