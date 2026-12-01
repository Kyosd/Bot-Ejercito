"use strict";

const service = require("../service");

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        try {
            if (interaction.isButton() && interaction.customId === "VERIFY_OPEN") {
                return service.openModal(interaction, bot);
            }
            if (interaction.isModalSubmit() && interaction.customId === "VERIFY_MODAL") {
                return service.submitRequest(bot, interaction);
            }
            if (interaction.isButton() && interaction.customId === "VERIFY_APPROVE") {
                return service.handleDecision(bot, interaction, true);
            }
            if (interaction.isButton() && interaction.customId === "VERIFY_DENY") {
                return service.openDenyModal(bot, interaction);
            }
            if (interaction.isModalSubmit() && interaction.customId?.startsWith("VERIFY_DENY_MODAL_")) {
                return service.submitDeny(bot, interaction);
            }
        } catch (err) {
            console.error("[verify] Error de interacción:", err);
            const errMsg = `<:forbidden:1568246186702274733> Error en el sistema de verificación: ${err.message || "Error inesperado."}`;
            if (interaction.deferred || interaction.replied) {
                await interaction.followUp({
                    content: errMsg,
                    ephemeral: true
                }).catch(() => null);
            } else {
                await interaction.reply({
                    content: errMsg,
                    ephemeral: true
                }).catch(() => null);
            }
        }
    }
};
