// modules/permissions/ui.js
"use strict";

const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    RoleSelectMenuBuilder,
    UserSelectMenuBuilder
} = require("discord.js");

const coreConfig = require("../../core/config");
const { CATEGORIES } = require("../../core/permissions/permissionDefaults");

function isSnowflake(id) {
    return /^\d{17,20}$/.test(String(id || "").trim());
}

function formatRolesList(roles, inheritedRoles = []) {
    const own = (roles || []).map(id => `<@&${id}>`);
    const inh = (inheritedRoles || [])
        .filter(id => !(roles || []).includes(id))
        .map(id => `<@&${id}> *(heredado)*`);
    const combined = [...own, ...inh];
    if (combined.length === 0) return "*Ninguno asignado*";
    return combined.join(", ");
}

function formatUsersList(users) {
    if (!users || users.length === 0) return "*Ninguno asignado*";
    return users.map(id => `<@${id}>`).join(", ");
}

module.exports = {
    /**
     * Vista general con lista de funcionalidades paginada y controles interactivos.
     */
    buildOverview(permissionManager, filters = {}, selectedFeatureKey = null, page = 0) {
        let features = permissionManager.getAllFeatures();
        const modFilter = filters.module || "ALL";
        const catFilter = filters.category || "ALL";

        if (modFilter !== "ALL") {
            features = features.filter(f => f.module_name.toLowerCase() === modFilter.toLowerCase());
        }

        if (catFilter !== "ALL") {
            features = features.filter(f => f.category === catFilter);
        }

        const pageSize = 25;
        const totalPages = Math.max(1, Math.ceil(features.length / pageSize));
        let safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));

        // Si hay una funcionalidad seleccionada y no se forzó página, ubicar su página automáticamente
        if (selectedFeatureKey && filters._keepPage !== true) {
            const idx = features.findIndex(f => f.feature_key === selectedFeatureKey);
            if (idx !== -1) {
                safePage = Math.floor(idx / pageSize);
            }
        }

        const pageFeatures = features.slice(safePage * pageSize, (safePage + 1) * pageSize);

        const selectedFeature = selectedFeatureKey
            ? permissionManager.getFeature(selectedFeatureKey)
            : (pageFeatures[0] || features[0] || null);

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle("🛡️ SISTEMA CENTRALIZADO DE PERMISOS — EJÉRCITO NACIONAL")
            .setDescription(
                "Administración integral de roles y accesos por comando y funcionalidad.\n" +
                "Selecciona un módulo o navega entre páginas para editar cualquier permiso.\n" +
                "💡 *Tip:* Asignar un rol a un comando principal (ej: `reclutamiento`, `sancionar`, `personal`, `ascensos`) autoriza automáticamente todos sus subcomandos.\n\n" +
                `**Funcionalidades:** \`${features.length}\` (Pág. \`${safePage + 1}/${totalPages}\`) | **Módulo:** \`${modFilter === "ALL" ? "TODOS" : modFilter.toUpperCase()}\``
            )
            .setFooter({ text: "Panel de Autorizaciones • Usa /permisos modulo para autorizar un módulo completo" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        if (selectedFeature) {
            const statusTxt = selectedFeature.enabled
                ? "🟢 HABILITADO"
                : "🔴 DESHABILITADO";
            const inherited = permissionManager.getInheritedPermissions
                ? permissionManager.getInheritedPermissions(selectedFeature.feature_key)
                : { inheritedRoles: [], parentKeys: [] };

            embed.addFields([
                {
                    name: `📌 Funcionalidad Seleccionada: ${selectedFeature.name}`,
                    value:
                        `• **Clave interna:** \`${selectedFeature.feature_key}\`\n` +
                        `• **Módulo:** \`${selectedFeature.module_name}\`\n` +
                        `• **Categoría:** \`${selectedFeature.category}\`\n` +
                        `• **Estado:** \`${statusTxt}\`` +
                        (inherited.parentKeys?.length ? `\n• **Hereda de:** \`${inherited.parentKeys.join(" ➔ ")}\`` : "") +
                        `\n• **Descripción:** *${selectedFeature.description || "Sin descripción"}*`,
                    inline: false
                },
                {
                    name: "👥 Roles Autorizados",
                    value: formatRolesList(selectedFeature.allowed_roles, inherited.inheritedRoles),
                    inline: true
                },
                {
                    name: "👤 Usuarios Autorizados",
                    value: formatUsersList(selectedFeature.allowed_users),
                    inline: true
                }
            ]);
        }

        const components = [];

        // Row 1: Selector de Módulo
        const modules = permissionManager.getModules();
        const moduleOptions = [
            { label: "Todos los módulos", value: "ALL", default: modFilter === "ALL" },
            ...modules.map(m => ({
                label: `Módulo: ${m.toUpperCase()}`,
                value: m,
                default: modFilter.toLowerCase() === m.toLowerCase()
            }))
        ].slice(0, 25);

        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId("PERM_FILTER_MODULE")
                    .setPlaceholder("Filtrar por módulo...")
                    .addOptions(moduleOptions)
            )
        );

        // Row 2: Selector de Funcionalidad (paginado de 25 en 25)
        if (pageFeatures.length > 0) {
            const featureOptions = pageFeatures.map(f => ({
                label: `${f.name}`.slice(0, 100),
                description: `[${f.category}] ${f.feature_key}`.slice(0, 100),
                value: f.feature_key,
                default: selectedFeature?.feature_key === f.feature_key
            }));

            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId("PERM_SELECT_FEATURE")
                        .setPlaceholder(`Selecciona funcionalidad (Pág. ${safePage + 1}/${totalPages})...`)
                        .addOptions(featureOptions)
                )
            );
        }

        // Row 3 & 4: Selectores de Roles y Usuarios con valores actuales preseleccionados
        if (selectedFeature) {
            const roleMenu = new RoleSelectMenuBuilder()
                .setCustomId(`PERM_SET_ROLES_${selectedFeature.feature_key}`)
                .setPlaceholder("Asignar roles autorizados a esta funcionalidad...")
                .setMinValues(0)
                .setMaxValues(10);

            const defaultRoles = (selectedFeature.allowed_roles || []).filter(isSnowflake).slice(0, 25);
            if (defaultRoles.length > 0) {
                roleMenu.setDefaultRoles(defaultRoles);
            }

            components.push(new ActionRowBuilder().addComponents(roleMenu));

            const userMenu = new UserSelectMenuBuilder()
                .setCustomId(`PERM_SET_USERS_${selectedFeature.feature_key}`)
                .setPlaceholder("Asignar usuarios específicos autorizados...")
                .setMinValues(0)
                .setMaxValues(10);

            const defaultUsers = (selectedFeature.allowed_users || []).filter(isSnowflake).slice(0, 25);
            if (defaultUsers.length > 0) {
                userMenu.setDefaultUsers(defaultUsers);
            }

            components.push(new ActionRowBuilder().addComponents(userMenu));

            // Row 5: Botones de control rápido + paginación si aplica
            const controlButtons = [
                new ButtonBuilder()
                    .setCustomId(`PERM_TOGGLE_ENABLED_${selectedFeature.feature_key}`)
                    .setLabel(selectedFeature.enabled ? "Habilitado" : "Deshabilitado")
                    .setStyle(selectedFeature.enabled ? ButtonStyle.Success : ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId(`PERM_CYCLE_CAT_${selectedFeature.feature_key}`)
                    .setLabel(`Cat: ${selectedFeature.category}`)
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId(`PERM_RESET_${selectedFeature.feature_key}`)
                    .setLabel("Restablecer")
                    .setStyle(ButtonStyle.Danger)
            ];

            if (totalPages > 1) {
                controlButtons.push(
                    new ButtonBuilder()
                        .setCustomId(`PERM_PAGE_${modFilter}_${Math.max(0, safePage - 1)}`)
                        .setLabel("⬅️")
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(safePage === 0),
                    new ButtonBuilder()
                        .setCustomId(`PERM_PAGE_${modFilter}_${Math.min(totalPages - 1, safePage + 1)}`)
                        .setLabel("➡️")
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(safePage >= totalPages - 1)
                );
            } else {
                controlButtons.push(
                    new ButtonBuilder()
                        .setCustomId(`PERM_REFRESH_${selectedFeature.feature_key}`)
                        .setLabel("Refrescar")
                        .setStyle(ButtonStyle.Secondary)
                );
            }

            components.push(new ActionRowBuilder().addComponents(controlButtons));
        }

        return { embeds: [embed], components };
    },

    /**
     * Construye un embed detallado para consultar los permisos de una funcionalidad específica.
     */
    buildFeatureDetail(feature, permissionManager = null) {
        const statusTxt = feature.enabled ? "🟢 Habilitado" : "🔴 Deshabilitado";
        const inherited = permissionManager?.getInheritedPermissions
            ? permissionManager.getInheritedPermissions(feature.feature_key)
            : { inheritedRoles: [] };

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle(`🛡️ CONFIGURACIÓN DE PERMISO: ${feature.name}`)
            .setDescription(feature.description || "Sin descripción disponible.")
            .addFields([
                { name: "Clave Interna", value: `\`${feature.feature_key}\``, inline: true },
                { name: "Módulo", value: `\`${feature.module_name}\``, inline: true },
                { name: "Categoría", value: `\`${feature.category}\``, inline: true },
                { name: "Estado de Acceso", value: statusTxt, inline: true },
                { name: "Última Modificación", value: feature.updated_at ? `<t:${Math.floor(feature.updated_at / 1000)}:R>` : "Por defecto", inline: true },
                { name: "Roles Autorizados", value: formatRolesList(feature.allowed_roles, inherited.inheritedRoles), inline: false },
                { name: "Usuarios Autorizados", value: formatUsersList(feature.allowed_users), inline: false }
            ])
            .setFooter({ text: "Comando General • Control de Permisos" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);
        return embed;
    },

    /**
     * Construye el embed del resultado del diagnóstico (/permisos probar).
     */
    buildTestResult(explanation, targetUser) {
        const isOk = explanation.allowed;
        const embed = new EmbedBuilder()
            .setColor(isOk ? (coreConfig.colors.success || "#4b8b3b") : (coreConfig.colors.danger || "#8b1e1e"))
            .setTitle(`${isOk ? "✅" : "⛔"} DIAGNÓSTICO DE ACCESO: ${explanation.statusText}`)
            .setDescription(
                `**Usuario evaluado:** <@${targetUser.id}> (\`${targetUser.id}\`)\n` +
                `**Funcionalidad:** \`${explanation.featureName}\` (\`${explanation.featureKey}\`)\n` +
                `**Categoría:** \`${explanation.category}\`\n\n` +
                `**Dictamen del Sistema:**\n${explanation.reason}`
            )
            .addFields([
                { name: "Estado de la Función", value: explanation.enabled ? "🟢 Habilitada" : "🔴 Deshabilitada", inline: true },
                { name: "Roles Configurados", value: explanation.rolesConfigured, inline: false },
                { name: "Usuarios Asignados", value: explanation.usersConfigured, inline: false }
            ])
            .setFooter({ text: "Diagnóstico de Autorización en Tiempo Real" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);
        return embed;
    }
};
