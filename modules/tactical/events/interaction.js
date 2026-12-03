"use strict";

const { EmbedBuilder } = require("discord.js");
const { permissionMiddleware } = require("../../../core/permissions");

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        if (!interaction.isButton()) return;
        if (interaction.customId !== "TACTICAL_DEPLOY") return;

        const auth = await permissionMiddleware.guardInteraction(interaction, "tactical_deploy");
        if (!auth.ok) return;

        await interaction.deferReply({ ephemeral: true });

        try {
            const alertChannelId = process.env.TACTICAL_ALERT_CHANNEL_ID;
            if (!alertChannelId) {
                return interaction.editReply({
                    content: "❌ Canal de despliegue (`TACTICAL_ALERT_CHANNEL_ID`) no configurado."
                });
            }

            const roleId = process.env.TACTICAL_ROLE_ID;
            const channel = await bot.client.channels.fetch(alertChannelId).catch(() => null);

            if (!channel || !channel.isTextBased()) {
                return interaction.editReply({
                    content: "❌ Canal de despliegue no encontrado o no es un canal de texto."
                });
            }

            const embed = new EmbedBuilder()
                .setColor("#ff0000")
                .setTitle("🚨 ALERTA TÁCTICA DE DESPLIEGUE")
                .setDescription(
                    `**Convocatoria inmediata emitida por:** <@${interaction.user.id}>\n` +
                    "Todo el personal disponible debe presentarse conforme a las instrucciones del Alto Mando."
                )
                .setFooter({ text: "Estado Mayor • Ejército Nacional" })
                .setTimestamp();

            await channel.send({
                content: roleId ? `<@&${roleId}>` : undefined,
                embeds: [embed]
            });

            return interaction.editReply({
                content: "<a:check:1563959567191244892> Convocatoria emitida exitosamente."
            });
        } catch (error) {
            console.error("[tactical]", error);
            if (interaction.deferred && !interaction.replied) {
                await interaction.editReply({
                    content: "<:forbidden:1568246186702274733> Ocurrió un error al emitir la convocatoria."
                }).catch(() => null);
            } else if (!interaction.replied) {
                await interaction.reply({
                    content: "<:forbidden:1568246186702274733> Ocurrió un error al emitir la convocatoria.",
                    ephemeral: true
                }).catch(() => null);
            }
        }
    }
};
