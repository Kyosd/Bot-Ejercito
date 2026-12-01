// modules/recruitment/commands/reclutamiento.js
"use strict";

const { SlashCommandBuilder, ChannelType } = require("discord.js");
const recruitmentService = require("../services/recruitmentService");
const embeds = require("../embeds");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("reclutamiento")
        .setDescription("Gestión integral de procesos de reclutamiento institucional")
        // 1. INICIAR PROCESO (Registra el ticket y toma el formulario inicial como Fase 1)
        .addSubcommand(sub =>
            sub
                .setName("iniciar")
                .setDescription("Vincula el ticket actual (Fase 1 ya respondida al abrir ticket) sin pedir otro formulario")
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante del proceso (opcional si estás en su ticket)")
                        .setRequired(false)
                )
                .addChannelOption(opt =>
                    opt.setName("canal")
                        .setDescription("Canal del ticket de reclutamiento (por defecto el canal actual)")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(false)
                )
        )
        // 2. AVANZAR FASE
        .addSubcommand(sub =>
            sub
                .setName("fase")
                .setDescription("Anuncia el pase a Fase 2 o a Fase 3 (y genera la solicitud de cita en Fase 3)")
                .addIntegerOption(opt =>
                    opt.setName("fase")
                        .setDescription("Fase a la que avanza el aspirante")
                        .setRequired(true)
                        .addChoices(
                            { name: "Fase 2: Anunciar pase satisfactorio a Fase 2", value: 2 },
                            { name: "Fase 3: Anunciar pase a Fase 3 y generar cita", value: 3 }
                        )
                )
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante que avanza de fase (opcional si estás en su ticket)")
                        .setRequired(false)
                )
        )
        // 3. CONSULTAR ESTADO
        .addSubcommand(sub =>
            sub
                .setName("estado")
                .setDescription("Consulta el expediente y estado general de un aspirante")
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante a consultar (por defecto tú mismo o el del ticket)")
                        .setRequired(false)
                )
        )
        // 4. CANCELAR PROCESO
        .addSubcommand(sub =>
            sub
                .setName("cancelar")
                .setDescription("Cancela el proceso de reclutamiento activo con un motivo")
                .addStringOption(opt =>
                    opt.setName("motivo")
                        .setDescription("Causa o justificación de la cancelación")
                        .setRequired(true)
                        .setMaxLength(300)
                )
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante cuyo proceso será cancelado (opcional si estás en su ticket)")
                        .setRequired(false)
                )
        )
        // 5. FINALIZAR PROCESO
        .addSubcommand(sub =>
            sub
                .setName("finalizar")
                .setDescription("Emite el dictamen final del proceso (Aprobado o Rechazado)")
                .addStringOption(opt =>
                    opt.setName("dictamen")
                        .setDescription("Resolución oficial")
                        .setRequired(true)
                        .addChoices(
                            { name: "Aprobar Aspirante (Ingreso a la facción)", value: "APROBADO" },
                            { name: "Rechazar Postulación", value: "RECHAZADO" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("motivo")
                        .setDescription("Observaciones, asignación de rango o motivo del rechazo")
                        .setRequired(true)
                        .setMaxLength(300)
                )
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante evaluado (opcional si estás en su ticket)")
                        .setRequired(false)
                )
        )
        // 6. VINCULAR CANAL DE CITAS
        .addSubcommand(sub =>
            sub
                .setName("canal-citas")
                .setDescription("Configura el canal oficial de recepción y gestión de citas de instrucción")
                .addChannelOption(opt =>
                    opt.setName("canal")
                        .setDescription("Canal de texto oficial de citas")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)
                )
        ),

    async execute(bot, interaction) {
        const subcmd = interaction.options.getSubcommand();
        const db = bot.db;

        try {
            // ========================================================
            // 1. SUBCOMANDO: INICIAR
            // ========================================================
            if (subcmd === "iniciar") {
                await interaction.deferReply({ ephemeral: true });

                const targetChannel = interaction.options.getChannel("canal") || interaction.channel;

                if (!targetChannel.isTextBased()) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> El canal seleccionado no es un canal de texto válido."
                    });
                }

                let applicant = interaction.options.getUser("aspirante");
                // Si no se proporcionó aspirante, intentar detectarlo del ticket actual
                if (!applicant) {
                    const ticketRow = await db.get(
                        "SELECT * FROM tickets WHERE channel_id = ? ORDER BY id DESC LIMIT 1",
                        [targetChannel.id]
                    );
                    if (ticketRow?.user_id) {
                        applicant = await bot.client.users.fetch(ticketRow.user_id).catch(() => null);
                    }
                }

                if (!applicant) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> Debes especificar el usuario aspirante mediante el parámetro `aspirante`."
                    });
                }

                const process = await recruitmentService.startRecruitment(
                    bot,
                    targetChannel,
                    applicant,
                    interaction.member
                );

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Proceso de reclutamiento **#${process.id}** iniciado con éxito para <@${applicant.id}> en <#${targetChannel.id}>.`
                });
            }

            // ========================================================
            // 2. SUBCOMANDO: FASE (ANUNCIAR FASE 2 O FASE 3 + CITA)
            // ========================================================
            if (subcmd === "fase") {
                await interaction.deferReply({ ephemeral: true });

                const targetPhase = interaction.options.getInteger("fase");
                const applicantOpt = interaction.options.getUser("aspirante");

                let process = null;
                if (applicantOpt) {
                    process = await recruitmentService.getActiveProcessByApplicant(db, applicantOpt.id);
                } else {
                    process = await recruitmentService.getProcessByTicketChannel(db, interaction.channelId);
                }

                // Si todavía no habían ejecutado /reclutamiento iniciar, tomar el ticket automáticamente como Fase 1
                if (!process) {
                    let ticketChannel = interaction.channel;
                    let ticketRow = await db.get(
                        "SELECT * FROM tickets WHERE channel_id = ? ORDER BY id DESC LIMIT 1",
                        [interaction.channelId]
                    );

                    if (!ticketRow && applicantOpt) {
                        ticketRow = await db.get(
                            "SELECT * FROM tickets WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1",
                            [applicantOpt.id]
                        );
                        if (ticketRow?.channel_id) {
                            const fetchedCh = bot.client.channels.cache.get(ticketRow.channel_id) ||
                                await bot.client.channels.fetch(ticketRow.channel_id).catch(() => null);
                            if (fetchedCh) ticketChannel = fetchedCh;
                        }
                    }

                    let applicant = applicantOpt;
                    if (!applicant && ticketRow?.user_id) {
                        applicant = await bot.client.users.fetch(ticketRow.user_id).catch(() => null);
                    }

                    if (!applicant) {
                        return await interaction.editReply({
                            content: "<:forbidden:1568246186702274733> No se encontró un expediente activo ni un ticket válido aquí. Indica el `aspirante` o ejecuta el comando dentro de su ticket."
                        });
                    }

                    process = await recruitmentService.startRecruitment(
                        bot,
                        ticketChannel,
                        applicant,
                        interaction.member,
                        { silent: true }
                    );
                }

                const result = await recruitmentService.enableNextPhase(bot, process.id, targetPhase, interaction.member);

                if (targetPhase === 2) {
                    return await interaction.editReply({
                        content: `<:check:1563959567191244892> Se ha anunciado satisfactoriamente en el ticket que <@${process.applicant_id}> pasó a la **Fase 2** (Expediente **#${process.id}**).`
                    });
                }

                const solText = result?.submission?.id ? ` (Solicitud de cita **#${result.submission.id}**)` : "";
                return await interaction.editReply({
                    content:
                        `<:check:1563959567191244892> Se anunció el pase de <@${process.applicant_id}> a la **Fase 3**${solText} y se envió al canal de citas para agendar.\n` +
                        (result?.submission?.id ? `Puedes agendar desde el botón en \`gestion-de-citas\` o usando \`/cita agendar solicitud_id:${result.submission.id}\`.` : "")
                });
            }

            // ========================================================
            // 3. SUBCOMANDO: ESTADO
            // ========================================================
            if (subcmd === "estado") {
                await interaction.deferReply({ ephemeral: false });

                const applicantOpt = interaction.options.getUser("aspirante");
                let applicantId = applicantOpt?.id;

                let process = null;
                if (applicantId) {
                    process = await recruitmentService.getActiveProcessByApplicant(db, applicantId) ||
                        await db.get("SELECT * FROM recruitment_processes WHERE applicant_id = ? ORDER BY id DESC LIMIT 1", [applicantId]);
                } else {
                    process = await recruitmentService.getProcessByTicketChannel(db, interaction.channelId) ||
                        await recruitmentService.getActiveProcessByApplicant(db, interaction.user.id);
                }

                if (!process) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No se encontraron registros de reclutamiento para el usuario indicado."
                    });
                }

                const submissions = await db.all(
                    "SELECT * FROM recruitment_phase_submissions WHERE process_id = ? ORDER BY phase ASC",
                    [process.id]
                );

                const appointments = await db.all(
                    "SELECT * FROM recruitment_appointments WHERE process_id = ? ORDER BY id ASC",
                    [process.id]
                );

                const statusEmbed = embeds.applicantStatusEmbed(process, submissions, appointments);
                return await interaction.editReply({ embeds: [statusEmbed] });
            }

            // ========================================================
            // 4. SUBCOMANDO: CANCELAR
            // ========================================================
            if (subcmd === "cancelar") {
                await interaction.deferReply({ ephemeral: true });

                const reason = interaction.options.getString("motivo");
                const applicantOpt = interaction.options.getUser("aspirante");

                let process = null;
                if (applicantOpt) {
                    process = await recruitmentService.getActiveProcessByApplicant(db, applicantOpt.id);
                } else {
                    process = await recruitmentService.getProcessByTicketChannel(db, interaction.channelId);
                }

                if (!process) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No se encontró ningún proceso de reclutamiento activo para cancelar."
                    });
                }

                await recruitmentService.cancelRecruitment(bot, process.id, reason, interaction.member);

                return await interaction.editReply({
                    content: `✖️ Proceso de reclutamiento **#${process.id}** de <@${process.applicant_id}> cancelado correctamente.`
                });
            }

            // ========================================================
            // 5. SUBCOMANDO: FINALIZAR
            // ========================================================
            if (subcmd === "finalizar") {
                await interaction.deferReply({ ephemeral: true });

                const decision = interaction.options.getString("dictamen");
                const reason = interaction.options.getString("motivo");
                const applicantOpt = interaction.options.getUser("aspirante");

                let process = null;
                if (applicantOpt) {
                    process = await recruitmentService.getActiveProcessByApplicant(db, applicantOpt.id);
                } else {
                    process = await recruitmentService.getProcessByTicketChannel(db, interaction.channelId);
                }

                if (!process) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No se encontró ningún proceso de reclutamiento activo para dictaminar."
                    });
                }

                await recruitmentService.finalizeRecruitment(bot, process.id, decision, reason, interaction.member);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Dictamen **${decision}** registrado formalmente para el expediente **#${process.id}** (<@${process.applicant_id}>).`
                });
            }

            // ========================================================
            // 6. SUBCOMANDO: CANAL-CITAS
            // ========================================================
            if (subcmd === "canal-citas") {
                await interaction.deferReply({ ephemeral: true });
                const channel = interaction.options.getChannel("canal");
                const appointmentService = require("../services/appointmentService");
                await appointmentService.setAppointmentChannel(bot, channel.id);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Canal de gestión de citas configurado exitosamente en <#${channel.id}>.\nTodas las solicitudes de fases completadas se publicarán allí automáticamente.`
                });
            }
        } catch (err) {
            console.error("[recruitment command error]:", err);
            const msg = `<:forbidden:1568246186702274733> ${err.message || "Error procesando el comando de reclutamiento."}`;
            if (interaction.deferred) {
                await interaction.editReply({ content: msg }).catch(() => null);
            } else {
                await interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
