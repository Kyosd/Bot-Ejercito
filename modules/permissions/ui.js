// modules/permissions/ui.js
"use strict";

const {
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    RoleSelectMenuBuilder,
    UserSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const coreConfig = require("../../core/config");
const { CATEGORIES } = require("../../core/permissions");

const CATEGORY_LABELS = {
    [CATEGORIES.OPEN]: "🟢 Público / Tropa General",
    [CATEGORIES.ROLE_SCOPED]: "🟡 Por Rol o Usuario Asignado",
    [CATEGORIES.ADMIN_RESTRICTED]: "🔴 Alto Mando / Generales"
};

function categoryShort(cat) {
    if (cat === CATEGORIES.OPEN) return "🟢 Público";
    if (cat === CATEGORIES.ROLE_SCOPED) return "🟡 Por Rol";
    return "🔴 Alto Mando";
}

function buildOverview(permissionManager, filterModule = "ALL") {
    const all = permissionManager.listAllFeatures();
    const filtered = filterModule && filterModule !== "ALL"
        ? all.filter(f => f.module_name === filterModule)
        : all;

    const lines = filtered.map(f => {
        const stateIcon = f.enabled ? "✅" : "⛔";
        const cat = categoryShort(f.category);
        const rolesStr = f.allowed_roles?.length
            ? f.allowed_roles.slice(0, 4).map(r => `<@&${r}>`).join(" ") + (f.allowed_roles.length > 4 ? ` (+${f.allowed_roles.length - 4})` : "")
            : "*Ninguno*";
        const usersStr = f.allowed_users?.length ? ` | 👤 ${f.allowed_users.length}` : "";
        return `${stateIcon} **\`${f.feature_key}\`** — ${cat}\n┗ Roles: ${rolesStr}${usersStr}`;
    });

    const embed = new EmbedBuilder()
        .setColor(coreConfig.colors?.militaryGold || "#d4af37")
        .setTitle("🔐 Sistema Unificado de Permisos (V2 — Por Rol y Comando)")
        .setDescription(
            `Mostrando **${filtered.length}** comando(s) / capacidad(es) configurables (sin paginación).\n` +
            `• **Opción rápida (Por Rol):** Elige un rol abajo para marcar todos los comandos que ese rol puede usar.\n` +
            `• **Opción detallada (Por Comando):** Elige un comando para asignar múltiples roles o usuarios.\n\n` +
            (lines.join("\n").slice(0, 3800) || "*No hay comandos en este módulo.*")
        )
        .setFooter({ text: "Sistema V2 • Cualquier rol asignado funciona al instante en todo el comando y sus botones" })
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);

    const modules = permissionManager.getModules();
    const filterRow = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId("PERM_FILTER_MODULE")
            .setPlaceholder("📁 Filtrar por módulo (Opcional)")
            .addOptions([
                { label: "Todos los comandos (Vista completa)", value: "ALL", default: filterModule === "ALL" },
                ...modules.slice(0, 24).map(m => ({
                    label: `Módulo: ${m}`,
                    value: m,
                    default: filterModule === m
                }))
            ])
    );

    const rows = [filterRow];

    if (filtered.length > 0) {
        const featureSelect = new StringSelectMenuBuilder()
            .setCustomId("PERM_SELECT_FEATURE")
            .setPlaceholder("⚙️ Configurar por COMANDO (selecciona uno)...")
            .addOptions(
                filtered.slice(0, 25).map(f => ({
                    label: `${f.feature_key} — ${(f.name || "").slice(0, 60)}`.slice(0, 100),
                    description: `${categoryShort(f.category)} | Roles: ${f.allowed_roles?.length || 0} | Usuarios: ${f.allowed_users?.length || 0}`.slice(0, 100),
                    value: f.feature_key
                }))
            );
        rows.push(new ActionRowBuilder().addComponents(featureSelect));
    }

    const roleMatrixRow = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
            .setCustomId("PERM_PICK_ROLE_MATRIX")
            .setPlaceholder("🎭 Configurar por ROL (elige un rol para marcar sus comandos)...")
            .setMinValues(1)
            .setMaxValues(1)
    );
    rows.push(roleMatrixRow);

    return { embeds: [embed], components: rows };
}

