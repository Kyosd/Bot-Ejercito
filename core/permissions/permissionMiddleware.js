// core/permissions/permissionMiddleware.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const coreConfig = require("../config");
const permissionManager = require("./permissionManager");
const { CATEGORIES } = require("./permissionDefaults");

/**
 * Resuelve la clave canónica de permiso correspondiente a cualquier comando slash o interacción.
 */
function resolveFeatureKey(interaction) {
    if (!interaction) return null;

    if (interaction.isButton?.() || interaction.isStringSelectMenu?.() || interaction.isModalSubmit?.() ||
        interaction.isRoleSelectMenu?.() || interaction.isUserSelectMenu?.()) {
        const customId = interaction.customId || "";

        if (customId.startsWith("PERM_")) return "permisos";
        if (customId.startsWith("PERS_")) return "personal";
        if (customId.startsWith("san_") || customId.startsWith("confirm_") || customId.startsWith("do_")) return "sancionar";
        if (
            customId.startsWith("HOURS_GENERAL_") ||
            customId === "HOURS_CONFIRM_RESET_ALL" ||
            customId === "HOURS_CANCEL_RESET_ALL" ||
            customId.startsWith("MOD_HOURS_")
        ) {
            return "horas_admin";
        }
        if (customId.startsWith("HOURS_")) return "horas";
        if (customId.startsWith("ABSENCE_")) return "ausencias_reportar";

        if (customId === "VERIFY_APPROVE" || customId === "VERIFY_DENY" || customId.startsWith("VERIFY_DENY_MODAL_")) {
            return "verificacion";
        }
        if (customId.startsWith("VERIFY_")) return "verify_request";

        if (customId === "TACTICAL_DEPLOY") return "tactical_deploy";
        if (customId.startsWith("CONV_")) return "tactical_rsvp";

        if (customId === "TICKET_SELECT_CATEGORY" || customId.startsWith("TICK_CLOSE_")) {
            return "ticket_user";
        }
        if (customId.startsWith("TICK_")) return "tickets";
        if (customId.startsWith("SEND_") || customId.startsWith("scmodal_") || customId.startsWith("scnormal_")) {
            return "sendcenter";
        }

        if (customId.startsWith("RECRUIT_APPT_")) return "cita";
        if (customId.startsWith("RECRUIT_")) return "reclutamiento";

        if (customId === "PROMO_SOLICITAR_ASCENSO" || customId === "PROMO_MODAL_SOLICITUD" || customId === "PROMO_MODAL_SUBMIT") {
            return "ascensos_solicitar";
        }
        if (customId.startsWith("PROMO_")) return "ascensos";
    }

    if (interaction.isChatInputCommand?.()) {
        const cmdName = interaction.commandName;
        let sub = null;
        try {
            sub = interaction.options?.getSubcommand?.(false) || null;
        } catch (_) {
            sub = null;
        }

        // Subcomandos explícitamente públicos de consulta / auto-servicio
        if (cmdName === "reclutamiento" && sub === "estado") return "reclutamiento_estado";
        if (cmdName === "cita" && sub === "consultar") return "cita_consultar";
        if (cmdName === "ascensos" && (sub === "consultar" || sub === "pendientes")) {
            return sub === "consultar" ? "ascensos_consultar" : "ascensos";
        }
        if (cmdName === "ticket" && sub === "close") return "ticket_user";

        // Consolidación directa de comandos de tickets
        if (["ticket", "panel", "ticketpanel"].includes(cmdName)) {
            return "tickets";
        }

        // Consolidación directa de comandos de verificación
        if (["verificacion", "verificacionpanel"].includes(cmdName)) {
            return "verificacion";
        }

        // Backup forma parte de administración de horas / datos
        if (cmdName === "backup") {
            return "horas_admin";
        }

        return permissionManager.resolveFeatureKey(cmdName);
    }

    return null;
}

function formatCategoryLabel(category) {
    if (category === CATEGORIES.OPEN) return "Público / Tropa";
    if (category === CATEGORIES.ROLE_SCOPED) return "Por Rol / Usuario";
    return "Alto Mando / Generales";
}

/**
 * Construye embed de denegación claro y diagnóstico.
 */
function buildDeniedEmbed(decision) {
    const rolesText = (decision.configuredRoles && decision.configuredRoles.length > 0)
        ? decision.configuredRoles.map(r => `<@&${r}>`).join(", ")
        : "*Ningún rol asignado todavía (solo Alto Mando / Generales)*";

    const detectedText = (decision.detectedRoles && decision.detectedRoles.length > 0)
        ? `${decision.detectedRoles.length} rol(es) detectados en tu perfil`
        : "Sin roles detectados";

    const embed = new EmbedBuilder()
        .setColor(coreConfig.colors?.danger || "#8b1e1e")
        .setTitle("<:forbidden:1568246186702274733> Acceso Denegado — Control de Permisos")
        .setDescription(
            `No cuentas con autorización suficiente para usar **${decision.featureName || decision.canonicalKey || decision.featureKey}**.\n\n` +
            `• **Permiso evaluado:** \`${decision.canonicalKey || decision.featureKey}\`\n` +
            `• **Categoría:** \`${formatCategoryLabel(decision.category)}\`\n` +
            `• **Roles autorizados:** ${rolesText}\n` +
            `• **Tus roles:** ${detectedText}\n` +
            `• **Motivo:** ${decision.reason}`
        )
        .setFooter({ text: "Si un mando ya te asignó el rol, verifica la clave exacta con /permisos probar" })
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);
    return embed;
}

async function replyDenied(interaction, decision) {
    const payload = {
        embeds: [buildDeniedEmbed(decision)],
        ephemeral: true
    };
    if (interaction.replied || interaction.deferred) {
        return interaction.followUp(payload).catch(() => null);
    }
    return interaction.reply(payload).catch(() => null);
}

/**
 * Ejecuta un comando slash pasando por el middleware centralizado V2.
 */
async function executeCommand(bot, interaction, command) {
    const featureKey = resolveFeatureKey(interaction);

    if (featureKey) {
        const memberOrUser = interaction.member ?? interaction.user;
        const decision = await permissionManager.checkPermission(memberOrUser, featureKey, {
            guild: interaction.guild,
            interaction,
            userId: interaction.user?.id
        });

        if (!decision.allowed) {
            return replyDenied(interaction, decision);
        }
    }

    return command.execute(bot, interaction);
}

/**
 * Guardia reutilizable para botones, menús, modales y validaciones dinámicas.
 */
async function guardInteraction(interaction, featureKey, context = {}) {
    const key = featureKey || resolveFeatureKey(interaction);
    if (!key) return { ok: true, allowed: true };

    const memberOrUser = interaction.member ?? interaction.user;
    const decision = await permissionManager.checkPermission(memberOrUser, key, {
        guild: interaction.guild,
        interaction,
        userId: interaction.user?.id,
        ...context
    });

    if (!decision.allowed) {
        await replyDenied(interaction, decision);
    }

    return {
        ok: decision.allowed,
        ...decision
    };
}

module.exports = {
    resolveFeatureKey,
    buildDeniedEmbed,
    replyDenied,
    executeCommand,
    guardInteraction
};
