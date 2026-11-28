"use strict";

const service = require("./service");

module.exports = {
    name: "supplies",
    service,
    onLoad() {
        this.service = service;
        console.log("[supplies] Módulo de abastecimiento cargado.");
    }
};