function buildRoleMatrix(permissionManager, role) {
    const all = permissionManager.listAllFeatures();
    const roleId = role.id;
    const currentKeys = new Set(permissionManager.getCommandsForRole(roleId));

    const grantedList = all.filter(f => currentKeys.has(f.feature_key));
    const grantedText = grantedList.length
        ? grantedList.map(f => `• ✅ **\`${f.feature_key}\`** — ${f.name}`).join("\n")
        : "*Este rol aún no tiene comandos restringidos asignados.*";

    const embed = new EmbedBuilder()
        .setColor(role.hexColor && role.hexColor !== "#000000" ? role.hexColor : (coreConfig.colors?.primary || "#2d5a27"))
        .setTitle(`🎭 Permisos del Rol: ${role.name}`)
        .setDescription(
            `Rol seleccionado: <@&${roleId}> (\`${roleId}\`)\n\n` +
            `**Comandos actualmente autorizados para este rol (${grantedList.length}):**\n` +
            `${grantedText.slice(0, 2600)}\n\n` +
            `*Usa el menú desplegable inferior para marcar o desmarcar todos los comandos que este rol podrá ejecutar (incluye sus subcomandos y botones).*`
        )
        .setFooter({ text: "Los comandos marcados como 🟢 Público están abiertos para todos por defecto" })
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);

    const selectable = all.slice(0, 25);
    const matrixSelect = new StringSelectMenuBuilder()
        .setCustomId(`PERM_ROLE_MATRIX_SET_${roleId}`)
        .setPlaceholder(`Marca los comandos para @${role.name}…`.slice(0, 100))
        .setMinValues(0)
        .setMaxValues(selectable.length)
        .addOptions(
            selectable.map(f => ({
                label: `${f.feature_key} — ${(f.name || "").slice(0, 55)}`.slice(0, 100),
                description: `${categoryShort(f.category)} | ${(f.description || "").slice(0, 65)}`.slice(0, 100),
                value: f.feature_key,
                default: currentKeys.has(f.feature_key)
            }))
        );

    const pickAnotherRole = new RoleSelectMenuBuilder()
        .setCustomId("PERM_PICK_ROLE_MATRIX")
        .setPlaceholder("🔄 Cambiar a otro rol...")
        .setMinValues(1)
        .setMaxValues(1);

    const buttonsRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`PERM_ROLE_CLEAR_${roleId}`)
            .setLabel("Quitar todos los permisos a este rol")
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId("PERM_BACK_OVERVIEW")
            .setLabel("⬅️ Volver al Panel General")
            .setStyle(ButtonStyle.Secondary)
    );

    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(matrixSelect),
            new ActionRowBuilder().addComponents(pickAnotherRole),
            buttonsRow
        ]
    };
}

function buildFeatureDetail(permissionManager, cfg) {
    const rolesList = cfg.allowed_roles?.length
        ? cfg.allowed_roles.map(r => `<@&${r}>`).join(", ")
        : "*Ningún rol asignado (solo Alto Mando / Generales)*";

    const usersList = cfg.allowed_users?.length
        ? cfg.allowed_users.map(u => `<@${u}>`).join(", ")
        : "*Ningún usuario específico*";

    const embed = new EmbedBuilder()
        .setColor(cfg.enabled ? (coreConfig.colors?.primary || "#2d5a27") : (coreConfig.colors?.danger || "#8b1e1e"))
        .setTitle(`⚙️ Comando: ${cfg.name}`)
        .setDescription(cfg.description || "Sin descripción")
        .addFields(
            { name: "Clave canónica", value: `\`${cfg.feature_key}\``, inline: true },
            { name: "Módulo", value: `\`${cfg.module_name}\``, inline: true },
            { name: "Estado", value: cfg.enabled ? "✅ Activo" : "⛔ Deshabilitado", inline: true },
            { name: "Categoría de acceso", value: CATEGORY_LABELS[cfg.category] || cfg.category, inline: false },
            { name: "Roles permitidos", value: rolesList.slice(0, 1024), inline: false },
            { name: "Usuarios permitidos", value: usersList.slice(0, 1024), inline: false }
        )
        .setFooter({ text: "Al seleccionar roles abajo se reemplaza la lista por tu selección actual (los actuales aparecen pre-marcados)." })
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId(`PERM_SET_ROLES_${cfg.feature_key}`)
        .setPlaceholder("🎭 Seleccionar roles autorizados (0-25)")
        .setMinValues(0)
        .setMaxValues(25);
    if (Array.isArray(cfg.allowed_roles) && cfg.allowed_roles.length > 0) {
        roleSelect.setDefaultRoles(...cfg.allowed_roles.slice(0, 25));
    }

    const userSelect = new UserSelectMenuBuilder()
        .setCustomId(`PERM_SET_USERS_${cfg.feature_key}`)
        .setPlaceholder("👤 Seleccionar usuarios autorizados (0-25)")
        .setMinValues(0)
        .setMaxValues(25);
    if (Array.isArray(cfg.allowed_users) && cfg.allowed_users.length > 0) {
        userSelect.setDefaultUsers(...cfg.allowed_users.slice(0, 25));
    }

    const all = permissionManager.listAllFeatures().slice(0, 25);
    const jumpSelect = new StringSelectMenuBuilder()
        .setCustomId("PERM_SELECT_FEATURE")
        .setPlaceholder("🔎 Cambiar a otro comando...")
        .addOptions(
            all.map(f => ({
                label: `${f.feature_key} — ${(f.name || "").slice(0, 60)}`.slice(0, 100),
                value: f.feature_key,
                default: f.feature_key === cfg.feature_key
            }))
        );

    const btnRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`PERM_TOGGLE_ENABLED_${cfg.feature_key}`)
            .setLabel(cfg.enabled ? "Deshabilitar" : "Habilitar")
            .setStyle(cfg.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`PERM_CYCLE_CAT_${cfg.feature_key}`)
            .setLabel("Cambiar Categoría")
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`PERM_RESET_${cfg.feature_key}`)
            .setLabel("Restablecer")
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId("PERM_BACK_OVERVIEW")
            .setLabel("⬅️ Panel General")
            .setStyle(ButtonStyle.Secondary)
    );

    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(roleSelect),
            new ActionRowBuilder().addComponents(userSelect),
            new ActionRowBuilder().addComponents(jumpSelect),
            btnRow
        ]
    };
}

