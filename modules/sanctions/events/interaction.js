// modules/sanctions/events/interaction.js
"use strict";

const {
    ActionRowBuilder,
    ButtonBuilder,
    EmbedBuilder
} = require("discord.js");

const service = require("../service");
const embeds = require("../embeds");
const logSanction = require("../logs");
const coreConfig = require("../../../core/config");

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        const mod = bot.modules.sanctions;
        if (!mod) return;

        if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;

        const id = interaction.customId ?? "";
        if (
            !id.startsWith("san_") &&
            !id.startsWith("confirm_") &&
            !id.startsWith("do_")
        ) {
            return;
        }

        const { permissionMiddleware } = require("../../../core/permissions");
        const auth = await permissionMiddleware.guardInteraction(interaction, "sancionar");
        if (!auth.ok) return;

        try {
        if (id === "san_cancel") {
            return interaction.update({
                content: "Operación disciplinaria cancelada.",
                components: [],
                embeds: []
            });
        }

        if (id === "san_close") {
            return interaction.update({
                content: "Panel de gestión cerrado.",
                components: [],
                embeds: []
            });
        }

        if (id.startsWith("san_view_")) {
            const soldierId = id.split("_")[2];
            const warnings = await service.getWarnings(bot, soldierId);

            return interaction.reply({
                embeds: [embeds.warningsEmbed(`<@${soldierId}>`, warnings)],
                ephemeral: true
            });
        }

        if (id.startsWith("confirm_delete_last_")) {
            const soldierId = id.split("_")[3];

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`do_delete_last_${soldierId}`)
                    .setLabel("Confirmar Anulación")
                    .setStyle(4),
                new ButtonBuilder()
                    .setCustomId("san_cancel")
                    .setLabel("Cancelar")
                    .setStyle(2)
            );

            return interaction.reply({
                content: `¿Confirmas anular **la última advertencia** del soldado <@${soldierId}>? (El historial se conservará marcado como anulado).`,
                components: [row],
                ephemeral: true
            });
        }

        if (id.startsWith("do_delete_last_")) {
            await interaction.deferUpdate();
            const soldierId = id.split("_")[3];

            const remaining = await service.removeOneWarning(
                bot,
                soldierId,
                interaction.user.id,
                "Anulación administrativa de última advertencia",
                interaction.guild
            );

            await logSanction(
                bot,
                "anular_ultima_advertencia",
                interaction.user.id,
                soldierId,
                "Última advertencia anulada (historial preservado) y roles sincronizados"
            );

            if (remaining < 4) {
                await bot.db.run("DELETE FROM hours_blocked WHERE user_id = ? AND reason LIKE '%CORTE MARCIAL%'", [soldierId]);
            }

            return interaction.editReply({
                content: `✅ Última advertencia anulada (historial conservado). Advertencias activas de <@${soldierId}>: **${remaining}/4**`,
                components: []
            });
        }

        if (id.startsWith("confirm_reset_")) {
            const soldierId = id.split("_")[2];

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`do_reset_${soldierId}`)
                    .setLabel("Confirmar Anulación Total")
                    .setStyle(4),
                new ButtonBuilder()
                    .setCustomId("san_cancel")
                    .setLabel("Cancelar")
                    .setStyle(2)
            );

            return interaction.reply({
                content: `⚠️ ¿Confirmas **anular las advertencias activas** de <@${soldierId}>? (El historial previo se conservará como anulado en auditoría).`,
                components: [row],
                ephemeral: true
            });
        }

        if (id.startsWith("do_reset_")) {
            await interaction.deferUpdate();
            const soldierId = id.split("_")[2];

            await service.removeAllWarnings(
                bot,
                soldierId,
                interaction.user.id,
                "Anulación administrativa total de advertencias",
                interaction.guild
            );

            await bot.db.run("DELETE FROM hours_blocked WHERE user_id = ? AND reason LIKE '%CORTE MARCIAL%'", [soldierId]);

            await logSanction(
                bot,
                "anular_advertencias",
                interaction.user.id,
                soldierId,
                "Se anularon las advertencias activas conservando el historial disciplinario"
            );

            return interaction.editReply({
                content: `♻️ Las advertencias activas de <@${soldierId}> han sido anuladas (historial disciplinario preservado).`,
                components: []
            });
        }

        if (interaction.isStringSelectMenu() && id.startsWith("san_menu_")) {
            const soldierId = id.split("_")[2];
            const soldierTag = `<@${soldierId}>`;
            const value = interaction.values[0];

            if (value === "list") {
                const list = await service.getSanctionsList(bot);
                return interaction.reply({
                    embeds: [embeds.listEmbed(list)],
                    ephemeral: true
                });
            }

            if (value === "history") {
                const history = await service.getHistory(bot, soldierId);
                return interaction.reply({
                    embeds: [embeds.historyEmbed(soldierTag, history)],
                    ephemeral: true
                });
            }

            if (value === "logs") {
                const rows = await bot.db.all(
                    "SELECT * FROM sanction_logs ORDER BY log_id DESC LIMIT 10"
                );

                const embed = new EmbedBuilder()
                    .setColor(coreConfig.colors.log)
                    .setTitle("📘 AUDITORÍA DE SANCIONES MILITARES");
                coreConfig.applyInstitutionThumbnail(embed);

                if (!rows.length) {
                    embed.setDescription("No hay registros de auditoría disciplinaria.");
                } else {
                    embed.setDescription(
                        rows
                            .map(
                                l =>
                                    `• **${l.action}**\n` +
                                    `👮 Mando: <@${l.general_id}>\n` +
                                    `🎯 Objetivo: ${l.target_soldier_id ? `<@${l.target_soldier_id}>` : "N/A"}\n` +
                                    `📝 ${l.detail}\n` +
                                    `📅 <t:${Math.floor(l.timestamp / 1000)}:R>`
                            )
                            .join("\n\n")
                    );
                }

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }
        }
        } catch (err) {
            console.error("[sanctions interaction] Error:", err);
            const msg = "<:forbidden:1568246186702274733> Ocurrió un error procesando la interacción disciplinaria.";
            if (interaction.deferred && !interaction.replied) {
                await interaction.editReply({ content: msg, components: [] }).catch(() => null);
            } else if (!interaction.replied) {
                await interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
