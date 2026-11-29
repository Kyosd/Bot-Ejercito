// modules/recruitment/commands/cita.js
"use strict";

const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const embeds = require("../embeds");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("cita")
        .setDescription("Gestión y consulta de citas institucionales de reclutamiento")
        .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages)
        .addSubcommand(sub =>
            sub
                .setName("consultar")
                .setDescription("Consulta las citas de instrucción programadas de un aspirante")
                .addUserOption(opt =>
                    opt.setName("aspirante")
                        .setDescription("Aspirante a consultar (por defecto tú mismo)")
                        .setRequired(false)
                )
        ),

    async execute(bot, interaction) {
        const subcmd = interaction.options.getSubcommand();
        const db = bot.db;

        try {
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
        } catch (err) {
            console.error("[cita command error]:", err);
            const msg = `<:forbidden:1568246186702274733> ${err.message || "Error consultando citas."}`;
            if (interaction.deferred) {
                await interaction.editReply({ content: msg }).catch(() => null);
            } else {
                await interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
