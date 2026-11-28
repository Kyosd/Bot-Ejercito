// modules/sanctions/commands/sancionar.js
"use strict";

const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    StringSelectMenuBuilder,
    EmbedBuilder
} = require("discord.js");

const service = require("../service");
const logSanction = require("../logs");
const coreConfig = require("../../../core/config");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("sancionar")
        .setDescription("Registrar una medida disciplinaria (llamado de atención o advertencia) a un soldado")
        .addUserOption(opt =>
            opt.setName("soldado")
                .setDescription("Soldado a sancionar")
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName("razon")
                .setDescription("Razón oficial de la medida disciplinaria")
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName("tipo")
                .setDescription("Nivel disciplinario (por defecto: Advertencia)")
                .setRequired(false)
                .addChoices(
                    { name: "Advertencia (1/3 - 3/3)", value: "WARNING" },
                    { name: "Llamado de atención (preventivo)", value: "LLAMADO_ATENCION" }
                )
        )
        .addStringOption(opt =>
            opt.setName("pruebas")
                .setDescription("Enlaces o pruebas de la infracción")
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName("observaciones")
                .setDescription("Observaciones adicionales opcionales")
                .setRequired(false)
        ),

    async execute(bot, interaction) {
        const mod = bot.modules.sanctions;
        const cfg = mod.config || {};
        const generalMember = interaction.member;

        // ============================
        // VALIDACIÓN DE PERMISOS
        // ============================
        if (!coreConfig.isGeneral(generalMember)) {
            return interaction.reply({
                content: "<a:warning:1565451290367107092> No tienes rango de mando para usar el sistema disciplinario.",
                ephemeral: true
            });
        }

        // ============================
        // DATOS DE LA MEDIDA DISCIPLINARIA
        // ============================
        const target = interaction.options.getUser("soldado");
        const reason = interaction.options.getString("razon");
        const tipo = interaction.options.getString("tipo") || "WARNING";
        const evidence = interaction.options.getString("pruebas") || "No proporcionadas";
        const observations = interaction.options.getString("observaciones") || null;

        const soldierId = target.id;
        const soldierTag = `<@${soldierId}>`;
        const generalId = generalMember.id;
        const generalTag = `<@${generalId}>`;
        const now = Date.now();

        const sanctionsChannelId = cfg.sanctionsChannel || coreConfig.channels.sanctions;

        // ============================================================
        // NIVEL 1: LLAMADO DE ATENCIÓN (MEDIDA PREVENTIVA)
        // ============================================================
        if (tipo === "LLAMADO_ATENCION") {
            await service.recordCallOfAttention(bot, {
                soldier_id: soldierId,
                soldier_tag: soldierTag,
                reason,
                evidence,
                observations,
                issued_by: generalId,
                issued_by_tag: generalTag,
                timestamp: now
            });

            if (sanctionsChannelId) {
                const sanctionsChannel = await bot.client.channels.fetch(sanctionsChannelId).catch(() => null);
                if (sanctionsChannel?.isTextBased()) {
                    const callEmbed = new EmbedBuilder()
                        .setColor(cfg.colors?.warning || "#c29d2a")
                        .setTitle("📌 LLAMADO DE ATENCIÓN PREVENTIVO")
                        .setDescription(
                            `**Integrante:** ${soldierTag} (${soldierId})\n` +
                            `**Motivo:** ${reason}\n` +
                            (observations ? `**Observaciones:** ${observations}\n` : "") +
                            `**Pruebas:** ${evidence}\n` +
                            `**Oficial instructor:** ${generalTag}\n` +
                            `**Fecha:** <t:${Math.floor(now / 1000)}:F>`
                        )
                        .setFooter({ text: "Medida Preventiva • No suma advertencias disciplinarias" })
                        .setTimestamp(now);
                    coreConfig.applyInstitutionThumbnail(callEmbed);
                    await sanctionsChannel.send({ embeds: [callEmbed] }).catch(() => null);
                }
            }

            await target.send(
                `📌 **Llamado de atención preventivo — Ejército Nacional**\n\n` +
                `• **Motivo:** ${reason}\n` +
                (observations ? `• **Observaciones:** ${observations}\n` : "") +
                `• **Oficial instructor:** ${generalTag}\n` +
                `• *Esta medida es preventiva y no cuenta como advertencia (0/3).*`
            ).catch(() => null);

            return interaction.reply({
                content: `📌 **Llamado de atención registrado para ${soldierTag}.** (Medida preventiva; no suma advertencias).`,
                ephemeral: true
            });
        }

        // ============================================================
        // NIVELES 2-4: ADVERTENCIAS (1/3, 2/3, 3/3 + BAJA AUTOMÁTICA)
        // ============================================================
        const result = await service.applyWarningWithAutoDischarge(bot, {
            guild: interaction.guild,
            soldierId,
            soldierTag,
            reason,
            evidence,
            observations,
            issuedBy: generalId,
            issuedByTag: generalTag
        });

        if (result.alreadyAtLimit) {
            return interaction.reply({
                content: `ℹ️ ${soldierTag} ya alcanzó **3/3 advertencias** y se encuentra dado de **BAJA**. No se duplicó la baja ni el veto.`,
                ephemeral: true
            });
        }

        const newWarning = result.newWarning;
        const isCourtMartial = newWarning >= 3;

        if (sanctionsChannelId) {
            const sanctionsChannel = await bot.client.channels.fetch(sanctionsChannelId).catch(() => null);

            if (sanctionsChannel?.isTextBased()) {
                const sanctionEmbed = new EmbedBuilder()
                    .setColor(isCourtMartial ? coreConfig.colors.danger : (cfg.colors?.warning || "#ffaa00"))
                    .setTitle(
                        isCourtMartial
                            ? "<a:siren:1565823848610406523> EXPEDIENTE DISCIPLINARIO — BAJA AUTOMÁTICA (3/3)"
                            : "<a:write:1563959662003622014> REPORTE DE SANCIÓN MILITAR"
                    )
                    .setDescription(
                        `<:prohibition:1565457686806397093> **Agente Sancionado:** ${soldierTag} (${soldierId})\n` +
                        `<a:read:1563965558884671638> **Motivo:** ${reason}\n` +
                        (observations ? `📝 **Observaciones:** ${observations}\n` : "") +
                        `<a:alert:1565453809038262432> **Advertencia:** \`${newWarning}/3\` ${isCourtMartial ? "**[LÍMITE ALCANZADO — BAJA AUTOMÁTICA]**" : ""}\n` +
                        (result.vetoEndDate ? `🚫 **Veto temporal:** 1 mes calendario (hasta <t:${Math.floor(result.vetoEndDate / 1000)}:F>)\n` : "") +
                        `<:add:1568244060521762838> **Pruebas:** ${evidence}\n` +
                        `<:rank:1567997890356445373> **Oficial Instructor:** ${generalTag}\n` +
                        `<:calendar:1568245191146602537> **Fecha:** <t:${Math.floor(now / 1000)}:F>`
                    )
                    .setFooter({
                        text: isCourtMartial
                            ? "SENTENCIA: Baja automática y veto temporal de 1 mes calendario."
                            : "Reglamento Disciplinario Militar"
                    })
                    .setTimestamp(now);

                coreConfig.applyInstitutionThumbnail(sanctionEmbed);
                await sanctionsChannel.send({ embeds: [sanctionEmbed] }).catch(() => null);
            }
        }

        await logSanction(
            bot,
            isCourtMartial ? "baja_automatica_3_advertencias" : "sanción_creada",
            generalId,
            soldierId,
            `Advertencia ${newWarning}/3 — ${reason}${isCourtMartial ? " [BAJA AUTOMÁTICA Y VETO 1 MES APLICADOS]" : ""}`
        );

        const buttons = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`san_view_${soldierId}`)
                .setLabel("Ver advertencias")
                .setStyle(1),
            new ButtonBuilder()
                .setCustomId(`confirm_delete_last_${soldierId}`)
                .setLabel("Anular última")
                .setStyle(2),
            new ButtonBuilder()
                .setCustomId(`confirm_reset_${soldierId}`)
                .setLabel("Anular advertencias")
                .setStyle(4),
            new ButtonBuilder()
                .setCustomId("san_close")
                .setLabel("Cerrar")
                .setStyle(2)
        );

        const menu = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`san_menu_${soldierId}`)
                .setPlaceholder("Selecciona una opción del expediente")
                .addOptions([
                    { label: "Lista general de sancionados", value: "list" },
                    { label: "Historial completo del soldado", value: "history" },
                    { label: "Ver auditoría de logs", value: "logs" }
                ])
        );

        return interaction.reply({
            content:
                `<a:check:1563959567191244892> **Advertencia ${newWarning}/3 registrada correctamente para ${soldierTag}.**` +
                (result.autoDischarged
                    ? `\n<a:siren:1565823848610406523> **BAJA AUTOMÁTICA EJECUTADA:** Roles retirados, estado cambiado a \`BAJA\` y veto temporal de 1 mes calendario aplicado (hasta <t:${Math.floor(result.vetoEndDate / 1000)}:F>).`
                    : ""),
            components: [buttons, menu],
            ephemeral: true
        });
    }
};
