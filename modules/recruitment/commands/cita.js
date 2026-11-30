// modules/recruitment/commands/cita.js
"use strict";

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const embeds = require("../embeds");
const appointmentService = require("../services/appointmentService");
const { permissionManager } = require("../../../core/permissions");
const coreConfig = require("../../../core/config");
const config = require("../config");

async function checkInstructorAuth(member) {
    if (!member) return false;
    if (coreConfig.isGeneral(member)) return true;
    try {
        const authManage = await permissionManager.canExecute(member, "recruitment_appointment_manage");
        if (authManage.ok) return true;
        const authCita = await permissionManager.canExecute(member, "cita");
        if (authCita.ok) return true;
        const authRecruit = await permissionManager.canExecute(member, "reclutamiento");
        if (authRecruit.ok) return true;
    } catch (_) {}
    if (Array.isArray(config.instructorRoles) && config.instructorRoles.length > 0) {
        const roleIds = member.roles?.cache
            ? Array.from(member.roles.cache.keys())
            : (Array.isArray(member.roles) ? member.roles : []);
        if (config.instructorRoles.some(r => roleIds.includes(r))) return true;
    }
    return false;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("cita")
        .setDescription("Gestión y consulta de citas institucionales de instrucción militar")
        .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages)
        // 1. CONSULTAR
        .addSubcommand(sub =>
            sub
                .setName("consultar")
                .setDescription("Consulta las citas de instrucción programadas de un aspirante")
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante a consultar (por defecto tú mismo)")
                        .setRequired(false)
                )
        )
        // 2. LISTAR
        .addSubcommand(sub =>
            sub
                .setName("listar")
                .setDescription("Muestra la agenda general de citas de reclutamiento (Instructores/Mando)")
                .addStringOption(opt =>
                    opt.setName("estado")
                        .setDescription("Filtrar por estado de cita")
                        .setRequired(false)
                        .addChoices(
                            { name: "Citas Asignadas / Activas", value: "CITA_ASIGNADA" },
                            { name: "Citas Aplazadas", value: "CITA_APLAZADA" },
                            { name: "Citas Realizadas", value: "CITA_REALIZADA" },
                            { name: "Citas Canceladas", value: "CITA_CANCELADA" },
                            { name: "Todas las citas", value: "TODAS" }
                        )
                )
        )
        // 3. AGENDAR
        .addSubcommand(sub =>
            sub
                .setName("agendar")
                .setDescription("Asigna y programa manualmente una cita para una solicitud de fase")
                .addIntegerOption(opt =>
                    opt.setName("solicitud_id")
                        .setDescription("Número de ID de la solicitud de fase (ej: 1, 2, 5...)")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("fecha")
                        .setDescription("Fecha de la cita (DD/MM/AAAA)")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("hora")
                        .setDescription("Hora de la cita (ej: 20:00 UTC)")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("instructor")
                        .setDescription("Nombre o rango del instructor responsable")
                        .setRequired(false)
                )
                .addStringOption(opt =>
                    opt.setName("lugar")
                        .setDescription("Lugar de encuentro (ej: Canal de Voz #1 / Base)")
                        .setRequired(false)
                )
                .addStringOption(opt =>
                    opt.setName("observaciones")
                        .setDescription("Observaciones o instrucciones para el aspirante")
                        .setRequired(false)
                )
        )
        // 4. CONCLUIR
        .addSubcommand(sub =>
            sub
                .setName("concluir")
                .setDescription("Marca una cita como REALIZADA y evaluada exitosamente")
                .addIntegerOption(opt =>
                    opt.setName("solicitud_id")
                        .setDescription("ID de la solicitud de fase")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("observaciones")
                        .setDescription("Observaciones finales de la evaluación")
                        .setRequired(false)
                )
        )
        // 5. CANCELAR
        .addSubcommand(sub =>
            sub
                .setName("cancelar")
                .setDescription("Cancela una cita agendada para permitir su reprogramación")
                .addIntegerOption(opt =>
                    opt.setName("solicitud_id")
                        .setDescription("ID de la solicitud de fase")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("motivo")
                        .setDescription("Causa o justificación de la cancelación")
                        .setRequired(true)
                )
        ),

    async execute(bot, interaction) {
        const subcmd = interaction.options.getSubcommand();
        const db = bot.db;

        try {
            // ========================================================
            // 1. SUBCOMANDO: CONSULTAR
            // ========================================================
            if (subcmd === "consultar") {
                await interaction.deferReply({ ephemeral: false });

                const targetUser = interaction.options.getUser("aspirante") || interaction.user;

                const appointments = await db.all(
                    `SELECT * FROM recruitment_appointments
                     WHERE applicant_id = ?
                     ORDER BY id DESC`,
                    [targetUser.id]
                );

                const embed = embeds.appointmentConsultEmbed(appointments, targetUser);
                return await interaction.editReply({ embeds: [embed] });
            }

            // ========================================================
            // 2. SUBCOMANDO: LISTAR (INSTRUCTORES/MANDO)
            // ========================================================
            if (subcmd === "listar") {
                await interaction.deferReply({ ephemeral: true });

                const isAuth = await checkInstructorAuth(interaction.member);
                if (!isAuth) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> Solo los instructores o el Alto Mando militar pueden consultar la agenda general de citas."
                    });
                }

                const filter = interaction.options.getString("estado") || "CITA_ASIGNADA";
                let appointments = [];

                if (filter === "TODAS") {
                    appointments = await db.all("SELECT * FROM recruitment_appointments ORDER BY id DESC LIMIT 25");
                } else {
                    appointments = await db.all(
                        "SELECT * FROM recruitment_appointments WHERE status = ? ORDER BY id DESC LIMIT 25",
                        [filter]
                    );
                }

                const embed = new EmbedBuilder()
                    .setColor(config.colors.primary)
                    .setTitle(`📋 AGENDA DE CITAS MILITARES — FILTRO: ${filter.replace(/_/g, " ")}`)
                    .setDescription(`Mostrando las últimas ${appointments.length} citas registradas en el sistema.`)
                    .setThumbnail(config.shieldUrl)
                    .setTimestamp();

                if (appointments.length === 0) {
                    embed.addFields({ name: "ℹ️ Sin Registros", value: `No se encontraron citas con el estado \`${filter}\`.`, inline: false });
                } else {
                    appointments.forEach(a => {
                        embed.addFields({
                            name: `📌 Cita #${a.id} — Fase ${a.phase} [${a.status.replace(/_/g, " ")}]`,
                            value: `• **Aspirante:** <@${a.applicant_id}>\n• **Fecha/Hora:** ${a.appointment_date} a las ${a.appointment_time}\n• **Instructor:** <@${a.instructor_id}> (${a.instructor_name})\n• **Lugar:** ${a.location || "Base Militar"}`,
                            inline: false
                        });
                    });
                }

                return await interaction.editReply({ embeds: [embed] });
            }

            // ========================================================
            // 3. SUBCOMANDO: AGENDAR
            // ========================================================
            if (subcmd === "agendar") {
                await interaction.deferReply({ ephemeral: true });

                const isAuth = await checkInstructorAuth(interaction.member);
                if (!isAuth) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No tienes autorización de Instructor militar para agendar citas."
                    });
                }

                const submissionId = interaction.options.getInteger("solicitud_id");
                const date = interaction.options.getString("fecha");
                const time = interaction.options.getString("hora");
                const instructorName = interaction.options.getString("instructor") || interaction.member.displayName || interaction.user.username;
                const location = interaction.options.getString("lugar") || "Base Militar";
                const observations = interaction.options.getString("observaciones") || "";

                const appt = await appointmentService.assignAppointment(bot, submissionId, {
                    date,
                    time,
                    instructorName,
                    location,
                    observations
                }, interaction.member);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Cita **#${appt.id}** agendada exitosamente para la solicitud **#${submissionId}** el día **${date}** a las **${time}**.\nEl aspirante y el canal de gestión de citas han sido actualizados.`
                });
            }

            // ========================================================
            // 4. SUBCOMANDO: CONCLUIR
            // ========================================================
            if (subcmd === "concluir") {
                await interaction.deferReply({ ephemeral: true });

                const isAuth = await checkInstructorAuth(interaction.member);
                if (!isAuth) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No tienes autorización de Instructor militar para concluir citas."
                    });
                }

                const submissionId = interaction.options.getInteger("solicitud_id");
                const observations = interaction.options.getString("observaciones") || "Cita de instrucción realizada con éxito.";

                await appointmentService.completeAppointment(bot, submissionId, { observations }, interaction.member);

                return await interaction.editReply({
                    content: `<:check:1563959567191244892> Cita de la solicitud **#${submissionId}** marcada como **REALIZADA** satisfactoriamente.`
                });
            }

            // ========================================================
            // 5. SUBCOMANDO: CANCELAR
            // ========================================================
            if (subcmd === "cancelar") {
                await interaction.deferReply({ ephemeral: true });

                const isAuth = await checkInstructorAuth(interaction.member);
                if (!isAuth) {
                    return await interaction.editReply({
                        content: "<:forbidden:1568246186702274733> No tienes autorización de Instructor militar para cancelar citas."
                    });
                }

                const submissionId = interaction.options.getInteger("solicitud_id");
                const reason = interaction.options.getString("motivo");

                await appointmentService.cancelAppointment(bot, submissionId, { reason }, interaction.member);

                return await interaction.editReply({
                    content: `✖️ Cita de la solicitud **#${submissionId}** cancelada correctamente. La solicitud quedó disponible para reasignación.`
                });
            }
        } catch (err) {
            console.error("[cita command error]:", err);
            const msg = `<:forbidden:1568246186702274733> ${err.message || "Error procesando el comando de citas."}`;
            if (interaction.deferred) {
                await interaction.editReply({ content: msg }).catch(() => null);
            } else {
                await interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
