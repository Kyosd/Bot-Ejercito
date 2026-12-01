// modules/promotions/embeds.js
"use strict";

const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    RoleSelectMenuBuilder
} = require("discord.js");
const config = require("./config");

module.exports = {
    /**
     * Construye el panel público para que los soldados soliciten su ascenso tras la ceremonia.
     */
    buildPromotionPublicPanel(isOpen = false) {
        const embed = new EmbedBuilder()
            .setTitle("🎖️ FUERZAS MILITARES — SOLICITUD DE ASIGNACIÓN DE ASCENSOS")
            .setDescription(
                "Bienvenido al centro institucional de acreditación de ascensos.\n\n" +
                "Si fuiste promovido en la más reciente **Ceremonia Militar de Ascensos**, " +
                "utiliza el botón inferior para solicitar la homologación y reflejo de tus nuevos grados y roles institucionales en Discord.\n\n" +
                "**INSTRUCCIONES Y REQUISITOS:**\n" +
                "• Tu nombre debe figurar en la **Orden del Día** emitida por el Alto Mando.\n" +
                "• Proporciona el rango exacto otorgado y el superior que presidió el acto.\n" +
                "• Una vez radicada, tu solicitud será revisada y validada por el Alto Mando."
            )
            .setColor(isOpen ? config.colors.primary : config.colors.danger)
            .addFields(
                {
                    name: "📡 Estado de la Recepción",
                    value: isOpen
                        ? "🟢 **VENTANA ABIERTA:** Recepción activa para solicitudes post-ceremonia."
                        : "🔴 **VENTANA CERRADA:** En espera de la próxima Ceremonia Militar.",
                    inline: false
                },
                {
                    name: "⚖️ Advertencia Disciplinaria",
                    value: "La solicitud de rangos no autorizados en ceremonia constituye falta grave sancionable.",
                    inline: false
                }
            )
            .setFooter({ text: "Dirección de Personal y Escalafón Militar • Ejército Nacional" })
            .setTimestamp();

        if (config.shieldUrl) {
            embed.setThumbnail(config.shieldUrl);
        }

        const button = new ButtonBuilder()
            .setCustomId("PROMO_SOLICITAR_ASCENSO")
            .setLabel("🎖️ Solicitar Reflejo de Ascenso")
            .setStyle(isOpen ? ButtonStyle.Success : ButtonStyle.Secondary);

        const row = new ActionRowBuilder().addComponents(button);

        return { embed, components: [row] };
    },

    /**
     * Modal interactivo para que el soldado complete sus datos de ascenso.
     */
    buildPromotionModal(currentRankName = "Soldado") {
        const modal = new ModalBuilder()
            .setCustomId("PROMO_MODAL_SOLICITUD")
            .setTitle("Solicitud Oficial de Ascenso");

        const rankInput = new TextInputBuilder()
            .setCustomId("claimed_rank")
            .setLabel("Rango Otorgado en Ceremonia")
            .setPlaceholder("Ej. Cabo Segundo / Sargento Segundo / Subteniente")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(60);

        const authorizedInput = new TextInputBuilder()
            .setCustomId("authorized_by")
            .setLabel("Superior / Oficial que Presidió")
            .setPlaceholder("Ej. Mayor General Pérez / Coronel Gómez")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(80);

        const dateInput = new TextInputBuilder()
            .setCustomId("ceremony_date")
            .setLabel("Fecha de la Ceremonia")
            .setPlaceholder("DD/MM/AAAA (Ej. 30/11/2026)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(30);

        const evidenceInput = new TextInputBuilder()
            .setCustomId("evidence")
            .setLabel("Evidencia / Enlace / Orden del Día")
            .setPlaceholder("Indica el número de orden o enlace de captura (Opcional)")
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(false)
            .setMaxLength(400);

        modal.addComponents(
            new ActionRowBuilder().addComponents(rankInput),
            new ActionRowBuilder().addComponents(authorizedInput),
            new ActionRowBuilder().addComponents(dateInput),
            new ActionRowBuilder().addComponents(evidenceInput)
        );

        return modal;
    },

    /**
     * Embed de despacho militar enviado al canal del Alto Mando (#gestion-ascensos).
     */
    buildDispatchEmbed(request, resolvedRank = null, outcome = null) {
        const isPending = request.status === "PENDIENTE";
        const isApproved = request.status === "APROBADO";

        let color = config.colors.warning;
        let statusText = "🟡 PENDIENTE DE REVISIÓN";

        if (isApproved) {
            color = config.colors.success;
            statusText = "🟢 APROBADO Y APLICADO";
        } else if (request.status === "RECHAZADO") {
            color = config.colors.danger;
            statusText = "🔴 RECHAZADO";
        }

        const embed = new EmbedBuilder()
            .setTitle(`📋 DESPACHO MILITAR: SOLICITUD DE ASCENSO #${request.id}`)
            .setDescription(`Se ha radicado una solicitud de asignación de grado para verificación del Alto Mando.`)
            .setColor(color)
            .addFields(
                {
                    name: "👤 Efectivo Militar",
                    value: `• <@${request.user_id}> (\`${request.user_tag}\`)\n• ID: \`${request.user_id}\``,
                    inline: true
                },
                {
                    name: "🎖️ Situación de Rango",
                    value: `• **Rango Actual:** ${resolvedRank?.rank || request.current_rank || "Sin registro"}\n• **Rango Solicitado:** **${request.claimed_rank}**`,
                    inline: true
                },
                {
                    name: "📜 Datos del Acto",
                    value: `• **Presidido por:** ${request.authorized_by}\n• **Fecha Ceremonia:** ${request.ceremony_date}`,
                    inline: false
                }
            )
            .setFooter({ text: "Sistema de Ascensos • Estado Mayor" })
            .setTimestamp(Number(request.created_at) || Date.now());

        if (request.evidence) {
            embed.addFields({
                name: "📎 Evidencia Aportada",
                value: request.evidence,
                inline: false
            });
        }

        embed.addFields({
            name: "📊 Estado del Trámite",
            value: `**${statusText}**`,
            inline: false
        });

        if (outcome?.action === "APROBADO" || isApproved) {
            embed.addFields({
                name: "✅ Resolución del Alto Mando",
                value: `• **Aprobado por:** ${request.reviewed_by_tag ? `@${request.reviewed_by_tag}` : `<@${request.reviewed_by}>`}\n` +
                    `• **Rol Asignado:** ${outcome?.newRoleName || (request.new_role_id ? `<@&${request.new_role_id}>` : request.claimed_rank)}\n` +
                    (outcome?.removedRoleName || request.removed_role_id ? `• **Rol Anterior Retirado:** ${outcome?.removedRoleName || `<@&${request.removed_role_id}>`}\n` : "") +
                    `• **Fecha Resolución:** <t:${Math.floor((Number(request.reviewed_at) || Date.now()) / 1000)}:f>`,
                inline: false
            });
        } else if (outcome?.action === "RECHAZADO" || request.status === "RECHAZADO") {
            embed.addFields({
                name: "❌ Resolución del Alto Mando",
                value: `• **Rechazado por:** ${request.reviewed_by_tag ? `@${request.reviewed_by_tag}` : `<@${request.reviewed_by}>`}\n` +
                    `• **Motivo:** ${outcome?.reason || request.rejection_reason || "No especificado"}\n` +
                    `• **Fecha Resolución:** <t:${Math.floor((Number(request.reviewed_at) || Date.now()) / 1000)}:f>`,
                inline: false
            });
        }

        // Botones de acción para el Alto Mando
        const row = new ActionRowBuilder();

        if (isPending) {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`PROMO_MANAGE:${request.id}`)
                    .setLabel("Gestionar Ascenso")
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji("🎖️"),
                new ButtonBuilder()
                    .setCustomId(`PROMO_REJECT:${request.id}`)
                    .setLabel("Rechazar")
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji("✖️")
            );
        } else {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`PROMO_DONE:${request.id}`)
                    .setLabel(isApproved ? "Ascenso Aplicado" : "Solicitud Rechazada")
                    .setStyle(isApproved ? ButtonStyle.Success : ButtonStyle.Secondary)
                    .setDisabled(true)
            );
        }

        return { embed, components: [row] };
    },

    /**
     * Interfaz interactiva para que el Alto Mando seleccione el nuevo rol y retire el anterior.
     */
    buildManagementControls(request, resolvedRank = null) {
        const embed = new EmbedBuilder()
            .setTitle(`🎖️ Gestión de Ascenso — Solicitud #${request.id}`)
            .setDescription(
                `Selecciona los roles de Discord para el efectivo militar <@${request.user_id}>:\n\n` +
                `• **Rango Solicitado:** \`${request.claimed_rank}\`\n` +
                `• **Rango Actual Detectado:** \`${resolvedRank?.rank || request.current_rank || "Recluta"}\`\n\n` +
                `**Instrucciones:**\n` +
                `1. En el **primer menú**, selecciona el **Nuevo Rol de Rango** que recibirá.\n` +
                `2. En el **segundo menú (opcional)**, selecciona el **Rol Anterior a Retirar**.\n` +
                `3. Pulsa el botón **Confirmar y Aplicar Ascenso**.`
            )
            .setColor(config.colors.primary);

        // Menú 1: Seleccionar nuevo rol a otorgar
        const newRoleSelect = new RoleSelectMenuBuilder()
            .setCustomId(`PROMO_SELECT_NEW:${request.id}`)
            .setPlaceholder("1. Selecciona el Nuevo Rol de Rango a otorgar...")
            .setMinValues(1)
            .setMaxValues(1);

        // Menú 2: Seleccionar rol anterior a retirar
        const removeRoleSelect = new RoleSelectMenuBuilder()
            .setCustomId(`PROMO_SELECT_REMOVE:${request.id}`)
            .setPlaceholder("2. (Opcional) Selecciona el Rol Anterior a retirar...")
            .setMinValues(0)
            .setMaxValues(1);

        // Botón de confirmación
        const confirmBtn = new ButtonBuilder()
            .setCustomId(`PROMO_CONFIRM_APPLY:${request.id}`)
            .setLabel("Confirmar y Aplicar Ascenso")
            .setStyle(ButtonStyle.Success)
            .setEmoji("✅");

        const cancelBtn = new ButtonBuilder()
            .setCustomId(`PROMO_CANCEL_MANAGE:${request.id}`)
            .setLabel("Cancelar")
            .setStyle(ButtonStyle.Secondary);

        const row1 = new ActionRowBuilder().addComponents(newRoleSelect);
        const row2 = new ActionRowBuilder().addComponents(removeRoleSelect);
        const row3 = new ActionRowBuilder().addComponents(confirmBtn, cancelBtn);

        return {
            embed,
            components: [row1, row2, row3]
        };
    },

    /**
     * Modal para registrar motivo de rechazo de ascenso.
     */
    buildRejectModal(requestId) {
        const modal = new ModalBuilder()
            .setCustomId(`PROMO_MODAL_REJECT:${requestId}`)
            .setTitle("Rechazar Solicitud de Ascenso");

        const reasonInput = new TextInputBuilder()
            .setCustomId("reason")
            .setLabel("Motivo Oficial del Rechazo")
            .setPlaceholder("Ej. El efectivo no figura en la Orden del Día de la ceremonia.")
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(300);

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        return modal;
    },

    /**
     * Embed de notificación enviado al soldado cuando su trámite concluye.
     */
    buildPromotionNotificationToSoldier(request, outcome, details = {}) {
        const isApproved = outcome === "APROBADO";

        const embed = new EmbedBuilder()
            .setTitle(isApproved ? "🎖️ NOTIFICACIÓN OFICIAL: ASCENSO APROBADO" : "📋 NOTIFICACIÓN OFICIAL: SOLICITUD DE ASCENSO RECHAZADA")
            .setColor(isApproved ? config.colors.success : config.colors.danger)
            .setTimestamp();

        if (isApproved) {
            embed.setDescription(
                `Estimado efectivo militar,\n\n` +
                `Tu solicitud de ascenso correspondiente a la Ceremonia Militar ha sido **APROBADA** por el Alto Mando.\n\n` +
                `• **Nuevo Rango Asignado:** **${details.newRoleName || request.claimed_rank}**\n` +
                `• **Acreditado por:** ${details.reviewerTag || "Alto Mando"}\n\n` +
                `Tus roles institucionales y ficha militar han sido actualizados en el sistema. ¡Felicitaciones por tu nuevo grado y servicio a la patria!`
            );
        } else {
            embed.setDescription(
                `Estimado efectivo militar,\n\n` +
                `Tu solicitud de ascenso para el rango **${request.claimed_rank}** ha sido **RECHAZADA** por el Alto Mando.\n\n` +
                `• **Motivo Oficial:** ${details.reason || "No especificado"}\n` +
                `• **Revisado por:** ${details.reviewerTag || "Alto Mando"}\n\n` +
                `Si consideras que existe un error administrativo, comunícate con tu oficial de compañía o presenta la constancia correspondiente.`
            );
        }

        return embed;
    }
};
