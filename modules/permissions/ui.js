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

function formatRolesList(roles) {
    if (!roles || roles.length === 0) return "*Ninguno asignado*";
    return roles.map(id => `<@&${id}>`).join(", ");
}

function formatUsersList(users) {
    if (!users || users.length === 0) return "*Ninguno asignado*";
    return users.map(id => `<@${id}>`).join(", ");
}

module.exports = {
    /**
     * Vista general con lista de funcionalidades y controles interactivos.
     */
    buildOverview(permissionManager, filters = {}, selectedFeatureKey = null) {
        let features = permissionManager.getAllFeatures();

        if (filters.module && filters.module !== "ALL") {
            features = features.filter(f => f.module_name.toLowerCase() === filters.module.toLowerCase());
        }

        if (filters.category && filters.category !== "ALL") {
            features = features.filter(f => f.category === filters.category);
        }

        const selectedFeature = selectedFeatureKey
            ? permissionManager.getFeature(selectedFeatureKey)
            : (features[0] || null);

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle("🛡️ SISTEMA CENTRALIZADO DE PERMISOS — EJÉRCITO NACIONAL")
            .setDescription(
                "Administración integral de roles y accesos por comando y funcionalidad.\n" +
                "Utiliza los selectores nativos para filtrar, inspeccionar y modificar permisos en tiempo real.\n\n" +
                `**Funcionalidades registradas:** \`${features.length}\` | **Filtro Módulo:** \`${filters.module || "TODOS"}\` | **Filtro Categoría:** \`${filters.category || "TODAS"}\``
            )
            .setFooter({ text: "Panel de Autorizaciones • Selecciona una funcionalidad para editarla" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        if (selectedFeature) {
            const reqInst = selectedFeature.require_institutional_role
                ? "✅ Sí (@EjercitoNacional)"
                : "❌ No requerida";
            const statusTxt = selectedFeature.enabled
                ? "🟢 HABILITADO"
                : "🔴 DESHABILITADO";

            embed.addFields([
                {
                    name: `📌 Funcionalidad Seleccionada: ${selectedFeature.name}`,
                    value:
                        `• **Clave interna:** \`${selectedFeature.feature_key}\`\n` +
                        `• **Módulo:** \`${selectedFeature.module_name}\`\n` +
                        `• **Categoría:** \`${selectedFeature.category}\`\n` +
                        `• **Estado:** \`${statusTxt}\`\n` +
                        `• **Pertenencia institucional:** ${reqInst}\n` +
                        `• **Descripción:** *${selectedFeature.description || "Sin descripción"}*`,
                    inline: false
                },
                {
                    name: "👥 Roles Autorizados",
                    value: formatRolesList(selectedFeature.allowed_roles),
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
            { label: "Todos los módulos", value: "ALL", default: !filters.module || filters.module === "ALL" },
            ...modules.map(m => ({
                label: `Módulo: ${m.toUpperCase()}`,
                value: m,
                default: filters.module?.toLowerCase() === m.toLowerCase()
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

        // Row 2: Selector de Funcionalidad
        if (features.length > 0) {
            const featureOptions = features.slice(0, 25).map(f => ({
                label: `${f.name}`.slice(0, 100),
                description: `[${f.category}] ${f.feature_key}`.slice(0, 100),
                value: f.feature_key,
                default: selectedFeature?.feature_key === f.feature_key
            }));

            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId("PERM_SELECT_FEATURE")
                        .setPlaceholder("Selecciona una funcionalidad para gestionar...")
                        .addOptions(featureOptions)
                )
            );
        }

        // Row 3: Selector de Roles Autorizados para la funcionalidad seleccionada
        if (selectedFeature) {
            components.push(
                new ActionRowBuilder().addComponents(
                    new RoleSelectMenuBuilder()
                        .setCustomId(`PERM_SET_ROLES_${selectedFeature.feature_key}`)
                        .setPlaceholder("Asignar roles autorizados a esta funcionalidad...")
                        .setMinValues(0)
                        .setMaxValues(10)
                )
            );

            // Row 4: Selector de Usuarios Autorizados (asignación directa)
            components.push(
                new ActionRowBuilder().addComponents(
                    new UserSelectMenuBuilder()
                        .setCustomId(`PERM_SET_USERS_${selectedFeature.feature_key}`)
                        .setPlaceholder("Asignar usuarios específicos autorizados...")
                        .setMinValues(0)
                        .setMaxValues(10)
                )
            );

            // Row 5: Botones de control rápido
            components.push(
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`PERM_TOGGLE_INST_${selectedFeature.feature_key}`)
                        .setLabel(selectedFeature.require_institutional_role ? "Institucional: SÍ" : "Institucional: NO")
                        .setStyle(selectedFeature.require_institutional_role ? ButtonStyle.Success : ButtonStyle.Secondary)
                        .setEmoji("🎖️"),
                    new ButtonBuilder()
                        .setCustomId(`PERM_TOGGLE_ENABLED_${selectedFeature.feature_key}`)
                        .setLabel(selectedFeature.enabled ? "Habilitado" : "Deshabilitado")
                        .setStyle(selectedFeature.enabled ? ButtonStyle.Success : ButtonStyle.Danger),
                    new ButtonBuilder()
                        .setCustomId(`PERM_CYCLE_CAT_${selectedFeature.feature_key}`)
                        .setLabel(`Categoría: ${selectedFeature.category}`)
                        .setStyle(ButtonStyle.Primary),
                    new ButtonBuilder()
                        .setCustomId(`PERM_RESET_${selectedFeature.feature_key}`)
                        .setLabel("Restablecer")
                        .setStyle(ButtonStyle.Danger),
                    new ButtonBuilder()
                        .setCustomId(`PERM_REFRESH_${selectedFeature.feature_key}`)
                        .setLabel("Refrescar")
                        .setStyle(ButtonStyle.Secondary)
                )
            );
        }

        return { embeds: [embed], components };
    },

    /**
     * Construye un embed detallado para consultar los permisos de una funcionalidad específica.
     */
    buildFeatureDetail(feature) {
        const reqInst = feature.require_institutional_role ? "✅ Requerido (@EjercitoNacional)" : "❌ No requerido";
        const statusTxt = feature.enabled ? "🟢 Habilitado" : "🔴 Deshabilitado";

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle(`🛡️ CONFIGURACIÓN DE PERMISO: ${feature.name}`)
            .setDescription(feature.description || "Sin descripción disponible.")
            .addFields([
                { name: "Clave Interna", value: `\`${feature.feature_key}\``, inline: true },
                { name: "Módulo", value: `\`${feature.module_name}\``, inline: true },
                { name: "Categoría", value: `\`${feature.category}\``, inline: true },
                { name: "Estado de Acceso", value: statusTxt, inline: true },
                { name: "Rol Institucional", value: reqInst, inline: true },
                { name: "Última Modificación", value: feature.updated_at ? `<t:${Math.floor(feature.updated_at / 1000)}:R>` : "Por defecto", inline: true },
                { name: "Roles Autorizados", value: formatRolesList(feature.allowed_roles), inline: false },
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
                { name: "Pertenencia Institucional (@EjercitoNacional)", value: explanation.hasInstitutional ? "✅ Presente" : "❌ No posee el rol", inline: true },
                { name: "Requisito Institucional Exigido", value: explanation.requireInstitutional ? "✅ Sí" : "❌ No", inline: true },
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
