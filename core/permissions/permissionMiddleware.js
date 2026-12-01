// core/permissions/permissionMiddleware.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const permissionManager = require("./permissionManager");
const coreConfig = require("../config");

/**
 * Resuelve la clave de funcionalidad correspondiente a una interacción de comando o componente.
 */
function resolveFeatureKey(interaction) {
    if (!interaction.isChatInputCommand()) {
        const customId = interaction.customId || "";
        if (customId.startsWith("PERS_")) return "personal";
        if (customId.startsWith("san_") || customId.startsWith("confirm_") || customId.startsWith("do_")) return "sanctions_manage";
        if (customId.startsWith("HOURS_GENERAL_")) return "hours_admin";
        if (customId.startsWith("HOURS_")) return "horas";
        if (customId.startsWith("ABSENCE_")) return "ausencias_reportar";
        if (customId.startsWith("VERIFY_APPROVE") || customId.startsWith("VERIFY_DENY")) return "verify_decision";
        if (customId.startsWith("VERIFY_")) return "verify_request";
        if (customId.startsWith("TACTICAL_DEPLOY")) return "tactical_deploy";
        if (customId.startsWith("CONV_")) return "tactical_rsvp";
        if (customId.startsWith("TICK_")) return "ticket_manage";
        if (customId.startsWith("SEND_")) return "sendcenter";
        if (customId.startsWith("RECRUIT_APPT_")) return "recruitment_appointment_manage";
        if (customId.startsWith("PROMO_")) return "ascensos_gestionar";
        return null;
    }

    const name = interaction.commandName;
    const sub = interaction.options.getSubcommand(false);

    if (name === "reclutamiento") {
        if (sub === "iniciar") return "reclutamiento_iniciar";
        if (sub === "fase") return "reclutamiento_fase";
        if (sub === "estado") return "reclutamiento_estado";
        if (sub === "cancelar") return "reclutamiento_cancelar";
        if (sub === "finalizar") return "reclutamiento_finalizar";
        if (sub === "canal-citas") return "recruitment_appointment_manage";
        return "reclutamiento";
    }

    if (name === "cita") {
        if (sub === "consultar") return "cita_consultar";
        return "recruitment_appointment_manage";
    }

    if (name === "ascensos") {
        if (sub === "panel") return "ascensos_panel";
        if (sub === "ventana") return "ascensos_ventana";
        if (sub === "canal") return "ascensos_canal";
        if (sub === "consultar") return "ascensos_consultar";
        if (sub === "pendientes") return "ascensos_gestionar";
        return "ascensos";
    }

    if (name === "verificacion") {
        if (sub === "limpiar") return "verificacion_limpiar";
        if (sub === "canal-hilos") return "verificacion_canal_hilos";
        return "verificacionpanel";
    }

    if (name === "sancionar") {
        if (sub === "roles") return "sancionar_roles";
        return "sancionar";
    }

    if (name === "personal") {
        if (sub === "baja") return "personal_baja";
        if (sub === "veto" || sub === "quitar-veto") return "personal_veto";
        if (sub === "consultar" || sub === "historial" || sub === "listar") return "personal_consultar";
        return "personal_gestionar";
    }

    if (name === "ticket") {
        if (["add", "remove", "claim", "rename"].includes(sub)) return "ticket_manage";
        if (["close", "transcript"].includes(sub)) return "ticket_user";
        return "ticket_manage";
    }

    if (name === "horas") {
        return "horas";
    }

    return name;
}

/**
 * Genera el embed institucional de denegación de acceso.
 */
function buildDeniedEmbed(decision) {
    const embed = new EmbedBuilder()
        .setColor(coreConfig.colors.danger || "#8b1e1e")
        .setTitle("<:forbidden:1568246186702274733> ACCESO INSTITUCIONAL DENEGADO")
        .setDescription(
            `No estás autorizado para ejecutar esta acción.\n\n` +
            `• **Función:** \`${decision.featureName || decision.featureKey}\`\n` +
            `• **Clasificación:** \`${decision.category}\`\n` +
            `• **Motivo:** ${decision.reason}`
        )
        .setFooter({ text: "Sistema Centralizado de Permisos • Ejército Nacional" })
        .setTimestamp();

    coreConfig.applyInstitutionThumbnail(embed);
    return embed;
}

module.exports = {
    resolveFeatureKey,
    buildDeniedEmbed,

    /**
     * Middleware ejecutor para Slash Commands.
     */
    async executeCommand(bot, interaction, command) {
        const featureKey = resolveFeatureKey(interaction);
        const context = { guild: interaction.guild };

        // Identificar si la consulta es sobre sí mismo (para expedientes o consultas)
        if (featureKey === "expediente" || featureKey === "horas" || featureKey === "horas_consultar") {
            const targetUser = interaction.options.getUser("soldado");
            context.isSelf = !targetUser || targetUser.id === interaction.user.id;
        }

        const member = (interaction.member?.roles?.cache ? interaction.member : null) ||
            (interaction.guild ? await interaction.guild.members.fetch(interaction.user.id).catch(() => null) : null) ||
            interaction.member || interaction.user;

        const decision = await permissionManager.checkPermission(
            member,
            featureKey,
            context
        );

        if (!decision.allowed) {
            const embed = buildDeniedEmbed(decision);
            if (interaction.deferred) {
                return interaction.editReply({ embeds: [embed] });
            }
            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // Permiso concedido -> Ejecutar el comando
        return command.execute(bot, interaction);
    },

    /**
     * Guardia de seguridad directa para botones, menús y modales.
     * Retorna true si está autorizado, o false y envía respuesta efímera si está denegado.
     */
    async guardInteraction(interaction, featureKey, context = {}) {
        const fullContext = { guild: interaction.guild, ...context };
        const member = (interaction.member?.roles?.cache ? interaction.member : null) ||
            (interaction.guild ? await interaction.guild.members.fetch(interaction.user.id).catch(() => null) : null) ||
            interaction.member || interaction.user;

        const decision = await permissionManager.checkPermission(
            member,
            featureKey,
            fullContext
        );

        if (!decision.allowed) {
            const embed = buildDeniedEmbed(decision);
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ embeds: [embed], ephemeral: true }).catch(() => null);
            } else {
                await interaction.reply({ embeds: [embed], ephemeral: true }).catch(() => null);
            }
            return false;
        }

        return true;
    }
};
