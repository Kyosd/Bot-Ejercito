// modules/permissions/events/interaction.js
"use strict";

const { permissionManager, CATEGORIES } = require("../../../core/permissions");
const ui = require("../ui");

const CATEGORY_CYCLE = [
    CATEGORIES.ADMINISTRATIVO,
    CATEGORIES.OPERATIVO,
    CATEGORIES.CONSULTA,
    CATEGORIES.PERSONALIZADO
];

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        if (!interaction.isStringSelectMenu() && !interaction.isRoleSelectMenu() && !interaction.isUserSelectMenu() && !interaction.isButton()) {
            return;
        }

        const id = interaction.customId || "";
        if (!id.startsWith("PERM_")) return;

        // Comprobación de seguridad en cada interacción del panel
        const auth = await permissionManager.canExecute(interaction.member, "permisos");
        if (!auth.ok) {
            return interaction.reply({
                content: `<:forbidden:1568246186702274733> No tienes autorización para interactuar con el panel de permisos.`,
                ephemeral: true
            });
        }

        try {
            // ========================================================
            // 1. FILTRAR POR MÓDULO
            // ========================================================
            if (id === "PERM_FILTER_MODULE" && interaction.isStringSelectMenu()) {
                const selectedMod = interaction.values[0] || "ALL";
                const view = ui.buildOverview(permissionManager, { module: selectedMod, category: "ALL" });
                return interaction.update(view);
            }

            // ========================================================
            // 2. SELECCIONAR FUNCIONALIDAD
            // ========================================================
            if (id === "PERM_SELECT_FEATURE" && interaction.isStringSelectMenu()) {
                const featureKey = interaction.values[0];
                const feature = permissionManager.getFeature(featureKey);
                const view = ui.buildOverview(permissionManager, { module: feature?.module_name || "ALL" }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 3. ASIGNAR ROLES AUTORIZADOS
            // ========================================================
            if (id.startsWith("PERM_SET_ROLES_") && interaction.isRoleSelectMenu()) {
                const featureKey = id.replace("PERM_SET_ROLES_", "");
                const newRoleIds = interaction.values; // Array de IDs de roles seleccionados
                const feature = permissionManager.getFeature(featureKey);
                if (!feature) return interaction.reply({ content: "Funcionalidad no encontrada.", ephemeral: true });

                const oldConfig = { ...feature };
                const now = Date.now();
                await bot.db.run(
                    `
                    UPDATE permissions_config
                    SET allowed_roles = ?, updated_by = ?, updated_at = ?
                    WHERE feature_key = ?
                    `,
                    [JSON.stringify(newRoleIds), interaction.user.id, now, featureKey]
                );

                feature.allowed_roles = newRoleIds;
                feature.updated_by = interaction.user.id;
                feature.updated_at = now;
                permissionManager.cache.set(featureKey, feature);
                await permissionManager._recordAudit("SET_ROLES", interaction.user, featureKey, oldConfig, feature);

                const view = ui.buildOverview(permissionManager, { module: feature.module_name }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 4. ASIGNAR USUARIOS AUTORIZADOS
            // ========================================================
            if (id.startsWith("PERM_SET_USERS_") && interaction.isUserSelectMenu()) {
                const featureKey = id.replace("PERM_SET_USERS_", "");
                const newUserIds = interaction.values;
                const feature = permissionManager.getFeature(featureKey);
                if (!feature) return interaction.reply({ content: "Funcionalidad no encontrada.", ephemeral: true });

                const oldConfig = { ...feature };
                const now = Date.now();
                await bot.db.run(
                    `
                    UPDATE permissions_config
                    SET allowed_users = ?, updated_by = ?, updated_at = ?
                    WHERE feature_key = ?
                    `,
                    [JSON.stringify(newUserIds), interaction.user.id, now, featureKey]
                );

                feature.allowed_users = newUserIds;
                feature.updated_by = interaction.user.id;
                feature.updated_at = now;
                permissionManager.cache.set(featureKey, feature);
                await permissionManager._recordAudit("SET_USERS", interaction.user, featureKey, oldConfig, feature);

                const view = ui.buildOverview(permissionManager, { module: feature.module_name }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 5. ALTERNAR PERTENENCIA INSTITUCIONAL
            // ========================================================
            if (id.startsWith("PERM_TOGGLE_INST_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_TOGGLE_INST_", "");
                const feature = permissionManager.getFeature(featureKey);
                if (!feature) return interaction.reply({ content: "Funcionalidad no encontrada.", ephemeral: true });

                const nextVal = !feature.require_institutional_role;
                await permissionManager.setRequireInstitutional(featureKey, nextVal, interaction.user);

                const view = ui.buildOverview(permissionManager, { module: feature.module_name }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 6. ALTERNAR ESTADO (HABILITADO / DESHABILITADO)
            // ========================================================
            if (id.startsWith("PERM_TOGGLE_ENABLED_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_TOGGLE_ENABLED_", "");
                const feature = permissionManager.getFeature(featureKey);
                if (!feature) return interaction.reply({ content: "Funcionalidad no encontrada.", ephemeral: true });

                const nextVal = !feature.enabled;
                await permissionManager.setEnabled(featureKey, nextVal, interaction.user);

                const view = ui.buildOverview(permissionManager, { module: feature.module_name }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 7. CICLAR CATEGORÍA
            // ========================================================
            if (id.startsWith("PERM_CYCLE_CAT_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_CYCLE_CAT_", "");
                const feature = permissionManager.getFeature(featureKey);
                if (!feature) return interaction.reply({ content: "Funcionalidad no encontrada.", ephemeral: true });

                const curIdx = CATEGORY_CYCLE.indexOf(feature.category);
                const nextCat = CATEGORY_CYCLE[(curIdx + 1) % CATEGORY_CYCLE.length];
                await permissionManager.setCategory(featureKey, nextCat, interaction.user);

                const view = ui.buildOverview(permissionManager, { module: feature.module_name }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 8. RESTABLECER VALORES POR DEFECTO
            // ========================================================
            if (id.startsWith("PERM_RESET_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_RESET_", "");
                await permissionManager.resetFeature(featureKey, interaction.user);
                const feature = permissionManager.getFeature(featureKey);

                const view = ui.buildOverview(permissionManager, { module: feature?.module_name || "ALL" }, featureKey);
                return interaction.update(view);
            }

            // ========================================================
            // 9. REFRESCAR PANEL
            // ========================================================
            if (id.startsWith("PERM_REFRESH_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_REFRESH_", "");
                const feature = permissionManager.getFeature(featureKey);
                const view = ui.buildOverview(permissionManager, { module: feature?.module_name || "ALL" }, featureKey);
                return interaction.update(view);
            }
        } catch (err) {
            console.error("[PERMISSIONS interaction] Error procesando componente:", err);
            if (!interaction.replied && !interaction.deferred) {
                return interaction.reply({
                    content: `❌ Ocurrió un error al actualizar los permisos: ${err.message}`,
                    ephemeral: true
                });
            }
        }
    }
};
