// modules/recruitment/embeds.js
"use strict";

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const config = require("./config");

module.exports = {
    /**
     * Embed de inicio del proceso de reclutamiento en el ticket del aspirante (Fase 1 tomada del ticket)
     */
    processStartedEmbed(process, applicant, ticketAnswers = []) {
        const answersInfo = ticketAnswers.length > 0
            ? `Se vincularon **${ticketAnswers.length}** respuesta(s) de tu formulario inicial de apertura del ticket.`
            : "Tu formulario inicial de apertura del ticket ha quedado registrado como **Fase 1**.";

        return new EmbedBuilder()
            .setColor(config.colors.primary)
            .setTitle("<:check:1563959567191244892> EXPEDIENTE DE RECLUTAMIENTO INICIADO — FASE 1 VALIDADA")
            .setDescription(
                `Bienvenido al seguimiento oficial de reclutamiento del **Ejército Nacional**, <@${applicant.id}>.\n\n` +
                `${answersInfo}\n\n` +
                "**Flujo de evaluación:**\n" +
                "• **Fase 1:** Formulario de ingreso recibido al abrir este ticket (✅ Registrada).\n" +
                "• **Fase 2:** Revisión y pase oficial anunciado en este canal.\n" +
                "• **Fase 3:** Pase oficial a Fase 3 y **agendamiento de tu cita de instrucción**."
            )
            .addFields(
                { name: "👤 Aspirante", value: `<@${applicant.id}> (${applicant.tag || applicant.username})`, inline: true },
                { name: "🆔 ID Discord", value: `\`${applicant.id}\``, inline: true },
                { name: "📋 Estado Actual", value: "`FASE 1 COMPLETADA (TICKET)`", inline: true }
            )
            .setThumbnail(config.shieldUrl)
            .setFooter({ text: `Expediente de Reclutamiento #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
            .setTimestamp();
    },

    /**
     * Comunicado oficial en texto estructurado para el pase satisfactorio a Fase 2 (formato RRHH).
     */
    buildPhase2OfficialAnnouncement({
        applicant,
        applicantName = "",
        actorMember,
        cargoText = "Dirección de Selección y Formación",
        dependenciaText = "Ejército Nacional",
        rrhhRoleText = "RRHH",
        dateText = ""
    }) {
        const cleanExtra = String(applicantName || "").trim();
        const usernameNorm = String(applicant?.username || "").trim().toLowerCase();
        const applicantLine = (cleanExtra && cleanExtra.toLowerCase() !== usernameNorm)
            ? `<@${applicant.id}> | ${cleanExtra}`
            : `<@${applicant.id}>`;

        const safeDate = dateText || new Intl.DateTimeFormat("es-CO", {
            timeZone: "America/Bogota",
            day: "2-digit",
            month: "2-digit",
            year: "numeric"
        }).format(new Date());

        return [
            "**COMUNICADO OFICIAL – RESULTADO DE POSTULACIÓN RRHH (ADMITIDO)**",
            "La Dirección de Selección y Formación se permite informar que, una vez concluido el proceso de verificación de requisitos y evaluación integral, el(la) aspirante que se relaciona a continuación:",
            "",
            applicantLine,
            "",
            "**HA SIDO ADMITIDO(A)** para continuar en el proceso de incorporación a la institución del EJÉRCITO NACIONAL DE COLOMBIA en la presente convocatoria.",
            "",
            "La decisión se adopta con fundamento en la revisión de los criterios académicos, físicos, psicológicos, disciplinarios y administrativos establecidos para esta etapa del proceso de selección.",
            "",
            "Se deja constancia de que el(la) aspirante podrá presentarse a la fase 2 con espera en el canal de anuncios.",
            "",
            `• Fecha: ${safeDate}.`,
            `• Firma autorizada: <@${actorMember.id}>`,
            `• Cargo: ${cargoText}`,
            `• Dependencia: ${dependenciaText}`,
            "",
            rrhhRoleText
        ].join("\n");
    },

    /**
     * Embed publicado en el ticket cuando el aspirante pasa a Fase 2 o Fase 3
     */
    phaseReadyEmbed(process, phase, applicant, actorMember = null, submissionId = null) {
        if (phase === 2) {
            return new EmbedBuilder()
                .setColor(config.colors.success)
                .setTitle("🎖️ AVANCE OFICIAL — FASE 2 DE RECLUTAMIENTO")
                .setDescription(
                    `¡Felicitaciones <@${applicant.id}>!\n\n` +
                    "Has **pasado satisfactoriamente a la Fase 2** de nuestro proceso de reclutamiento.\n" +
                    "Permanece atento a las indicaciones del cuerpo de instructores en este ticket para tu evaluación hacia la Fase 3 y programación de cita."
                )
                .addFields(
                    { name: "📈 Fase Alcanzada", value: "**Fase 2 de 3**", inline: true },
                    { name: "✅ Estado", value: "`APROBADO A FASE 2`", inline: true },
                    ...(actorMember ? [{ name: "👨‍🏫 Autorizado por", value: `<@${actorMember.id}>`, inline: true }] : [])
                )
                .setThumbnail(config.shieldUrl)
                .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
                .setTimestamp();
        }

        return new EmbedBuilder()
            .setColor(config.colors.info)
            .setTitle("🎖️ AVANCE OFICIAL — FASE 3 Y GENERACIÓN DE CITA")
            .setDescription(
                `¡Felicitaciones <@${applicant.id}>!\n\n` +
                "Has **pasado satisfactoriamente a la Fase 3** del proceso de reclutamiento.\n" +
                "Tu solicitud para **agendar la cita de instrucción** ha sido enviada automáticamente al canal de instructores (`gestion-de-citas`). En breve recibirás aquí la fecha, hora y lugar de tu cita."
            )
            .addFields(
                { name: "📈 Fase Alcanzada", value: "**Fase 3 de 3**", inline: true },
                { name: "📅 Estado de Cita", value: "`PENDIENTE DE AGENDAR`", inline: true },
                ...(submissionId ? [{ name: "🆔 Solicitud de Cita", value: `\`#${submissionId}\``, inline: true }] : []),
                ...(actorMember ? [{ name: "👨‍🏫 Autorizado por", value: `<@${actorMember.id}>`, inline: true }] : [])
            )
            .setThumbnail(config.shieldUrl)
            .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
            .setTimestamp();
    },

    /**
     * Embed publicado en el canal centralizado "gestion-de-citas" para la solicitud de cita
     */
    appointmentRequestEmbed(submission, process, applicant, appointment = null, logs = []) {
        let answers = [];
        try {
            answers = JSON.parse(submission.answers_json || "[]");
        } catch (_) {}

        const statusColors = {
            PENDIENTE_ASIGNACION: config.colors.warning,
            CITA_ASIGNADA: config.colors.info,
            CITA_APLAZADA: config.colors.warning,
            CITA_CANCELADA: config.colors.danger,
            CITA_REALIZADA: config.colors.success
        };

        const embedColor = statusColors[submission.status] || config.colors.primary;

        const embed = new EmbedBuilder()
            .setColor(embedColor)
            .setTitle(`📋 SOLICITUD DE CITA — FASE ${submission.phase} (SOL-#${submission.id})`)
            .setDescription(
                `Solicitud generada para el aspirante <@${applicant.id}> tras pasar a la **Fase ${submission.phase}** (incluye datos del formulario inicial del ticket).`
            )
            .addFields(
                { name: "👤 Aspirante", value: `<@${applicant.id}> (\`${applicant.id}\`)`, inline: true },
                { name: "🎫 Ticket de Atención", value: `<#${process.channel_id}>`, inline: true },
                { name: "🎖️ Fase Evaluada", value: `**Fase ${submission.phase}**`, inline: true },
                { name: "📅 Fecha de Solicitud", value: `<t:${Math.floor(Number(submission.submitted_at) / 1000)}:f>`, inline: true },
                { name: "🏷️ Estado de Solicitud", value: `\`${submission.status.replace(/_/g, " ")}\``, inline: true }
            );

        // Si ya tiene cita asignada
        if (appointment && appointment.status !== "CITA_CANCELADA") {
            embed.addFields(
                { name: "📅 Fecha de Cita", value: `**${appointment.appointment_date}**`, inline: true },
                { name: "⏰ Hora de Cita", value: `**${appointment.appointment_time}**`, inline: true },
                { name: "👨‍🏫 Instructor Responsable", value: `<@${appointment.instructor_id}> (${appointment.instructor_name || "Instructor"})`, inline: true },
                { name: "📍 Lugar / Medio", value: appointment.location || "Base Militar", inline: true },
                { name: "📝 Observaciones", value: appointment.observations || "*Sin observaciones adicionales*", inline: false }
            );
        } else if (appointment && appointment.status === "CITA_CANCELADA") {
            embed.addFields(
                { name: "⚠️ Estado de Cita", value: "`CITA CANCELADA — PENDIENTE DE REASIGNACIÓN`", inline: false }
            );
        } else {
            embed.addFields(
                { name: "📌 Instructor Asignado", value: "*Sin instructor asignado todavía*", inline: true }
            );
        }

        // Resumen institucional de respuestas (máximo 4 respuestas sintetizadas para legibilidad)
        if (answers.length > 0) {
            const answersSummary = answers.map((a, i) => {
                const cleanVal = (a.value || "").length > 200 ? (a.value.substring(0, 197) + "...") : (a.value || "Sin respuesta");
                return `**${i + 1}. ${a.label}**\n> ${cleanVal}`;
            }).join("\n\n");

            embed.addFields({
                name: "📄 Respuestas del Formulario",
                value: answersSummary.length > 1024 ? answersSummary.substring(0, 1020) + "..." : answersSummary,
                inline: false
            });
        }

        // Historial de cambios si los hay
        if (logs.length > 0) {
            const historyText = logs.map(l => {
                const dateStr = `<t:${Math.floor(Number(l.created_at) / 1000)}:R>`;
                if (l.action === "ASSIGNED") {
                    return `• ${dateStr} — Cita asignada por <@${l.performed_by}> (${l.new_date} a las ${l.new_time})`;
                } else if (l.action === "POSTPONED") {
                    return `• ${dateStr} — Cita aplazada por <@${l.performed_by}> a **${l.new_date} ${l.new_time}** (Motivo: *${l.reason}*)`;
                } else if (l.action === "CANCELLED") {
                    return `• ${dateStr} — Cita cancelada por <@${l.performed_by}> (Motivo: *${l.reason}*)`;
                }
                return `• ${dateStr} — Acción ${l.action} por <@${l.performed_by}>`;
            }).slice(-3).join("\n");

            embed.addFields({
                name: "📜 Historial de Modificaciones",
                value: historyText.length > 1024 ? historyText.substring(0, 1020) + "..." : historyText,
                inline: false
            });
        }

        embed.setFooter({
            text: `Solicitud #${submission.id} • Proceso #${process.id} • Gestión de Citas`,
            iconURL: config.shieldUrl
        }).setTimestamp();

        return embed;
    },

    /**
     * Botones interactivos para el embed en "gestion-de-citas"
     */
    buildAppointmentButtons(submissionStatus, submissionId) {
        const row = new ActionRowBuilder();

        if (submissionStatus === "CITA_REALIZADA") {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`RECRUIT_APPT_DONE:${submissionId}`)
                    .setLabel("CITA REALIZADA Y EVALUADA")
                    .setStyle(ButtonStyle.Success)
                    .setEmoji("✅")
                    .setDisabled(true)
            );
        } else if (submissionStatus === "PENDIENTE_ASIGNACION" || submissionStatus === "CITA_CANCELADA") {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`RECRUIT_APPT_ASSIGN:${submissionId}`)
                    .setLabel("ASIGNAR CITA")
                    .setStyle(ButtonStyle.Success)
                    .setEmoji("📅")
            );
        } else {
            // CITA_ASIGNADA o CITA_APLAZADA
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`RECRUIT_APPT_COMPLETE:${submissionId}`)
                    .setLabel("CONCLUIR CITA")
                    .setStyle(ButtonStyle.Success)
                    .setEmoji("✅"),
                new ButtonBuilder()
                    .setCustomId(`RECRUIT_APPT_POSTPONE:${submissionId}`)
                    .setLabel("APLAZAR CITA")
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji("⏰"),
                new ButtonBuilder()
                    .setCustomId(`RECRUIT_APPT_CANCEL:${submissionId}`)
                    .setLabel("CANCELAR CITA")
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji("✖️")
            );
        }

        return row;
    },

    /**
     * Notificación en el ticket del aspirante sobre la cita
     */
    appointmentTicketNotificationEmbed(action, appointment, submission, details = {}) {
        const embed = new EmbedBuilder().setThumbnail(config.shieldUrl).setTimestamp();

        if (action === "ASSIGNED") {
            embed
                .setColor(config.colors.info)
                .setTitle(`📅 CITA PROGRAMADA — FASE ${submission.phase}`)
                .setDescription(
                    `Estimado aspirante, se ha asignado tu cita de instrucción para la **Fase ${submission.phase}**.\n\n` +
                    "Por favor preséntate puntualmente en el canal o lugar acordado con tu equipo reglamentario."
                )
                .addFields(
                    { name: "📅 Fecha", value: `**${appointment.appointment_date}**`, inline: true },
                    { name: "⏰ Hora", value: `**${appointment.appointment_time}**`, inline: true },
                    { name: "👨‍🏫 Instructor Responsable", value: `<@${appointment.instructor_id}> (${appointment.instructor_name})`, inline: true },
                    { name: "📍 Lugar / Encuentro", value: appointment.location || "Base Militar", inline: true },
                    { name: "📝 Observaciones", value: appointment.observations || "*Ninguna*", inline: false }
                );
        } else if (action === "POSTPONED") {
            embed
                .setColor(config.colors.warning)
                .setTitle(`⏰ APLAZAMIENTO DE CITA — FASE ${submission.phase}`)
                .setDescription(
                    `Tu cita de evaluación para la **Fase ${submission.phase}** ha sido reprogramada por el cuerpo de instructores.`
                )
                .addFields(
                    { name: "📅 Nueva Fecha", value: `**${appointment.appointment_date}**`, inline: true },
                    { name: "⏰ Nueva Hora", value: `**${appointment.appointment_time}**`, inline: true },
                    { name: "📌 Motivo del Aplazamiento", value: details.reason || "Reorganización operativa", inline: false },
                    { name: "📝 Observaciones", value: details.observations || "*Ninguna*", inline: false }
                );
        } else if (action === "COMPLETED") {
            embed
                .setColor(config.colors.success)
                .setTitle(`✅ CITA CONCLUIDA — FASE ${submission.phase}`)
                .setDescription(
                    `Tu cita de evaluación para la **Fase ${submission.phase}** ha sido completada por el cuerpo de instructores.\n\n` +
                    "Permanece atento a las indicaciones en este ticket para el avance de fase o dictamen institucional."
                )
                .addFields(
                    { name: "👨‍🏫 Instructor Evaluador", value: `<@${appointment.instructor_id}> (${appointment.instructor_name || "Instructor"})`, inline: true },
                    { name: "📝 Observaciones / Dictamen", value: details.observations || "Instrucción completada satisfactoriamente.", inline: false }
                );
        } else if (action === "CANCELLED") {
            embed
                .setColor(config.colors.danger)
                .setTitle(`✖️ CITA CANCELADA — FASE ${submission.phase}`)
                .setDescription(
                    `Tu cita de evaluación para la **Fase ${submission.phase}** ha sido cancelada.\n` +
                    "El personal instructor asignará una nueva fecha a la brevedad. Permanece atento a las notificaciones en este ticket."
                )
                .addFields(
                    { name: "📌 Motivo de Cancelación", value: details.reason || "Causa de fuerza mayor", inline: false }
                );
        }

        embed.setFooter({ text: "Comando de Instrucción y Reclutamiento • Ejército Nacional", iconURL: config.shieldUrl });
        return embed;
    },

    /**
     * Embed de estado general para /reclutamiento estado
     */
    applicantStatusEmbed(process, submissions, appointments) {
        const embed = new EmbedBuilder()
            .setColor(config.colors.primary)
            .setTitle(`🪖 EXPEDIENTE DE RECLUTAMIENTO #${process.id}`)
            .setDescription(`Historial completo del proceso de selección militar para <@${process.applicant_id}>.`)
            .addFields(
                { name: "👤 Aspirante", value: `<@${process.applicant_id}> (\`${process.applicant_id}\`)`, inline: true },
                { name: "🎫 Ticket Asignado", value: `<#${process.channel_id}>`, inline: true },
                { name: "🏷️ Estado General", value: `\`${process.status.replace(/_/g, " ")}\``, inline: true },
                { name: "📈 Fase Actual", value: `**Fase ${process.current_phase || 1} de 3**`, inline: true },
                { name: "📅 Apertura", value: `<t:${Math.floor(Number(process.created_at) / 1000)}:d>`, inline: true }
            );

        // Fases
        const currentPhase = Number(process.current_phase || 1);
        const phasesStatus = [1, 2, 3].map(phaseNum => {
            const sub = submissions.find(s => s.phase === phaseNum);
            if (phaseNum === 1) {
                return `• **Fase 1 (Formulario Ticket):** \`COMPLETADA\``;
            }
            if (phaseNum === 2) {
                if (sub) return `• **Fase 2 (Pase Intermedio):** \`APROBADA\``;
                return currentPhase >= 3
                    ? `• **Fase 2 (Pase Intermedio):** \`OMITIDA (Pase directo a Fase 3)\``
                    : `• **Fase 2 (Pase Intermedio):** \`PENDIENTE\``;
            }
            if (!sub && currentPhase < 3) return `• **Fase 3 (Cita):** \`PENDIENTE\``;
            const appt = sub ? appointments.find(a => a.submission_id === sub.id) : null;
            const apptStatus = appt
                ? `(Cita: \`${appt.status.replace(/_/g, " ")}\` - ${appt.appointment_date} ${appt.appointment_time})`
                : (sub ? `(\`${sub.status.replace(/_/g, " ")}\`)` : "`PENDIENTE DE ASIGNACIÓN`");
            return `• **Fase 3 (Cita):** \`APROBADA\` ${apptStatus}`;
        }).join("\n");

        embed.addFields({ name: "📊 Desglose de Fases", value: phasesStatus, inline: false });
        embed.setThumbnail(config.shieldUrl).setFooter({ text: "Sistema de Reclutamiento • Ejército Nacional", iconURL: config.shieldUrl }).setTimestamp();
        return embed;
    },

    /**
     * Embed de consulta de citas para /cita consultar
     */
    appointmentConsultEmbed(appointments, applicant) {
        const embed = new EmbedBuilder()
            .setColor(config.colors.primary)
            .setTitle(`📅 CITAS REGISTRADAS — ${applicant.tag || applicant.username}`)
            .setDescription(`Listado de citas de instrucción programadas para <@${applicant.id}>.`)
            .setThumbnail(config.shieldUrl)
            .setTimestamp();

        if (appointments.length === 0) {
            embed.addFields({ name: "ℹ️ Sin Citas", value: "No se encontraron citas registradas para este aspirante.", inline: false });
        } else {
            appointments.forEach((appt, idx) => {
                embed.addFields({
                    name: `📌 Cita #${idx + 1} — Fase ${appt.phase} [\`${appt.status.replace(/_/g, " ")}\`]`,
                    value: `• **Fecha:** ${appt.appointment_date}\n• **Hora:** ${appt.appointment_time}\n• **Instructor:** <@${appt.instructor_id}> (${appt.instructor_name})\n• **Lugar:** ${appt.location || "Base Militar"}\n• **Observaciones:** ${appt.observations || "*Ninguna*"}`,
                    inline: false
                });
            });
        }

        embed.setFooter({ text: "Gestión de Citas • Ejército Nacional", iconURL: config.shieldUrl });
        return embed;
    }
};
