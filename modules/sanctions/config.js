// modules/sanctions/config.js
"use strict";

const coreConfig = require("../../core/config");

const SANCTION_LEVELS = {
    LLAMADO: {
        id: "LLAMADO",
        name: "Llamado de Atención",
        description: "Advertencia verbal preventiva. Cuenta como 1/4 en el conteo disciplinario (sin ser 1/3) y multa de hasta 20%.",
        maxFine: 20,
        isWarning: true,
        warningNumber: 1,
        observationDays: 0,
        roleKey: "call"
    },
    ADV_1: {
        id: "ADV_1",
        name: "1/3 Advertencia",
        description: "Falta Leve. Genera 1/3 de advertencia escrita y multa de hasta el 40%.",
        maxFine: 40,
        isWarning: true,
        warningNumber: 1,
        observationDays: 0,
        roleKey: "adv1"
    },
    ADV_2: {
        id: "ADV_2",
        name: "2/3 Advertencia",
        description: "Falta Moderada. Genera 2/3 de ADV, multa de hasta el 50%, observación de 1 semana y degradación.",
        maxFine: 50,
        isWarning: true,
        warningNumber: 2,
        observationDays: 7,
        maxDemotion: 1,
        roleKey: "adv2"
    },
    ADV_3: {
        id: "ADV_3",
        name: "3/3 Advertencia",
        description: "Falta Grave / Límite. Genera 3/3 de ADV, multa de hasta el 100%, expulsión y reunión de Cúpula.",
        maxFine: 100,
        isWarning: true,
        warningNumber: 3,
        observationDays: 7,
        maxDemotion: 2,
        immediateDischarge: true,
        cupula: true,
        roleKey: "adv3"
    }
};

module.exports = {
    generals: coreConfig.generals,
    sanctionsChannel: process.env.CHANNEL_SANCTIONS || coreConfig.channels.sanctions,
    logsChannel: process.env.CHANNEL_SANCTIONS_LOGS || coreConfig.channels.sanctionsLogs,

    LEVELS: SANCTION_LEVELS,

    colors: {
        warning: coreConfig.colors.warning || "#ffaa00",
        danger: coreConfig.colors.danger || "#e74c3c",
        call: "#c29d2a",
        log: coreConfig.colors.log || "#1e2b3c"
    },

    /**
     * Recupera los 5 roles disciplinarios desde la base de datos o fallback a .env
     */
    async getRoles(db) {
        let separator = process.env.ROLE_WARNING_SEPARATOR_ID || process.env.ROLE_SEPARATOR_WARNINGS || null;
        let call = process.env.ROLE_WARNING_CALL_ID || process.env.ROLE_CALL_OF_ATTENTION_ID || null;
        let adv1 = process.env.ROLE_WARNING_1_ID || null;
        let adv2 = process.env.ROLE_WARNING_2_ID || null;
        let adv3 = process.env.ROLE_WARNING_3_ID || null;

        if (db) {
            try {
                const rows = await db.all("SELECT key, value FROM hours_meta WHERE key LIKE 'sanctions_role_%'");
                for (const row of rows || []) {
                    if (row.key === "sanctions_role_separator") separator = row.value || separator;
                    if (row.key === "sanctions_role_call") call = row.value || call;
                    if (row.key === "sanctions_role_adv1") adv1 = row.value || adv1;
                    if (row.key === "sanctions_role_adv2") adv2 = row.value || adv2;
                    if (row.key === "sanctions_role_adv3") adv3 = row.value || adv3;
                }
            } catch (_) {}
        }

        return { separator, call, adv1, adv2, adv3 };
    },

    /**
     * Guarda la configuración de roles en la base de datos.
     */
    async saveRoles(db, roles) {
        if (!db) return false;
        const mapping = {
            sanctions_role_separator: roles.separator,
            sanctions_role_call: roles.call,
            sanctions_role_adv1: roles.adv1,
            sanctions_role_adv2: roles.adv2,
            sanctions_role_adv3: roles.adv3
        };

        for (const [key, val] of Object.entries(mapping)) {
            if (val !== undefined) {
                await db.run(`
                    INSERT INTO hours_meta (key, value)
                    VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value;
                `, [key, val || ""]);
            }
        }
        return true;
    }
};
