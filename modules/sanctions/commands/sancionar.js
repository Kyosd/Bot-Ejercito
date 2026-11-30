// modules/sanctions/commands/sancionar.js
"use strict";

const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    StringSelectMenuBuilder,
    PermissionFlagsBits
} = require("discord.js");

const service = require("../service");
const embeds = require("../embeds");
const logSanction = require("../logs");
const coreConfig = require("../../../core/config");
const { permissionManager } = require("../../../core/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("sancionar")
        .setDescription("Régimen disciplinario militar institucional (Llamados de atención, multas y advertencias)")
        .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages)
        // 1. SUBCOMANDO: APLICAR MEDIDA DISCIPLINARIA (4 NIVELES)
        .addSubcommand(sub =>
            sub
                .setName("aplicar")
                .setDescription("Registra una medida disciplinaria oficial a un efectivo militar")
                .addUserOption(opt =>
                    opt
                        .setName("soldado")
                        .setDescription("Efectivo militar a sancionar")
                        .setRequired(true)
                )
                .addStringOption(opt =>
                    opt
                        .setName("nivel")
                        .setDescription("Nivel de la falta según el escalafón disciplinario")
                        .setRequired(true)
                        .addChoices(
                            { name: "1. Llamado de Atención (Preventivo, 0/3, multa hasta 20%)", value: "LLAMADO" },
                            { name: "2. 1/3 Advertencia (Falta Leve, multa hasta 40%)", value: "ADV_1" },
                            { name: "3. 2/3 Advertencia (Falta Moderada, multa hasta 50%, obs. 1 sem)", value: "ADV_2" },
                            { name: "4. 3/3 Advertencia (Falta Grave, multa hasta 100%, Expulsión y Cúpula)", value: "ADV_3" }
                        )
                )
                .addStringOption(opt =>
                    opt
                        .setName("razon")
                        .setDescription("Infracción o motivo oficial de la medida")
                        .setRequired(true)
                )
                .addIntegerOption(opt =>
                    opt
                        .setName("multa")
                        .setDescription("Porcentaje de multa económica (sujeta a la gravedad del nivel)")
                        .setMinValue(0)
                        .setMaxValue(100)
                        .setRequired(false)
                )
                .addIntegerOption(opt =>
                    opt
                        .setName("degradacion")
                        .setDescription("Degradación de rangos (para 2/3 o 3/3)")
                        .setRequired(false)
                        .addChoices(
                            { name: "Degradar 1 Rango", value: 1 },
                            { name: "Degradar 2 Rangos", value: 2 }
                        )
                )
                .addStringOption(opt =>
                    opt
                        .setName("pruebas")
                        .setDescription("Enlaces o capturas de prueba de la infracción")
                        .setRequired(false)
                )
                .addStringOption(opt =>
                    opt
                        .setName("observaciones")
                        .setDescription("Observaciones adicionales o directrices del oficial")
                        .setRequired(false)
                )
        )
        // 2. SUBCOMANDO: CONFIGURAR ROLES DISCIPLINARIOS DESDE DISCORD
        .addSubcommand(sub =>
            sub
                .setName("roles")
                .setDescription("Configura o consulta los 5 roles disciplinarios (separador, llamado y advertencias)")
                .addRoleOption(opt =>
                    opt
                        .setName("separador")
                        .setDescription("Rol separador decorativo (ej. /////advertencias//////)")
                        .setRequired(false)
                )
                .addRoleOption(opt =>
                    opt
                        .setName("llamado")
                        .setDescription("Rol para llamados de atención")
                        .setRequired(false)
                )
                .addRoleOption(opt =>
                    opt
                        .setName("adv1")
                        .setDescription("Rol para 1/3 de advertencia")
                        .setRequired(false)
                )
                .addRoleOption(opt =>
                    opt
                        .setName("adv2")
                        .setDescription("Rol para 2/3 de advertencia")
                        .setRequired(false)
                )
                .addRoleOption(opt =>
                    opt
                        .setName("adv3")
                        .setDescription("Rol para 3/3 de advertencia")
                        .setRequired(false)
                )
        ),

    async execute(bot, interaction) {
        const subcmd = interaction.options.getSubcommand();
        const mod = bot.modules.sanctions;
        const cfg = mod?.config || require("../config");
        const generalMember = interaction.member;

        // ============================================================
        // 1. SUBCOMANDO: ROLES
        // ============================================================
        if (subcmd === "roles") {
            const auth = await permissionManager.canExecute(generalMember, "sancionar_roles");
            if (!auth.ok && !coreConfig.isGeneral(generalMember)) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> No dispones de autorización administrativa para configurar los roles disciplinarios.\n*Detalle:* ${auth.reason}`,
                    ephemeral: true
                });
            }

            const separadorOpt = interaction.options.getRole("separador");
            const llamadoOpt = interaction.options.getRole("llamado");
            const adv1Opt = interaction.options.getRole("adv1");
            const adv2Opt = interaction.options.getRole("adv2");
            const adv3Opt = interaction.options.getRole("adv3");

            // Si se pasa algún rol, actualizar
            const hasUpdates = separadorOpt || llamadoOpt || adv1Opt || adv2Opt || adv3Opt;
            if (hasUpdates) {
                const currentRoles = await cfg.getRoles(bot.db);
                if (separadorOpt) currentRoles.separator = separadorOpt.id;
                if (llamadoOpt) currentRoles.call = llamadoOpt.id;
                if (adv1Opt) currentRoles.adv1 = adv1Opt.id;
                if (adv2Opt) currentRoles.adv2 = adv2Opt.id;
                if (adv3Opt) currentRoles.adv3 = adv3Opt.id;

                await cfg.saveRoles(bot.db, currentRoles);
            }

            const updatedRoles = await cfg.getRoles(bot.db);
            const embed = embeds.rolesConfigEmbed(updatedRoles, interaction.guild);

            return interaction.reply({
                content: hasUpdates ? "<:check:1563959567191244892> **Roles disciplinarios actualizados exitosamente en base de datos.**" : undefined,
                embeds: [embed],
                ephemeral: true
            });
        }

        // ============================================================
        // 2. SUBCOMANDO: APLICAR MEDIDA DISCIPLINARIA
        // ============================================================
        if (subcmd === "aplicar") {
            const auth = await permissionManager.canExecute(generalMember, "sancionar");
            if (!auth.ok && !coreConfig.isGeneral(generalMember)) {
                return interaction.reply({
                    content: `<a:warning:1565451290367107092> No tienes rango o autorización para usar el sistema disciplinario.\n*Detalle:* ${auth.reason}`,
                    ephemeral: true
                });
            }

            const targetUser = interaction.options.getUser("soldado");
            const levelId = interaction.options.getString("nivel");
            const reason = interaction.options.getString("razon");
            const fineInput = interaction.options.getInteger("multa") ?? 0;
            const demotionInput = interaction.options.getInteger("degradacion") ?? 0;
            const evidence = interaction.options.getString("pruebas") || "No proporcionadas";
            const observations = interaction.options.getString("observaciones") || null;

            const soldierId = targetUser.id;
            const soldierTag = `<@${soldierId}>`;
            const generalId = generalMember.id;
            const generalTag = `<@${generalId}>`;
            const now = Date.now();

            const levelDef = cfg.LEVELS[levelId] || cfg.LEVELS.ADV_1;

            // Validación de tope de multa según la gravedad del nivel
            if (fineInput > levelDef.maxFine) {
                return interaction.reply({
                    content: `<:forbidden:1568246186702274733> La multa ingresada (**${fineInput}%**) excede el tope máximo permitido para **${levelDef.name}** (Máximo: **${levelDef.maxFine}%**).`,
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            const result = await service.applyDisciplinaryMeasure(bot, {
                guild: interaction.guild,
                soldierId,
                soldierTag,
                levelId,
                reason,
                evidence,
                observations,
                finePercentage: fineInput,
                demotionRanks: demotionInput,
                issuedBy: generalId,
                issuedByTag: generalMember.user.tag
            });

            if (result.alreadyAtLimit) {
                return interaction.editReply({
                    content: `ℹ️ ${soldierTag} ya alcanzó **3/3 advertencias** y se encuentra actualmente dado de **BAJA** institucional.`
                });
            }

            // Publicar boletín disciplinario en #sanciones
            const sanctionsChannelId = cfg.sanctionsChannel || coreConfig.channels.sanctions;
            if (sanctionsChannelId) {
                const sanctionsChannel = await bot.client.channels.fetch(sanctionsChannelId).catch(() => null);
                if (sanctionsChannel?.isTextBased()) {
                    const noticeEmbed = embeds.sanctionNoticeEmbed(result, {
                        soldierId,
                        soldierTag,
                        reason,
                        evidence,
                        observations,
                        generalTag,
                        timestamp: now
                    });
                    await sanctionsChannel.send({ embeds: [noticeEmbed] }).catch(() => null);
                }
            }

            // Notificar al soldado por DM
            try {
                let dmText = `📋 **EXPEDIENTE DISCIPLINARIO MILITAR — EJÉRCITO NACIONAL**\n\n` +
                    `Se ha registrado la siguiente medida en tu hoja de servicios:\n` +
                    `• **Nivel:** **${levelDef.name}**\n` +
                    `• **Motivo:** ${reason}\n` +
                    (result.finePercentage > 0 ? `• **Multa económica:** **${result.finePercentage}%**\n` : "") +
                    (result.observationUntil ? `• **Estado de Observación:** Hasta <t:${Math.floor(result.observationUntil / 1000)}:f>\n` : "") +
                    (result.demotionResult ? `• **Degradación:** Pasas de **${result.demotionResult.oldRank}** a **${result.demotionResult.newRank}**\n` : "") +
                    (result.autoDischarged ? `• **Sentencia:** **EXPULSIÓN / BAJA INSTITUCIONAL** y veto aplicado.\n` : "") +
                    `• **Oficial Instructor:** ${generalTag}\n\n` +
                    `*Acata las directrices de la superioridad para evitar sanciones mayores.*`;

                await targetUser.send(dmText).catch(() => null);
            } catch (_) {}

            // Auditoría interna
            await logSanction(
                bot,
                result.isCourtMartial ? "baja_automatica_3_advertencias" : "sanción_creada",
                generalId,
                soldierId,
                `${levelDef.name} — ${reason}${result.finePercentage > 0 ? ` [Multa: ${result.finePercentage}%]` : ""}`
            );

            // Botones de gestión rápida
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

            let confirmationMsg = `<:check:1563959567191244892> **${levelDef.name} aplicada exitosamente a ${soldierTag}.**\n`;
            if (levelDef.isWarning) {
                confirmationMsg += `• **Acumulación de advertencias:** \`${result.newWarning}/3\`\n`;
            }
            if (result.finePercentage > 0) {
                confirmationMsg += `• **Multa económica:** **${result.finePercentage}%**\n`;
            }
            if (result.demotionResult) {
                confirmationMsg += `• **Degradación aplicada:** **${result.demotionResult.oldRank}** ➔ **${result.demotionResult.newRank}**\n`;
            }
            if (result.observationUntil) {
                confirmationMsg += `• **Periodo de observación:** Hasta <t:${Math.floor(result.observationUntil / 1000)}:f>\n`;
            }
            if (result.autoDischarged) {
                confirmationMsg += `• 🚨 **EXPULSIÓN / BAJA AUTOMÁTICA EJECUTADA.** Roles institucionales retirados y veto aplicado.\n`;
            }

            return interaction.editReply({
                content: confirmationMsg,
                components: [buttons, menu]
            });
        }
    }
};
