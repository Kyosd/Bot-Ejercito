// modules/recruitment/embeds.js
"use strict";

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const config = require("./config");

module.exports = {
    /**
     * Embed de inicio del proceso de reclutamiento en el ticket del aspirante
     */
    processStartedEmbed(process, applicant) {
        return new EmbedBuilder()
            .setColor(config.colors.primary)
            .setTitle("<:check:1563959567191244892> PROCESO DE RECLUTAMIENTO INSTITUCIONAL INICIADO")
            .setDescription(
                `Bienvenido al proceso de selección del **Ejército Nacional**, <@${applicant.id}>.\n\n` +
                "El proceso consta de **3 fases obligatorias de evaluación** administradas mediante formularios y citas de instrucción militar directa.\n\n" +
                "**Instrucciones generales:**\n" +
                "• Este canal de atención será tu expediente único durante todas las fases.\n" +
                "• Responde con seriedad y honestidad a cada cuestionario.\n" +
                "• Tras completar cada fase, el cuerpo de instructores revisará tus respuestas y asignará tu cita correspondiente.\n" +
                "• Haz clic en el botón inferior para abrir el **Formulario de la Fase 1**."
            )
            .addFields(
                { name: "👤 Aspirante", value: `<@${applicant.id}> (${applicant.tag || applicant.username})`, inline: true },
                { name: "🆔 ID Militar / Discord", value: `\`${applicant.id}\``, inline: true },
                { name: "📋 Estado Actual", value: "`FASE 1 - PENDIENTE`", inline: true }
            )
            .setThumbnail(config.shieldUrl)
            .setFooter({ text: `Expediente de Reclutamiento #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
            .setTimestamp();
    },

    /**
     * Botón para abrir el formulario de una fase específica
     */
    buildPhaseButton(phase, processId) {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`RECRUIT_OPEN_MODAL:${phase}:${processId}`)
                .setLabel(`COMPLETAR FORMULARIO - FASE ${phase}`)
                .setStyle(ButtonStyle.Success)
                .setEmoji("📝")
        );
    },

    /**
     * Embed publicado en el ticket cuando se habilita una nueva fase (Fase 2 o 3)
     */
    phaseReadyEmbed(process, phase, applicant) {
        return new EmbedBuilder()
            .setColor(config.colors.primary)
            .setTitle(`🎖️ HABILITACIÓN OFICIAL — FASE ${phase} DE RECLUTAMIENTO`)
            .setDescription(
                `Atención <@${applicant.id}>:\n\n` +
                `El personal instructor ha autorizado tu avance a la **Fase ${phase}** de selección.\n` +
                "Presiona el botón inferior para desplegar el formulario correspondiente. Dispones de tiempo suficiente para redactar tus respuestas con detalle."
            )
            .addFields(
                { name: "📋 Fase Activa", value: `**Fase ${phase} de 3**`, inline: true },
                { name: "⏱️ Estado", value: `\`FASE ${phase} PENDIENTE\``, inline: true }
            )
            .setThumbnail(config.shieldUrl)
            .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
            .setTimestamp();
    },

    /**
     * Confirmación en el ticket cuando el aspirante envía un formulario
     */
    phaseCompletedEmbed(process, phase, applicant) {
        return new EmbedBuilder()
            .setColor(config.colors.success)
            .setTitle(`✅ FORMULARIO DE FASE ${phase} COMPLETADO`)
            .setDescription(
                `Has completado satisfactoriamente el cuestionario de la **Fase ${phase}**, <@${applicant.id}>.\n\n` +
                "Tus respuestas han sido registradas en el sistema institucional y notificadas al canal centralizado de instructores (`gestion-de-citas`).\n" +
                "Por favor permanece atento a este canal para recibir los detalles de la fecha, hora y lugar de tu cita de evaluación."
            )
            .addFields(
                { name: "📌 Fase Finalizada", value: `Fase ${phase}`, inline: true },
                { name: "⏳ Estado de Cita", value: "`PENDIENTE DE ASIGNACIÓN`", inline: true }
            )
            .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
            .setTimestamp();
    },

    /**
     * Embed publicado en el canal centralizado "gestion-de-citas" para cada fase completada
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
                `Solicitud generada para el aspirante <@${applicant.id}> tras completar el cuestionario de la **Fase ${submission.phase}**.`
            )
            .addFields(
                { name: "👤 Aspirante", value: `<@${applicant.id}> (\`${applicant.id}\`)`, inline: true },
                { name: "🎫 Ticket de Atención", value: `<#${process.channel_id}>`, inline: true },
                { name: "🎖️ Fase Evaluada", value: `**Fase ${submission.phase}**`, inline: true },
                { name: "📅 Fecha de Entrega", value: `<t:${Math.floor(submission.submitted_at / 1000)}:f>`, inline: true },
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
                const dateStr = `<t:${Math.floor(l.created_at / 1000)}:R>`;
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
                { name: "📈 Fase Actual", value: `**Fase ${process.current_phase || 0} de 3**`, inline: true },
                { name: "📅 Apertura", value: `<t:${Math.floor(process.created_at / 1000)}:d>`, inline: true }
            );

        // Fases
        const phasesStatus = [1, 2, 3].map(phaseNum => {
            const sub = submissions.find(s => s.phase === phaseNum);
            if (!sub) return `• **Fase ${phaseNum}:** \`NO INICIADA\``;
            const appt = appointments.find(a => a.submission_id === sub.id);
            const apptStatus = appt ? `(Cita: \`${appt.status.replace(/_/g, " ")}\` - ${appt.appointment_date} ${appt.appointment_time})` : `(\`${sub.status.replace(/_/g, " ")}\`)`;
            return `• **Fase ${phaseNum}:** \`COMPLETADA\` ${apptStatus}`;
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
