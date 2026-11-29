// modules/recruitment/index.js
"use strict";

const config = require("./config");
const embeds = require("./embeds");
const formService = require("./services/formService");
const recruitmentService = require("./services/recruitmentService");
const appointmentService = require("./services/appointmentService");

module.exports = {
    name: "recruitment",

    async onLoad(bot) {
        this.config = config;
        this.embeds = embeds;
        this.formService = formService;
        this.recruitmentService = recruitmentService;
        this.appointmentService = appointmentService;

        bot.modules = bot.modules || {};
        bot.modules.recruitment = this;

        console.log("[recruitment] Módulo de Reclutamiento, Formularios y Gestión de Citas cargado correctamente.");
    },

    async onReady(bot) {
        // Validación preventiva del canal centralizado gestion-de-citas
        try {
            const guild = bot.client.guilds.cache.first ?
                bot.client.guilds.cache.first() :
                (bot.client.guilds.cache.values ? bot.client.guilds.cache.values().next().value : null);
            if (guild) {
                const apptChannel = await this.appointmentService.getAppointmentChannel(guild);
                if (apptChannel) {
                    console.log(`[recruitment] Canal de citas vinculado: #${apptChannel.name} (${apptChannel.id})`);
                } else {
                    console.warn("[recruitment] ⚠️ Canal 'gestion-de-citas' no encontrado aún. Puede configurarse en .env o crearse en Discord.");
                }
            }
        } catch (err) {
            console.error("[recruitment] Error en onReady:", err.message);
        }
    }
};
