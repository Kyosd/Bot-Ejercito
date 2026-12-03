// modules/personnel/index.js
"use strict";

const service = require("./service");
const ui = require("./ui");

module.exports = {
    name: "personnel",
    service,
    ui,

    onLoad(bot) {
        this.service = service;
        this.ui = ui;

        // Expiración persistente al iniciar y cada 15 minutos
        service.expireVetoes(bot).catch(() => null);
        const vetoInterval = setInterval(() => {
            service.expireVetoes(bot).catch(() => null);
        }, 15 * 60 * 1000);
        vetoInterval.unref?.();

        console.log("[personnel] Módulo de personal, bajas y vetos cargado.");
    }
};
