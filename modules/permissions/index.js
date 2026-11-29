// modules/permissions/index.js
"use strict";

const { permissionManager } = require("../../core/permissions");

module.exports = {
    name: "permissions",

    async onLoad(bot) {
        if (!permissionManager.initialized) {
            await permissionManager.init(bot);
        }
        console.log("[permissions] Módulo de administración de permisos cargado.");
    }
};
