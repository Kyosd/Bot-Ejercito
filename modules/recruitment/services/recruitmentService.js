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
     * Recupera las respuestas del formulario inicial de apertura del ticket (Fase 1)
     */
    async getTicketFormAnswers(db, ticketId) {
        if (!db || !ticketId) return [];
        const rows = await db.all(
            "SELECT field_id, field_label, response_value FROM ticket_responses WHERE ticket_id = ? ORDER BY id ASC",
            [ticketId]
        ).catch(() => []);

        return (rows || []).map((r, idx) => ({
            field_id: String(r.field_id || `ticket_field_${idx + 1}`),
            label: r.field_label || `Pregunta ${idx + 1}`,
            value: r.response_value || "Sin respuesta"
        }));
    },

    /**
     * Inicia un proceso de reclutamiento vinculando automáticamente el formulario del ticket como Fase 1.
     */
    async startRecruitment(bot, channel, applicantUser, actorMember, options = {}) {
        const db = bot.db;
        const { silent = false } = options;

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

        const ticketId = ticketRow ? Number(ticketRow.id) : 0;
        const now = Date.now();
        const ticketAnswers = await this.getTicketFormAnswers(db, ticketId);

        // 3. Crear el registro ya con Fase 1 completada (formulario inicial del ticket)
        await db.run(
            `INSERT INTO recruitment_processes (
                ticket_id, channel_id, applicant_id, applicant_tag,
                status, current_phase, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'FASE_1_COMPLETADA', 1, ?, ?, ?)`,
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

        // 4. Registrar Fase 1 automáticamente con los datos del ticket
        const phase1Payload = ticketAnswers.length > 0
            ? ticketAnswers
            : [{ field_id: "ticket_entry", label: "Fase 1 (Ticket)", value: "Formulario inicial registrado en la apertura del ticket." }];

        await db.run(
            `INSERT INTO recruitment_phase_submissions (
                process_id, applicant_id, phase, answers_json, submitted_at, status
            ) VALUES (?, ?, 1, ?, ?, 'COMPLETADA')`,
            [process.id, applicantUser.id, JSON.stringify(phase1Payload), now]
        ).catch(() => null);

        // 5. Publicar mensaje informativo en el ticket (sin volver a pedir formulario)
        if (!silent && channel && typeof channel.send === "function") {
            const welcomeEmbed = embeds.processStartedEmbed(process, applicantUser, ticketAnswers);
            await channel.send({
                content: `<@${applicantUser.id}> 🪖 **Expediente de Reclutamiento Iniciado (Fase 1 Validada desde Ticket)**`,
                embeds: [welcomeEmbed]
            }).catch(() => null);
        }

        return process;
    },

    /**
     * Mantiene compatibilidad si algún botón antiguo de formulario sigue abierto en tickets viejos
     */
    async submitPhaseForm(bot, processId, phase, answers, user) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        if (process.applicant_id !== user.id) {
            throw new Error("Solo el aspirante asignado a este expediente puede completar los formularios.");
        }

        const existingSub = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ?",
            [process.id, phase]
        );
        if (existingSub) {
            throw new Error(`Ya se registró anteriormente la Fase ${phase}.`);
        }

        const now = Date.now();
        await db.run(
            `INSERT INTO recruitment_phase_submissions (
                process_id, applicant_id, phase, answers_json, submitted_at, status
            ) VALUES (?, ?, ?, ?, ?, 'PENDIENTE_ASIGNACION')`,
            [process.id, user.id, phase, JSON.stringify(answers), now]
        );

        const newSubmission = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = ? ORDER BY id DESC LIMIT 1",
            [process.id, phase]
        );

        await db.run(
            `UPDATE recruitment_processes SET status = ?, updated_at = ? WHERE id = ?`,
            [`FASE_${phase}_COMPLETADA`, now, process.id]
        );

        try {
            await appointmentService.publishAppointmentRequest(bot, newSubmission.id);
        } catch (err) {
            console.error(`[recruitment] Error publicando solicitud de cita #${newSubmission.id}:`, err);
        }

        return newSubmission;
    },

    /**
     * Avanza a Fase 2 (anuncio oficial) o Fase 3 (anuncio oficial + generación automática de cita).
     */
    async enableNextPhase(bot, processId, targetPhase, actorMember) {
        const db = bot.db;
        const process = await this.getProcessById(db, processId);
        if (!process) throw new Error("Proceso de reclutamiento no encontrado.");

        if (["APROBADO", "RECHAZADO", "CANCELADO"].includes(process.status)) {
            throw new Error(`El proceso #${processId} se encuentra cerrado con estado ${process.status}.`);
        }

        if (targetPhase < 2 || targetPhase > 3) {
            throw new Error("Solo es posible avanzar a la Fase 2 o a la Fase 3 mediante este comando.");
        }

        const currentPhase = Number(process.current_phase || 1);
        if (currentPhase >= targetPhase) {
            throw new Error(`El expediente #${process.id} ya se encuentra en la **Fase ${currentPhase}**.`);
        }

        const now = Date.now();
        const applicantUser = await bot.client.users.fetch(process.applicant_id).catch(() => ({
            id: process.applicant_id,
            tag: process.applicant_tag || "Aspirante",
            username: process.applicant_tag || "Aspirante"
        }));

        const ticketChannel = bot.client.channels.cache.get(process.channel_id) ||
            await bot.client.channels.fetch(process.channel_id).catch(() => null);

        // ============================================================
        // FASE 2: Solo anuncia satisfactoriamente el paso a Fase 2
        // ============================================================
        if (targetPhase === 2) {
            await db.run(
                `UPDATE recruitment_processes
                 SET status = 'FASE_2_COMPLETADA', current_phase = 2, updated_at = ?
                 WHERE id = ?`,
                [now, process.id]
            );

            const existingSub2 = await db.get(
                "SELECT id FROM recruitment_phase_submissions WHERE process_id = ? AND phase = 2",
                [process.id]
            );
            if (!existingSub2) {
                await db.run(
                    `INSERT INTO recruitment_phase_submissions (
                        process_id, applicant_id, phase, answers_json, submitted_at, status
                    ) VALUES (?, ?, 2, ?, ?, 'APROBADA')`,
                    [
                        process.id,
                        process.applicant_id,
                        JSON.stringify([{ field_id: "phase_2", label: "Fase 2", value: `Avance autorizado por ${actorMember.user?.tag || actorMember.id}` }]),
                        now
                    ]
                );
            }

            if (ticketChannel && ticketChannel.isTextBased()) {
                const phase2Embed = embeds.phaseReadyEmbed(process, 2, applicantUser, actorMember);
                await ticketChannel.send({
                    content: `<@${process.applicant_id}> 🎖️ **¡Has pasado satisfactoriamente a la Fase 2 de reclutamiento!**`,
                    embeds: [phase2Embed]
                }).catch(() => null);
            }

            return { process: await this.getProcessById(db, process.id), submission: null };
        }

        // ============================================================
        // FASE 3: Anuncia paso a Fase 3 y genera la solicitud de cita
        // ============================================================
        await db.run(
            `UPDATE recruitment_processes
             SET status = 'FASES_COMPLETADAS', current_phase = 3, updated_at = ?
             WHERE id = ?`,
            [now, process.id]
        );

        // Recuperar formulario inicial de Fase 1 (ticket) para mostrarlo en la ficha de citas
        let phase1Answers = await this.getTicketFormAnswers(db, process.ticket_id);
        if (!phase1Answers.length) {
            const p1Sub = await db.get(
                "SELECT answers_json FROM recruitment_phase_submissions WHERE process_id = ? AND phase = 1 ORDER BY id DESC LIMIT 1",
                [process.id]
            );
            if (p1Sub?.answers_json) {
                try { phase1Answers = JSON.parse(p1Sub.answers_json); } catch (_) {}
            }
        }
        if (!phase1Answers.length) {
            phase1Answers = [
                { field_id: "phase_3_auto", label: "Fase 3 — Cita", value: `Pase a Fase 3 y solicitud de cita autorizada por ${actorMember.user?.tag || actorMember.id}` }
            ];
        }

        let submission3 = await db.get(
            "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = 3 ORDER BY id DESC LIMIT 1",
            [process.id]
        );

        if (!submission3) {
            await db.run(
                `INSERT INTO recruitment_phase_submissions (
                    process_id, applicant_id, phase, answers_json, submitted_at, status
                ) VALUES (?, ?, 3, ?, ?, 'PENDIENTE_ASIGNACION')`,
                [process.id, process.applicant_id, JSON.stringify(phase1Answers), now]
            );
            submission3 = await db.get(
                "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? AND phase = 3 ORDER BY id DESC LIMIT 1",
                [process.id]
            );
        }

        if (ticketChannel && ticketChannel.isTextBased()) {
            const phase3Embed = embeds.phaseReadyEmbed(process, 3, applicantUser, actorMember, submission3?.id);
            await ticketChannel.send({
                content: `<@${process.applicant_id}> 🎖️ **¡Has pasado satisfactoriamente a la Fase 3!** Se ha generado tu solicitud para agendar cita.`,
                embeds: [phase3Embed]
            }).catch(() => null);
        }

        if (submission3) {
            try {
                await appointmentService.publishAppointmentRequest(bot, submission3.id);
            } catch (err) {
                console.error(`[recruitment] Error publicando solicitud de cita #${submission3.id}:`, err);
            }
        }

        return { process: await this.getProcessById(db, process.id), submission: submission3 };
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
                        `Estimado <@${process.applicant_id}>, tras la evaluación de tus antecedentes y cita, tu solicitud de ingreso ha sido **RECHAZADA** en esta convocatoria.\n\n` +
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
