// modules/recruitment/services/appointmentService.js
"use strict";

const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const config = require("../config");
const embeds = require("../embeds");

module.exports = {
    /**
     * Localiza el canal "gestion-de-citas" en el servidor
     */
    async getAppointmentChannel(guild, bot = null) {
        if (!guild) return null;

        // 1. Por ID guardado en base de datos (hours_meta)
        if (bot?.db) {
            try {
                const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'recruitment_appointments_channelId'");
                if (row?.value) {
                    const ch = guild?.channels?.cache?.get?.(row.value) || await guild?.channels?.fetch?.(row.value).catch(() => null);
                    if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) return ch;
                }
            } catch (_) {}
        }

        // 2. Por ID en configuración / env
        if (config.appointmentChannelId) {
            const ch = guild?.channels?.cache?.get?.(config.appointmentChannelId) ||
                await guild?.channels?.fetch?.(config.appointmentChannelId).catch(() => null);
            if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) return ch;
        }

        // 3. Por nombre exacto o aproximado "gestion-de-citas" o "citas"
        const channels = await (guild?.channels?.fetch ? guild.channels.fetch().catch(() => guild?.channels?.cache) : guild?.channels?.cache);
        const list = Array.isArray(channels) ? channels : (channels?.values ? Array.from(channels.values()) : []);
        const found = list.find(c =>
            c && typeof c.isTextBased === "function" && c.isTextBased() && c.name && (
                c.name.toLowerCase() === "gestion-de-citas" ||
                c.name.toLowerCase() === "gestion_de_citas" ||
                c.name.toLowerCase().includes("gestion-citas") ||
                c.name.toLowerCase().includes("citas")
            )
        );

        return found || null;
    },

    /**
     * Guarda el canal de citas en la base de datos
     */
    async setAppointmentChannel(bot, channelId) {
        if (!bot?.db || !channelId) return false;
        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('recruitment_appointments_channelId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [channelId]
        );
        config.appointmentChannelId = channelId;
        return true;
    },

    /**
     * Publica el embed individual de solicitud de cita en el canal gestion-de-citas
     */
    async publishAppointmentRequest(bot, submissionId) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub) throw new Error(`Solicitud de fase #${submissionId} no encontrada.`);

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        if (!process) throw new Error(`Proceso #${sub.process_id} no encontrado.`);

        const ticketCh = process.channel_id
            ? (bot.client.channels.cache.get(process.channel_id) || await bot.client.channels.fetch(process.channel_id).catch(() => null))
            : null;
        const coreConfig = require("../../../core/config");
        const guildsCache = bot.client.guilds?.cache;
        const guild = ticketCh?.guild
            || guildsCache?.get?.(coreConfig.guildId)
            || (typeof guildsCache?.first === "function" ? guildsCache.first() : guildsCache?.values?.().next?.().value)
            || null;
        if (!guild) return;

        const apptChannel = await this.getAppointmentChannel(guild, bot);
        if (!apptChannel) {
            console.warn("[recruitment] ⚠️ Canal 'gestion-de-citas' no encontrado en el servidor. Configure CHANNEL_RECRUITMENT_APPOINTMENTS o use /reclutamiento canal-citas.");
            const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
                await bot.client.channels.fetch(process.channel_id).catch(() => null);
            if (ticketChannel && ticketChannel.isTextBased()) {
                await ticketChannel.send({
                    content: "⚠️ **Aviso a los Instructores:** No se ha configurado el canal de `gestion-de-citas`. La solicitud de cita del aspirante quedó registrada pero no pudo publicarse en el tablón. Configúralo con `/reclutamiento canal-citas <canal>`."
                }).catch(() => null);
            }
            return;
        }

        const applicantUser = await bot.client.users.fetch(sub.applicant_id).catch(() => ({
            id: sub.applicant_id,
            tag: process.applicant_tag || "Aspirante",
            username: process.applicant_tag || "Aspirante"
        }));

        const apptEmbed = embeds.appointmentRequestEmbed(sub, process, applicantUser, null, []);
        const buttonsRow = embeds.buildAppointmentButtons(sub.status, sub.id);

        const sentMsg = await apptChannel.send({
            embeds: [apptEmbed],
            components: [buttonsRow]
        });

        // Persistir message_id y channel_id
        await db.run(
            `UPDATE recruitment_phase_submissions
             SET appointment_channel_id = ?, appointment_message_id = ?
             WHERE id = ?`,
            [sentMsg.channel.id, sentMsg.id, sub.id]
        );

        return sentMsg;
    },

    /**
     * Modal para Asignar Cita
     */
    buildAssignModal(submissionId) {
        return new ModalBuilder()
            .setCustomId(`RECRUIT_MODAL_ASSIGN:${submissionId}`)
            .setTitle(`Asignar Cita — Solicitud #${submissionId}`.substring(0, 45))
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("appt_date")
                        .setLabel("Fecha de la Cita (DD/MM/AAAA)")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: 15/12/2026")
                        .setRequired(true)
                        .setMaxLength(20)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("appt_time")
                        .setLabel("Hora de la Cita (HH:MM / Zona)")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: 20:00 UTC")
                        .setRequired(true)
                        .setMaxLength(30)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("appt_instructor")
                        .setLabel("Nombre del Instructor Responsable")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: Tte. Juan Pérez")
                        .setRequired(true)
                        .setMaxLength(80)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("appt_location")
                        .setLabel("Lugar o Canal de Encuentro")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: Sala de Instrucción #1 / Discord Voz")
                        .setRequired(true)
                        .setMaxLength(100)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("appt_obs")
                        .setLabel("Observaciones adicionales (Opcional)")
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder("Indicaciones especiales o requisitos previos")
                        .setRequired(false)
                        .setMaxLength(300)
                )
            );
    },

    /**
     * Modal para Aplazar Cita
     */
    buildPostponeModal(submissionId) {
        return new ModalBuilder()
            .setCustomId(`RECRUIT_MODAL_POSTPONE:${submissionId}`)
            .setTitle(`Aplazar Cita — Solicitud #${submissionId}`.substring(0, 45))
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("new_date")
                        .setLabel("Nueva Fecha (DD/MM/AAAA)")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: 18/12/2026")
                        .setRequired(true)
                        .setMaxLength(20)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("new_time")
                        .setLabel("Nueva Hora (HH:MM / Zona)")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Ej: 21:00 UTC")
                        .setRequired(true)
                        .setMaxLength(30)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("reason")
                        .setLabel("Motivo del Aplazamiento")
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder("Explica el motivo por el cual se reprograma la cita")
                        .setRequired(true)
                        .setMaxLength(300)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("observations")
                        .setLabel("Observaciones adicionales")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("Indicaciones para el aspirante")
                        .setRequired(false)
                        .setMaxLength(200)
                )
            );
    },

    /**
     * Modal para Cancelar Cita
     */
    buildCancelModal(submissionId) {
        return new ModalBuilder()
            .setCustomId(`RECRUIT_MODAL_CANCEL:${submissionId}`)
            .setTitle(`Cancelar Cita — Solicitud #${submissionId}`.substring(0, 45))
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("reason")
                        .setLabel("Motivo de Cancelación")
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder("Indica por qué se cancela la cita agendada")
                        .setRequired(true)
                        .setMaxLength(300)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("confirm_word")
                        .setLabel("Escribe CANCELAR para confirmar")
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder("CANCELAR")
                        .setRequired(true)
                        .setMaxLength(15)
                )
            );
    },

    /**
     * Modal para Concluir Cita (Evaluada y Realizada)
     */
    buildCompleteModal(submissionId) {
        return new ModalBuilder()
            .setCustomId(`RECRUIT_MODAL_COMPLETE:${submissionId}`)
            .setTitle(`Concluir Cita — Solicitud #${submissionId}`.substring(0, 45))
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("observations")
                        .setLabel("Observaciones / Calificación de la Cita")
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder("Comentarios del desempeño del aspirante, notas o instrucciones")
                        .setRequired(false)
                        .setMaxLength(400)
                )
            );
    },

    /**
     * Asignar cita
     */
    async assignAppointment(bot, submissionId, data, actorMember) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub) throw new Error("Solicitud no encontrada.");
        if (!["PENDIENTE_ASIGNACION", "CITA_CANCELADA"].includes(sub.status)) {
            throw new Error(`Esta solicitud ya tiene estado \`${sub.status}\` y no puede volver a asignarse.`);
        }

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        if (!process) throw new Error("Proceso no encontrado.");

        const now = Date.now();

        // 1. Insertar la cita
        await db.run(
            `INSERT INTO recruitment_appointments (
                submission_id, process_id, applicant_id, phase,
                appointment_date, appointment_time, instructor_id, instructor_name,
                location, observations, status, assigned_by, assigned_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CITA_ASIGNADA', ?, ?, ?)`,
            [
                sub.id,
                process.id,
                sub.applicant_id,
                sub.phase,
                data.date,
                data.time,
                actorMember.id,
                data.instructorName || actorMember.displayName || actorMember.user.username,
                data.location || "Base Militar",
                data.observations || null,
                actorMember.id,
                now,
                now
            ]
        );

        const newAppt = await db.get(
            "SELECT * FROM recruitment_appointments WHERE submission_id = ? ORDER BY id DESC LIMIT 1",
            [sub.id]
        );

        // 2. Actualizar submission
        await db.run(
            `UPDATE recruitment_phase_submissions
             SET status = 'CITA_ASIGNADA', appointment_id = ?
             WHERE id = ?`,
            [newAppt.id, sub.id]
        );

        // 3. Registrar en logs
        await db.run(
            `INSERT INTO recruitment_appointment_logs (
                appointment_id, submission_id, action, performed_by,
                new_date, new_time, observations, created_at
            ) VALUES (?, ?, 'ASSIGNED', ?, ?, ?, ?, ?)`,
            [newAppt.id, sub.id, actorMember.id, data.date, data.time, data.observations || null, now]
        );

        // 4. Actualizar mensaje en gestion-de-citas
        await this.refreshAppointmentMessage(bot, sub.id);

        // 5. Notificar en el ticket del aspirante
        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        if (ticketChannel && ticketChannel.isTextBased()) {
            const notifEmbed = embeds.appointmentTicketNotificationEmbed("ASSIGNED", newAppt, sub, data);
            await ticketChannel.send({
                content: `<@${process.applicant_id}> 📢 Tu cita ha sido asignada.`,
                embeds: [notifEmbed]
            }).catch(() => null);
        }

        return newAppt;
    },

    /**
     * Aplazar cita
     */
    async postponeAppointment(bot, submissionId, data, actorMember) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub) throw new Error("Solicitud no encontrada.");

        const appt = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [sub.appointment_id]);
        if (!appt) throw new Error("No existe una cita activa para aplazar.");
        if (!["CITA_ASIGNADA", "CITA_APLAZADA"].includes(appt.status)) {
            throw new Error(`No puedes aplazar una cita en estado \`${appt.status}\`.`);
        }

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        const now = Date.now();

        // 1. Guardar log histórico
        await db.run(
            `INSERT INTO recruitment_appointment_logs (
                appointment_id, submission_id, action, performed_by,
                old_date, new_date, old_time, new_time, reason, observations, created_at
            ) VALUES (?, ?, 'POSTPONED', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                appt.id,
                sub.id,
                actorMember.id,
                appt.appointment_date,
                data.newDate,
                appt.appointment_time,
                data.newTime,
                data.reason,
                data.observations || null,
                now
            ]
        );

        // 2. Actualizar cita
        await db.run(
            `UPDATE recruitment_appointments
             SET appointment_date = ?, appointment_time = ?, status = 'CITA_APLAZADA',
                 observations = ?, updated_at = ?
             WHERE id = ?`,
            [data.newDate, data.newTime, data.observations || appt.observations, now, appt.id]
        );

        // 3. Actualizar submission
        await db.run(
            `UPDATE recruitment_phase_submissions SET status = 'CITA_APLAZADA' WHERE id = ?`,
            [sub.id]
        );

        // 4. Actualizar mensaje en gestion-de-citas
        await this.refreshAppointmentMessage(bot, sub.id);

        // 5. Notificar en el ticket
        if (process) {
            const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
                await bot.client.channels.fetch(process.channel_id).catch(() => null);

            if (ticketChannel && ticketChannel.isTextBased()) {
                const updatedAppt = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [appt.id]);
                const notifEmbed = embeds.appointmentTicketNotificationEmbed("POSTPONED", updatedAppt, sub, data);
                await ticketChannel.send({
                    content: `<@${process.applicant_id}> ⚠️ Tu cita ha sido reprogramada.`,
                    embeds: [notifEmbed]
                }).catch(() => null);
            }
        }
    },

    /**
     * Cancelar cita
     */
    async cancelAppointment(bot, submissionId, data, actorMember) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub) throw new Error("Solicitud no encontrada.");

        const appt = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [sub.appointment_id]);
        if (!appt) throw new Error("No existe una cita activa para cancelar.");
        if (!["CITA_ASIGNADA", "CITA_APLAZADA"].includes(appt.status)) {
            throw new Error(`No puedes cancelar una cita en estado \`${appt.status}\`.`);
        }

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        const now = Date.now();

        // 1. Guardar log histórico
        await db.run(
            `INSERT INTO recruitment_appointment_logs (
                appointment_id, submission_id, action, performed_by,
                old_date, old_time, reason, created_at
            ) VALUES (?, ?, 'CANCELLED', ?, ?, ?, ?, ?)`,
            [appt.id, sub.id, actorMember.id, appt.appointment_date, appt.appointment_time, data.reason, now]
        );

        // 2. Actualizar cita
        await db.run(
            `UPDATE recruitment_appointments SET status = 'CITA_CANCELADA', updated_at = ? WHERE id = ?`,
            [now, appt.id]
        );

        // 3. Actualizar submission a CITA_CANCELADA (permite reasignar una nueva cita)
        await db.run(
            `UPDATE recruitment_phase_submissions SET status = 'CITA_CANCELADA' WHERE id = ?`,
            [sub.id]
        );

        // 4. Actualizar mensaje en gestion-de-citas (el botón vuelve a ASIGNAR CITA)
        await this.refreshAppointmentMessage(bot, sub.id);

        // 5. Notificar en el ticket
        if (process) {
            const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
                await bot.client.channels.fetch(process.channel_id).catch(() => null);

            if (ticketChannel && ticketChannel.isTextBased()) {
                const notifEmbed = embeds.appointmentTicketNotificationEmbed("CANCELLED", appt, sub, data);
                await ticketChannel.send({
                    content: `<@${process.applicant_id}> 📢 Notificación sobre tu cita de instrucción.`,
                    embeds: [notifEmbed]
                }).catch(() => null);
            }
        }
    },

    /**
     * Concluir cita (Evaluada y Realizada con éxito)
     */
    async completeAppointment(bot, submissionId, data, actorMember) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub) throw new Error("Solicitud no encontrada.");

        const appt = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [sub.appointment_id]);
        if (!appt) throw new Error("No existe una cita activa para concluir.");
        if (!["CITA_ASIGNADA", "CITA_APLAZADA"].includes(appt.status)) {
            throw new Error(`Esta cita ya se encuentra en estado \`${appt.status}\`.`);
        }

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        const now = Date.now();
        const finalObservations = (data.observations && String(data.observations).trim())
            ? String(data.observations).trim()
            : (appt.observations || "Cita realizada exitosamente");

        // 1. Guardar log histórico
        await db.run(
            `INSERT INTO recruitment_appointment_logs (
                appointment_id, submission_id, action, performed_by,
                old_date, new_date, observations, created_at
            ) VALUES (?, ?, 'COMPLETED', ?, ?, ?, ?, ?)`,
            [appt.id, sub.id, actorMember.id, appt.appointment_date, appt.appointment_date, finalObservations, now]
        );

        // 2. Actualizar cita a CITA_REALIZADA
        await db.run(
            `UPDATE recruitment_appointments SET status = 'CITA_REALIZADA', observations = ?, updated_at = ? WHERE id = ?`,
            [finalObservations, now, appt.id]
        );

        // 3. Actualizar submission a CITA_REALIZADA
        await db.run(
            `UPDATE recruitment_phase_submissions SET status = 'CITA_REALIZADA' WHERE id = ?`,
            [sub.id]
        );

        // 4. Actualizar mensaje en gestion-de-citas
        await this.refreshAppointmentMessage(bot, sub.id);

        // 5. Notificar en el ticket
        if (process) {
            const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
                await bot.client.channels.fetch(process.channel_id).catch(() => null);

            if (ticketChannel && ticketChannel.isTextBased()) {
                const updatedAppt = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [appt.id]);
                const notifEmbed = embeds.appointmentTicketNotificationEmbed("COMPLETED", updatedAppt, sub, data);
                await ticketChannel.send({
                    content: `<@${process.applicant_id}> ✅ Tu cita de evaluación para la **Fase ${sub.phase}** ha sido completada con éxito.`,
                    embeds: [notifEmbed]
                }).catch(() => null);
            }
        }
    },

    /**
     * Actualiza el embed y los botones del mensaje publicado en gestion-de-citas
     */
    async refreshAppointmentMessage(bot, submissionId) {
        const db = bot.db;
        const sub = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [submissionId]);
        if (!sub || !sub.appointment_message_id || !sub.appointment_channel_id) return;

        const process = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [sub.process_id]);
        if (!process) return;

        const appt = sub.appointment_id ?
            await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [sub.appointment_id]) : null;

        const logs = await db.all(
            "SELECT * FROM recruitment_appointment_logs WHERE submission_id = ? ORDER BY id ASC",
            [sub.id]
        );

        const channel = bot.client.channels.cache.get(sub.appointment_channel_id) ||
            await bot.client.channels.fetch(sub.appointment_channel_id).catch(() => null);
        if (!channel || !channel.isTextBased()) return;

        const msg = await channel.messages.fetch(sub.appointment_message_id).catch(() => null);
        if (!msg) return;

        const applicantUser = await bot.client.users.fetch(sub.applicant_id).catch(() => ({
            id: sub.applicant_id,
            tag: process.applicant_tag || "Aspirante",
            username: process.applicant_tag || "Aspirante"
        }));

        const newEmbed = embeds.appointmentRequestEmbed(sub, process, applicantUser, appt, logs);
        const buttonsRow = embeds.buildAppointmentButtons(sub.status, sub.id);

        await msg.edit({
            embeds: [newEmbed],
            components: [buttonsRow]
        }).catch(err => {
            console.error(`[recruitment] Error actualizando mensaje de cita #${submissionId}:`, err.message);
        });
    }
};