function buildTestResult(user, explain, guild = null, discordDiag = null) {
    const hasDiscordBlock = Boolean(
        discordDiag && (!discordDiag.guildUseAppCmds || !discordDiag.channelUseAppCmds || discordDiag.integrationBlocked)
    );
    const color = (explain.allowed && !hasDiscordBlock)
        ? (coreConfig.colors?.success || "#4b8b3b")
        : (hasDiscordBlock ? (coreConfig.colors?.warning || "#c29d2a") : (coreConfig.colors?.danger || "#8b1e1e"));

    const rolesCount = explain.roleIds?.length || 0;
    const roleMentions = rolesCount > 0
        ? explain.roleIds.slice(0, 15).map(r => `<@&${r}>`).join(", ") + (rolesCount > 15 ? ` (+${rolesCount - 15})` : "")
        : "*Sin roles detectados*";

    const configuredRoles = explain.configuredRoles?.length
        ? explain.configuredRoles.map(r => `<@&${r}>`).join(", ")
        : "*Ninguno configurado*";

    let discordStatusText = "✅ Sin bloqueos nativos detectados en Discord.";
    if (discordDiag) {
        if (discordDiag.warnings.length > 0) {
            discordStatusText = discordDiag.warnings.map(w => `⚠️ ${w}`).join("\n");
        } else if (discordDiag.integrationOverridesCount > 0) {
            discordStatusText = `✅ "Usar comandos de aplicación" activo.\nℹ️ Hay ${discordDiag.integrationOverridesCount} regla(s) manual(es) en Integraciones del servidor (ninguna bloquea a este usuario aquí).`;
        } else {
            discordStatusText = "✅ \"Usar comandos de aplicación\" activo en roles y canal, y sin restricciones en Integraciones.";
        }
    }

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(
            hasDiscordBlock
                ? "⚠️ Permitido en Bot, pero BLOQUEADO por Discord"
                : (explain.allowed ? "✅ Diagnóstico: ACCESO PERMITIDO" : "⛔ Diagnóstico: ACCESO DENEGADO")
        )
        .setDescription(`Evaluación de permisos para <@${user.id}> en el comando **${explain.featureName || explain.canonicalKey}**`)
        .addFields(
            { name: "Clave evaluada / canónica", value: `\`${explain.featureKey}\` ➔ \`${explain.canonicalKey}\``, inline: true },
            { name: "Origen de decisión", value: `\`${explain.source || "N/A"}\``, inline: true },
            { name: "Alto Mando / Admin", value: explain.isMasterAdmin ? "Sí" : "No", inline: true },
            { name: "Categoría actual", value: CATEGORY_LABELS[explain.category] || explain.category || "N/A", inline: false },
            { name: "Roles permitidos en el comando", value: configuredRoles.slice(0, 1024), inline: false },
            { name: "Roles detectados en el usuario", value: roleMentions.slice(0, 1024), inline: false },
            { name: "Motivo exacto (Bot)", value: explain.reason || "Sin detalle", inline: false },
            { name: "Visibilidad nativa en Discord (/)", value: discordStatusText.slice(0, 1024), inline: false }
        )
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);
    return embed;
}

module.exports = {
    CATEGORY_LABELS,
    buildOverview,
    buildRoleMatrix,
    buildFeatureDetail,
    buildTestResult
};
