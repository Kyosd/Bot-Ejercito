// modules/recruitment/index.js
"use strict";

const config = require("./config");
const embeds = require("./embeds");
const recruitmentService = require("./services/recruitmentService");
const appointmentService = require("./services/appointmentService");
const coreConfig = require("../../core/config");

module.exports = {
    name: "recruitment",

    async onLoad(bot) {
        this.config = config;
        this.embeds = embeds;
        this.recruitmentService = recruitmentService;
        this.appointmentService = appointmentService;

        bot.modules = bot.modules || {};
        bot.modules.recruitment = this;

        console.log("[recruitment] Módulo de Reclutamiento y Gestión de Citas cargado correctamente.");
    },

    async onReady(bot) {
        try {
            const guild = bot.client.guilds.cache.get(coreConfig.guildId)
                || bot.client.guilds.cache.first?.()
                || null;
            if (guild) {
                const apptChannel = await this.appointmentService.getAppointmentChannel(guild, bot);
                if (apptChannel) {
                    console.log(`[recruitment] Canal de citas vinculado: #${apptChannel.name} (${apptChannel.id})`);
                } else {
                    console.warn("[recruitment] ⚠️ Canal 'gestion-de-citas' no encontrado aún. Configúralo con /reclutamiento canal-citas.");
                }
            }
        } catch (err) {
            console.error("[recruitment] Error en onReady:", err.message);
        }
    }
};
