// events/ready.js
"use strict";

const { Routes, REST } = require("discord.js");
const config = require("../core/config");
const presence = require("../core/presence");

module.exports = {
    name: "ready",

    async execute(bot) {
        console.log(`[READY] 🎖️ Ejército Nacional Bot en línea: ${bot.client.user.tag}`);

        try {
            presence.start(bot);
        } catch (err) {
            console.error("[ERROR] presence:", err);
        }

        // Desplegar UI del módulo HOURS si está activo
        if (bot.modules.hours?.deployUI) {
            try {
                await bot.modules.hours.deployUI(bot);
            } catch (err) {
                console.error("[ERROR] deployUI hours:", err);
            }
        }

        // Desplegar panel de verificación
        if (bot.modules.verify?.deployPanel) {
            try {
                await bot.modules.verify.deployPanel(bot);
            } catch (err) {
                console.error("[ERROR] verify panel:", err);
            }
        }

        // Desplegar panel de ausencias
        if (bot.modules.absences?.deployPanel) {
            try {
                await bot.modules.absences.deployPanel(bot);
            } catch (err) {
                console.error("[ERROR] absences panel:", err);
            }
        }

        // Ejecutar hooks onReady() de los módulos que lo definan (post-login)
        for (const [modName, mod] of Object.entries(bot.modules || {})) {
            if (typeof mod?.onReady === "function") {
                try {
                    await mod.onReady(bot);
                } catch (err) {
                    console.error(`[ERROR] onReady módulo ${modName}:`, err);
                }
            }
        }

        // Registrar Slash Commands
        const commandsArray = Array.from(bot.client.commands.values());
        if (!commandsArray.length) {
            console.log("[SLASH] No hay comandos para registrar.");
            return;
        }

        const rest = new REST({ version: "10" }).setToken(config.token);
        const body = commandsArray.map(cmd => cmd.data.toJSON());

        try {
            if (config.guildId) {
                await rest.put(
                    Routes.applicationGuildCommands(config.clientId, config.guildId),
                    { body }
                );
                // Limpiar posibles comandos globales obsoletos para evitar duplicados o permisos antiguos cacheados en Discord
                await rest.put(
                    Routes.applicationCommands(config.clientId),
                    { body: [] }
                ).catch(() => null);
                console.log(`[SLASH] ${body.length} comandos de servidor registrados correctamente.`);

                try {
                    const guild = bot.client.guilds.cache.get(config.guildId) || await bot.client.guilds.fetch(config.guildId).catch(() => null);
                    const overwrites = await guild?.commands?.permissions?.fetch({}).catch(() => null);
                    if (overwrites && overwrites.size > 0) {
                        console.warn(`[SLASH INTEGRATIONS] ⚠️ Detectadas ${overwrites.size} regla(s) manual(es) en Ajustes del Servidor -> Integraciones que podrían ocultar comandos a soldados.`);
                    }
                } catch (_) {}
            } else {
                await rest.put(
                    Routes.applicationCommands(config.clientId),
                    { body }
                );
                console.log(`[SLASH] ${body.length} comandos globales registrados correctamente.`);
            }
        } catch (err) {
            console.error("[SLASH ERROR] Error registrando comandos:", err);
        }
    }
};
