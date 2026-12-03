// modules/permissions/events/interaction.js
"use strict";

const { CATEGORIES, permissionManager, permissionMiddleware } = require("../../../core/permissions");
const ui = require("../ui");

const CATEGORY_CYCLE = [
    CATEGORIES.OPEN,
    CATEGORIES.ROLE_SCOPED,
    CATEGORIES.ADMIN_RESTRICTED
];

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        if (
            !interaction.isButton() &&
            !interaction.isStringSelectMenu() &&
            !interaction.isRoleSelectMenu() &&
            !interaction.isUserSelectMenu()
        ) {
            return;
        }

        const id = interaction.customId || "";
        if (!id.startsWith("PERM_")) return;

        const auth = await permissionMiddleware.guardInteraction(interaction, "permisos");
        if (!auth.ok) return;

        try {
            // 1. Volver al panel general
            if (id === "PERM_BACK_OVERVIEW" && interaction.isButton()) {
                return interaction.update(ui.buildOverview(permissionManager, "ALL"));
            }

            // 2. Filtrar por módulo
            if (id === "PERM_FILTER_MODULE" && interaction.isStringSelectMenu()) {
                const mod = interaction.values[0] || "ALL";
                return interaction.update(ui.buildOverview(permissionManager, mod));
            }

            // 3. Seleccionar un rol -> abrir Matriz Por Rol
            if (id === "PERM_PICK_ROLE_MATRIX" && interaction.isRoleSelectMenu()) {
                const roleId = interaction.values[0];
                const role = interaction.guild?.roles?.cache?.get(roleId)
                    || await interaction.guild?.roles?.fetch(roleId).catch(() => null);

                if (!role) {
                    return interaction.reply({ content: "No se pudo encontrar el rol seleccionado en este servidor.", ephemeral: true });
                }

                await permissionManager.reloadCache();
                return interaction.update(ui.buildRoleMatrix(permissionManager, role));
            }

            // 4. Guardar comandos asignados a un rol desde Matriz Por Rol
            if (id.startsWith("PERM_ROLE_MATRIX_SET_") && interaction.isStringSelectMenu()) {
                await interaction.deferUpdate();
                const roleId = id.replace("PERM_ROLE_MATRIX_SET_", "");
                const selectedKeys = interaction.values || [];

                await permissionManager.setRoleCommands(roleId, selectedKeys, interaction.user);

                const role = interaction.guild?.roles?.cache?.get(roleId)
                    || await interaction.guild?.roles?.fetch(roleId).catch(() => null)
                    || { id: roleId, name: `Rol ${roleId}` };

                return interaction.editReply(ui.buildRoleMatrix(permissionManager, role));
            }

            // 5. Quitar todos los comandos a un rol desde Matriz Por Rol
            if (id.startsWith("PERM_ROLE_CLEAR_") && interaction.isButton()) {
                await interaction.deferUpdate();
                const roleId = id.replace("PERM_ROLE_CLEAR_", "");
                await permissionManager.setRoleCommands(roleId, [], interaction.user);

                const role = interaction.guild?.roles?.cache?.get(roleId)
                    || await interaction.guild?.roles?.fetch(roleId).catch(() => null)
                    || { id: roleId, name: `Rol ${roleId}` };

                return interaction.editReply(ui.buildRoleMatrix(permissionManager, role));
            }

            // 6. Seleccionar un comando -> abrir detalle de comando
            if (id === "PERM_SELECT_FEATURE" && interaction.isStringSelectMenu()) {
                const featureKey = interaction.values[0];
                const cfg = permissionManager.getFeature(featureKey);
                if (!cfg) {
                    return interaction.reply({ content: "Comando no encontrado.", ephemeral: true });
                }
                return interaction.update(ui.buildFeatureDetail(permissionManager, cfg));
            }

            // 7. Asignar roles a un comando (RoleSelect)
            if (id.startsWith("PERM_SET_ROLES_") && interaction.isRoleSelectMenu()) {
                const featureKey = id.replace("PERM_SET_ROLES_", "");
                const updated = await permissionManager.setRoles(featureKey, interaction.values, interaction.user);
                return interaction.update(ui.buildFeatureDetail(permissionManager, updated));
            }

            // 8. Asignar usuarios a un comando (UserSelect)
            if (id.startsWith("PERM_SET_USERS_") && interaction.isUserSelectMenu()) {
                const featureKey = id.replace("PERM_SET_USERS_", "");
                const updated = await permissionManager.setUsers(featureKey, interaction.values, interaction.user);
                return interaction.update(ui.buildFeatureDetail(permissionManager, updated));
            }

            // 9. Activar / Deshabilitar comando
            if (id.startsWith("PERM_TOGGLE_ENABLED_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_TOGGLE_ENABLED_", "");
                const cfg = permissionManager.getFeature(featureKey);
                if (!cfg) return interaction.reply({ content: "Comando no encontrado.", ephemeral: true });
                const updated = await permissionManager.setEnabled(featureKey, !cfg.enabled, interaction.user);
                return interaction.update(ui.buildFeatureDetail(permissionManager, updated));
            }

            // 10. Ciclar categoría
            if (id.startsWith("PERM_CYCLE_CAT_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_CYCLE_CAT_", "");
                const cfg = permissionManager.getFeature(featureKey);
                if (!cfg) return interaction.reply({ content: "Comando no encontrado.", ephemeral: true });
                const idx = CATEGORY_CYCLE.indexOf(cfg.category);
                const nextCat = CATEGORY_CYCLE[(idx + 1) % CATEGORY_CYCLE.length];
                const updated = await permissionManager.setCategory(featureKey, nextCat, interaction.user);
                return interaction.update(ui.buildFeatureDetail(permissionManager, updated));
            }

            // 11. Restablecer comando
            if (id.startsWith("PERM_RESET_") && interaction.isButton()) {
                const featureKey = id.replace("PERM_RESET_", "");
                const updated = await permissionManager.resetFeature(featureKey, interaction.user);
                return interaction.update(ui.buildFeatureDetail(permissionManager, updated));
            }
        } catch (err) {
            console.error("[PERMISSIONS UI] Error:", err);
            const msg = `<:forbidden:1568246186702274733> Error en gestor de permisos: ${err.message}`;
            if (interaction.replied || interaction.deferred) {
                return interaction.followUp({ content: msg, ephemeral: true }).catch(() => null);
            }
            return interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
        }
    }
};
