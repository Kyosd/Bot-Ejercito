"use strict";

const { permissionMiddleware } = require("../core/permissions");

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        // Manejo de autocompletado para slash commands
        if (interaction.isAutocomplete()) {
            const command = bot.client.commands?.get(interaction.commandName);
            if (command && typeof command.autocomplete === "function") {
                try {
                    await command.autocomplete(bot, interaction);
                } catch (err) {
                    console.error(`[autocomplete] Error en ${interaction.commandName}:`, err);
                }
            }
            return;
        }

        // Solo manejamos slash commands globales
        if (!interaction.isChatInputCommand()) return;

        const command = bot.client.commands.get(interaction.commandName);
        if (!command) return;

        try {
            // Validación y ejecución centralizada a través del middleware de permisos
            await permissionMiddleware.executeCommand(bot, interaction, command);
        } catch (err) {
            console.error("[GLOBAL interactionCreate] Error ejecutando comando:", err);

            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "Ocurrió un error ejecutando el comando.",
                    ephemeral: true
                });
            }
        }
    }
};
