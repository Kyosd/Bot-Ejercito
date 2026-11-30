// modules/promotions/index.js
"use strict";

const config = require("./config");
const embeds = require("./embeds");
const promotionsService = require("./services/promotionsService");

module.exports = {
    name: "promotions",

    async onLoad(bot) {
        this.config = config;
        this.embeds = embeds;
        this.promotionsService = promotionsService;

        bot.modules = bot.modules || {};
        bot.modules.promotions = this;

        console.log("[promotions] ✅ Módulo de Ascensos Institucionales cargado correctamente.");
    }
};
