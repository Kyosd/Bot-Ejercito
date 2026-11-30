// modules/recruitment/services/recruitmentService.js
"use strict";

const config = require("../config");
const embeds = require("../embeds");
const appointmentService = require("./appointmentService");
const { EmbedBuilder } = require("discord.js");

module.exports = {
    /**
     * Obtiene el proceso activo de un aspirante (si existe)
     */
    async getActiveProcessByApplicant(db, applicantId) {
        return db.get(
            `SELECT * FROM recruitment_processes
             WHERE applicant_id = ? AND status NOT IN ('APROBADO', 'RECHAZADO', 'CANCELADO')
             ORDER BY id DESC LIMIT 1`,
            [applicantId]
        );
    },

    /**
     * Obtiene el proceso de reclutamiento asociado a un canal de ticket
     */
    async getProcessByTicketChannel(db, channelId) {
        return db.get(
            `SELECT * FROM recruitment_processes
             WHERE channel_id = ?
             ORDER BY id DESC LIMIT 1`,
            [channelId]
        );
    },

    /**
     * Obtiene un proceso por ID
     */
    async getProcessById(db, processId) {
        return db.get("SELECT * FROM recruitment_processes WHERE id = ?", [processId]);
    },

    /**
     * Inicia un nuevo proceso de reclutamiento dentro de un ticket
     */
    async startRecruitment(bot, channel, applicantUser, actorMember) {
        const db = bot.db;

        // 1. Validar que el aspirante no tenga un proceso activo
        const existing = await this.getActiveProcessByApplicant(db, applicantUser.id);
        if (existing) {
            throw new Error(`El aspirante <@${applicantUser.id}> ya posee un proceso de reclutamiento activo (Expediente #${existing.id} en <#${existing.channel_id}>).`);
        }

        // 2. Asociar el ticket existente si está en la tabla tickets
        const ticketRow = await db.get(
            "SELECT * FROM tickets WHERE channel_id = ? ORDER BY id DESC LIMIT 1",
            [channel.id]
        );

        const ticketId = ticketRow ? ticketRow.id : 0;
        const now = Date.now();

        // 3. Crear el registro en recruitment_processes
        await db.run(
            `INSERT INTO recruitment_processes (
                ticket_id, channel_id, applicant_id, applicant_tag,
                status, current_phase, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'FASE_1_PENDIENTE', 1, ?, ?, ?)`,
            [
                ticketId,
                channel.id,
                applicantUser.id,
                applicantUser.tag || applicantUser.username,
                actorMember.id,
                now,
                now
            ]
        );

        const process = await this.getActiveProcessByApplicant(db, applicantUser.id);

        // 4. Publicar mensaje institucional en el ticket con el botón de Fase 1
        const welcomeEmbed = embeds.processStartedEmbed(process, applicantUser);
        const buttonRow = embeds.buildPhaseButton(1, process.id);

        await channel.send({
            content: `<@${applicantUser.id}> 🪖 **Convocatoria Oficial de Reclutamiento**`,
            embeds: [welcomeEmbed],
            components: [buttonRow]
        });

        return process;
    },

    /**
     * Procesa y almacena las respuestas de un formulario de fase
     */
    async submitPhaseForm(bot, processId, phase, answers, user) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        if (process.applicant_id !== user.id) {
            throw new Error("Solo el aspirante asignado a este expediente puede completar los formularios.");
        }

        if (process.current_phase !== phase) {
            throw new Error(`La fase activa en tu expediente es la Fase ${process.current_phase}, no la Fase ${phase}.`);
        }

        // Comprobar si ya completó esta fase
        const existingSub = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ?",
            [process.id, phase]
        );
        if (existingSub) {
            throw new Error(`Ya has completado y enviado el formulario de la Fase ${phase}.`);
        }

        const now = Date.now();
        const answersJson = JSON.stringify(answers);

        // 1. Registrar la entrega de la fase
        await db.run(
            `INSERT INTO recruitment_phase_submissions (
                process_id, applicant_id, phase, answers_json, submitted_at, status
            ) VALUES (?, ?, ?, ?, ?, 'PENDIENTE_ASIGNACION')`,
            [process.id, user.id, phase, answersJson, now]
        );

        const newSubmission = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ? ORDER BY id DESC LIMIT 1",
            [process.id, phase]
        );

        // 2. Actualizar el estado del proceso
        const nextStatus = (phase === 3) ? "FASES_COMPLETADAS" : `FASE_${phase}_COMPLETADA`;
        await db.run(
            `UPDATE recruitment_processes
             SET status = ?, updated_at = ?
             WHERE id = ?`,
            [nextStatus, now, process.id]
        );

        // 3. Confirmar en el ticket del aspirante
        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        if (ticketChannel && ticketChannel.isTextBased()) {
            const completedEmbed = embeds.phaseCompletedEmbed(process, phase, user);
            await ticketChannel.send({ embeds: [completedEmbed] }).catch(() => null);
        }

        // 4. Publicar embed individual en el canal gestion-de-citas
        try {
            await appointmentService.publishAppointmentRequest(bot, newSubmission.id);
        } catch (err) {
            console.error(`[recruitment] Error publicando solicitud de cita #${newSubmission.id}:`, err);
        }

        return newSubmission;
    },

    /**
     * Habilita la siguiente fase (Fase 2 o Fase 3)
     */
    async enableNextPhase(bot, processId, targetPhase, actorMember) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        if (["APROBADO", "RECHAZADO", "CANCELADO"].includes(process.status)) {
            throw new Error(`El proceso #${processId} se encuentra cerrado con estado ${process.status}.`);
        }

        if (targetPhase < 2 || targetPhase > 3) {
            throw new Error("Solo es posible habilitar la Fase 2 o la Fase 3 mediante este comando.");
        }

        // Comprobar que la fase anterior esté completada
        const prevPhase = targetPhase - 1;
        const prevSubmission = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ?",
            [process.id, prevPhase]
        );

        if (!prevSubmission) {
            throw new Error(`El aspirante aún no ha completado el formulario de la Fase ${prevPhase}. No es posible avanzar a la Fase ${targetPhase}.`);
        }

        // Comprobar que no haya completado ya la fase destino
        const existingSub = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ?",
            [process.id, targetPhase]
        );
        if (existingSub) {
            throw new Error(`El aspirante ya completó anteriormente la Fase ${targetPhase}.`);
        }

        const now = Date.now();

        // Actualizar proceso
        await db.run(
            `UPDATE recruitment_processes
             SET status = ?, current_phase = ?, updated_at = ?
             WHERE id = ?`,
            [`FASE_${targetPhase}_PENDIENTE`, targetPhase, now, process.id]
        );

        const applicantUser = await bot.client.users.fetch(process.applicant_id).catch(() => ({
            id: process.applicant_id,
            tag: process.applicant_tag || "Aspirante",
            username: process.applicant_tag || "Aspirante"
        }));

        // Notificar en el ticket con el botón de la nueva fase
        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        if (ticketChannel && ticketChannel.isTextBased()) {
            const readyEmbed = embeds.phaseReadyEmbed(process, targetPhase, applicantUser);
            const buttonRow = embeds.buildPhaseButton(targetPhase, process.id);

            await ticketChannel.send({
                content: `<@${process.applicant_id}> 🎖️ **Avance de Fase Autorizado**`,
                embeds: [readyEmbed],
                components: [buttonRow]
            });
        }

        return process;
    },

    /**
     * Cancela un proceso de reclutamiento
     */
    async cancelRecruitment(bot, processId, reason, actorMember) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        const now = Date.now();
        await db.run(
            `UPDATE recruitment_processes
             SET status = 'CANCELADO', closed_at = ?, closed_by = ?, close_reason = ?, updated_at = ?
             WHERE id = ?`,
            [now, actorMember.id, reason, now, process.id]
        );

        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        if (ticketChannel && ticketChannel.isTextBased()) {
            const cancelEmbed = new EmbedBuilder()
                .setColor(config.colors.danger)
                .setTitle("✖️ PROCESO DE RECLUTAMIENTO CANCELADO")
                .setDescription(
                    `El proceso de selección institucional para <@${process.applicant_id}> ha sido cancelado por la superioridad.\n\n` +
                    `**Motivo:** ${reason}\n` +
                    `**Autorizado por:** <@${actorMember.id}>`
                )
                .setThumbnail(config.shieldUrl)
                .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
                .setTimestamp();

            await ticketChannel.send({ embeds: [cancelEmbed] }).catch(() => null);
        }

        return process;
    },

    /**
     * Finaliza un proceso de reclutamiento (Aprobado o Rechazado)
     */
    async finalizeRecruitment(bot, processId, decision, reason, actorMember) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        const cleanDecision = decision.toUpperCase();
        if (!["APROBADO", "RECHAZADO"].includes(cleanDecision)) {
            throw new Error("El dictamen debe ser APROBADO o RECHAZADO.");
        }

        const now = Date.now();
        await db.run(
            `UPDATE recruitment_processes
             SET status = ?, closed_at = ?, closed_by = ?, close_reason = ?, updated_at = ?
             WHERE id = ?`,
            [cleanDecision, now, actorMember.id, reason, now, process.id]
        );

        // Si el aspirante fue APROBADO, otorgarle automáticamente el rol institucional de la facción
        let roleAssigned = false;
        if (cleanDecision === "APROBADO") {
            try {
                const guild = actorMember.guild;
                const member = await guild.members.fetch(process.applicant_id).catch(() => null);
                if (member) {
                    const coreConfig = require("../../../core/config");
                    const roleToAssign = coreConfig.roles?.ejercitoNacional || (coreConfig.roles?.verifiedRoleIds?.[0]);
                    if (roleToAssign) {
                        await member.roles.add(roleToAssign).catch(() => null);
                        roleAssigned = true;
                    }
                    if (Array.isArray(coreConfig.roles?.unverifiedRoleIds)) {
                        for (const unvId of coreConfig.roles.unverifiedRoleIds) {
                            if (member.roles.cache.has(unvId)) {
                                await member.roles.remove(unvId).catch(() => null);
                            }
                        }
                    }

                    // Registrar o activar perfil de soldado
                    await db.run(
                        `INSERT INTO soldier_profiles (user_id, rank, division, joined_at, medals, display_name, institutional_status)
                         VALUES (?, 'Soldado Regular', 'Ejército Nacional', ?, '[]', ?, 'ACTIVE')
                         ON CONFLICT(user_id) DO UPDATE SET institutional_status = 'ACTIVE'`,
                        [process.applicant_id, now, member.displayName || process.applicant_tag || "Soldado"]
                    ).catch(() => null);
                }
            } catch (err) {
                console.error("[recruitment] Error asignando rol al aspirante aprobado:", err.message);
            }
        }

        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        if (ticketChannel && ticketChannel.isTextBased()) {
            const isApproved = cleanDecision === "APROBADO";
            const finalEmbed = new EmbedBuilder()
                .setColor(isApproved ? config.colors.success : config.colors.danger)
                .setTitle(isApproved ? "🎖️ DICTAMEN FINAL: ASPIRANTE APROBADO" : "⛔ DICTAMEN FINAL: POSTULACIÓN RECHAZADA")
                .setDescription(
                    isApproved ?
                        `¡Felicitaciones <@${process.applicant_id}>! Has superado exitosamente las tres fases de selección militar y has sido **APROBADO** para ingresar al Ejército Nacional.${roleAssigned ? "\n\n*(Rol institucional asignado correctamente)*" : ""}\n\n` +
                        `**Observaciones / Asignación:** ${reason}\n` +
                        `**Evaluador:** <@${actorMember.id}>` :
                        `Estimado <@${process.applicant_id}>, tras la evaluación de tus formularios y entrevistas, tu solicitud de ingreso ha sido **RECHAZADA** en esta convocatoria.\n\n` +
                        `**Motivo institucional:** ${reason}\n` +
                        `**Evaluador:** <@${actorMember.id}>`
                )
                .setThumbnail(config.shieldUrl)
                .setFooter({ text: `Expediente #${process.id} • Ejército Nacional`, iconURL: config.shieldUrl })
                .setTimestamp();

            await ticketChannel.send({ embeds: [finalEmbed] }).catch(() => null);
        }

        return process;
    }
};
