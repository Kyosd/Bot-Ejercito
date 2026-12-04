// modules/personnel/events/interaction.js
"use strict";

const {
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    EmbedBuilder
} = require("discord.js");

const coreConfig = require("../../../core/config");
const service = require("../service");
const ui = require("../ui");
const state = require("../state");

module.exports = {
    name: "interactionCreate",

    async execute(bot, interaction) {
        if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) {
            return;
        }

        const id = interaction.customId || "";
        if (!id.startsWith("PERS_")) return;

        // Validación estricta de permisos en TODAS las interacciones del módulo
        const { permissionMiddleware } = require("../../../core/permissions");
        const auth = await permissionMiddleware.guardInteraction(interaction, "personal");
        if (!auth.ok) return;

        const userKey = interaction.user.id;

        try {
            // Paginación
            if (interaction.isButton() && id.startsWith("PERS_PAGE_")) {
                const page = Math.max(1, Number(id.replace("PERS_PAGE_", "")) || 1);
                const filters = state.setFilterState(userKey, { page });
                await interaction.deferUpdate();
                const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
                return interaction.editReply(ui.buildListView(members, role, filters));
            }

            // Limpiar filtros / Actualizar / Volver al panel
            if (interaction.isButton() && (id === "PERS_CLEAR_FILTERS" || id === "PERS_REFRESH" || id === "PERS_BACK_PANEL")) {
                const filters = id === "PERS_CLEAR_FILTERS"
                    ? state.setFilterState(userKey, { page: 1, division: "ALL", rank: "ALL", search: "" })
                    : state.getFilterState(userKey);
                await interaction.deferUpdate();
                const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
                return interaction.editReply(ui.buildListView(members, role, filters));
            }

            // Filtro de división
            if (interaction.isStringSelectMenu() && id === "PERS_FILTER_DIV") {
                const division = interaction.values[0] || "ALL";
                const filters = state.setFilterState(userKey, { page: 1, division });
                await interaction.deferUpdate();
                const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
                return interaction.editReply(ui.buildListView(members, role, filters));
            }

            // Filtro de rango
            if (interaction.isStringSelectMenu() && id === "PERS_FILTER_RANK") {
                const rank = interaction.values[0] || "ALL";
                const filters = state.setFilterState(userKey, { page: 1, rank });
                await interaction.deferUpdate();
                const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
                return interaction.editReply(ui.buildListView(members, role, filters));
            }

            // Abrir modal de búsqueda
            if (interaction.isButton() && id === "PERS_SEARCH_OPEN") {
                const modal = new ModalBuilder()
                    .setCustomId("PERS_SEARCH_MODAL")
                    .setTitle("Buscar Integrante");

                modal.addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("query")
                            .setLabel("Nombre IC, usuario, placa o ID")
                            .setPlaceholder("Ej: Duke, 2004, 123456...")
                            .setStyle(TextInputStyle.Short)
                            .setRequired(false)
                            .setMaxLength(60)
                    )
                );
                return interaction.showModal(modal);
            }

            if (interaction.isModalSubmit() && id === "PERS_SEARCH_MODAL") {
                const search = interaction.fields.getTextInputValue("query").trim();
                const filters = state.setFilterState(userKey, { page: 1, search });
                await interaction.deferUpdate();
                const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
                return interaction.editReply(ui.buildListView(members, role, filters));
            }

            // Seleccionar integrante del menú
            if (interaction.isStringSelectMenu() && id === "PERS_SELECT_MEMBER") {
                await interaction.deferUpdate();
                const targetUserId = interaction.values[0];
                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                return interaction.editReply(ui.buildMemberCard(snapshot));
            }

            // Consultar expediente rápido
            if (interaction.isButton() && id.startsWith("PERS_DOSSIER_")) {
                await interaction.deferReply({ ephemeral: true });
                const targetUserId = id.replace("PERS_DOSSIER_", "");
                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                const totalHoursRow = await bot.db.get("SELECT COALESCE(SUM(duration), 0) AS total FROM hours_sessions WHERE user_id = ?", [targetUserId]);
                const arrestsRow = await bot.db.get("SELECT COUNT(*) AS n FROM arrests WHERE soldier_id = ?", [targetUserId]);
                const suppliesRow = await bot.db.get("SELECT COALESCE(SUM(amount), 0) AS n FROM supplies WHERE soldier_id = ?", [targetUserId]);
                const totalMin = Number(totalHoursRow?.total || 0);

                const embed = new EmbedBuilder()
                    .setColor(coreConfig.colors.militaryGold)
                    .setTitle(`📁 EXPEDIENTE MILITAR — ${snapshot.displayName}`)
                    .setDescription(
                        `**Usuario:** <@${targetUserId}> (\`${targetUserId}\`)\n` +
                        `**Identificador:** ${snapshot.plate ? `\`[${snapshot.plate}] ${snapshot.displayName} ${snapshot.rankCode}\`` : "`Sin placa`"}\n` +
                        `**Rango:** ${snapshot.rank} ${snapshot.rankCode}\n` +
                        `**División:** ${snapshot.division}\n` +
                        `**Estado Institucional:** \`${snapshot.institutionalStatus}\`\n` +
                        `**Horas históricas:** \`${Math.floor(totalMin / 60)}h ${totalMin % 60}m\`\n` +
                        `**Arrestos históricos:** \`${Number(arrestsRow?.n || 0)}\`\n` +
                        `**Abastecimientos históricos:** \`${Number(suppliesRow?.n || 0)}\`\n` +
                        `**Advertencias activas:** \`${snapshot.warnings}/4\``
                    )
                    .setFooter({ text: "Comando de Personal • Expediente Consultado" })
                    .setTimestamp();
                coreConfig.applyInstitutionThumbnail(embed);

                return interaction.editReply({ embeds: [embed] });
            }

            // Consultar historial completo
            if (interaction.isButton() && id.startsWith("PERS_HISTORY_")) {
                await interaction.deferReply({ ephemeral: true });
                const targetUserId = id.replace("PERS_HISTORY_", "");
                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                const history = await service.getFullHistory(bot, targetUserId);
                return interaction.editReply({ embeds: [ui.buildHistoryEmbed(snapshot, history)] });
            }

            // Abrir modal para baja
            if (interaction.isButton() && id.startsWith("PERS_DISCHARGE_MODAL_")) {
                const targetUserId = id.replace("PERS_DISCHARGE_MODAL_", "");
                const modal = new ModalBuilder()
                    .setCustomId(`PERS_DISCHARGE_SUBMIT_${targetUserId}`)
                    .setTitle("Solicitar Baja Institucional");

                modal.addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("discharge_type")
                            .setLabel("Tipo de baja (VOLUNTARIA / ADMINISTRATIVA / DISCIPLINARIA)")
                            .setValue("ADMINISTRATIVA")
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                            .setMaxLength(30)
                    ),
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("discharge_reason")
                            .setLabel("Motivo oficial de la baja")
                            .setPlaceholder("Describe el motivo detallado...")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMaxLength(500)
                    )
                );
                return interaction.showModal(modal);
            }

            if (interaction.isModalSubmit() && id.startsWith("PERS_DISCHARGE_SUBMIT_")) {
                const targetUserId = id.replace("PERS_DISCHARGE_SUBMIT_", "");
                const rawType = interaction.fields.getTextInputValue("discharge_type").trim().toUpperCase();
                const dischargeType = ["VOLUNTARIA", "ADMINISTRATIVA", "DISCIPLINARIA"].includes(rawType)
                    ? rawType
                    : "ADMINISTRATIVA";
                const reason = interaction.fields.getTextInputValue("discharge_reason").trim();

                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                const token = state.createDischargeToken({
                    targetUserId,
                    dischargeType,
                    reason,
                    actorId: interaction.user.id
                });

                return interaction.reply({
                    ...ui.buildDischargeConfirmView(snapshot, dischargeType, reason, interaction.user, token),
                    ephemeral: true
                });
            }

            // Confirmar Baja
            if (interaction.isButton() && id.startsWith("PERS_CONFIRM_DISCHARGE_")) {
                const token = id.replace("PERS_CONFIRM_DISCHARGE_", "");
                const pending = state.consumeDischargeToken(token);
                if (!pending) {
                    return interaction.update({
                        content: "⏳ Esta confirmación expiró o ya fue procesada.",
                        embeds: [],
                        components: []
                    });
                }

                await interaction.deferUpdate();
                const res = await service.executeDischarge(bot, {
                    guild: interaction.guild,
                    targetUserId: pending.targetUserId,
                    actorId: interaction.user.id,
                    actorTag: interaction.user.tag || interaction.user.username,
                    reason: pending.reason,
                    dischargeType: pending.dischargeType
                });

                return interaction.editReply({
                    content: `✅ **Baja ejecutada correctamente** para <@${pending.targetUserId}>.\n• **Tipo:** \`${pending.dischargeType}\`\n• **Roles retirados:** \`${res.removedRoleIds.length}\`\n• **Estado actualizado:** \`BAJA\``,
                    embeds: [],
                    components: []
                });
            }

            if (interaction.isButton() && id === "PERS_CANCEL_CONFIRM") {
                return interaction.update({
                    content: "❌ Operación cancelada.",
                    embeds: [],
                    components: []
                });
            }

            // Modal Veto Temporal
            if (interaction.isButton() && id.startsWith("PERS_VETO_TEMP_MODAL_")) {
                const targetUserId = id.replace("PERS_VETO_TEMP_MODAL_", "");
                const modal = new ModalBuilder()
                    .setCustomId(`PERS_VETO_TEMP_SUBMIT_${targetUserId}`)
                    .setTitle("Aplicar Veto Temporal");

                modal.addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("days")
                            .setLabel("Duración en días (vacío = 1 mes calendario)")
                            .setPlaceholder("Ej: 15, 30, 60 (opcional)")
                            .setStyle(TextInputStyle.Short)
                            .setRequired(false)
                            .setMaxLength(5)
                    ),
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("reason")
                            .setLabel("Motivo del veto temporal")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMaxLength(500)
                    )
                );
                return interaction.showModal(modal);
            }

            if (interaction.isModalSubmit() && id.startsWith("PERS_VETO_TEMP_SUBMIT_")) {
                await interaction.deferUpdate();
                const targetUserId = id.replace("PERS_VETO_TEMP_SUBMIT_", "");
                const daysRaw = interaction.fields.getTextInputValue("days").trim();
                const reason = interaction.fields.getTextInputValue("reason").trim();
                const days = daysRaw ? parseInt(daysRaw, 10) : null;
                const now = Date.now();
                const endDate = (days && !Number.isNaN(days) && days > 0)
                    ? now + days * 24 * 60 * 60 * 1000
                    : service.addCalendarMonths(now, 1);

                await service.applyVeto(bot, {
                    guild: interaction.guild,
                    targetUserId,
                    actorId: interaction.user.id,
                    actorTag: interaction.user.tag || interaction.user.username,
                    vetoType: "TEMPORAL",
                    reason,
                    startDate: now,
                    endDate
                });

                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                return interaction.editReply(ui.buildMemberCard(snapshot));
            }

            // Modal Veto Permanente
            if (interaction.isButton() && id.startsWith("PERS_VETO_PERM_MODAL_")) {
                const targetUserId = id.replace("PERS_VETO_PERM_MODAL_", "");
                const modal = new ModalBuilder()
                    .setCustomId(`PERS_VETO_PERM_SUBMIT_${targetUserId}`)
                    .setTitle("Aplicar Veto Permanente");

                modal.addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("reason")
                            .setLabel("Motivo del veto permanente")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMaxLength(500)
                    )
                );
                return interaction.showModal(modal);
            }

            if (interaction.isModalSubmit() && id.startsWith("PERS_VETO_PERM_SUBMIT_")) {
                await interaction.deferUpdate();
                const targetUserId = id.replace("PERS_VETO_PERM_SUBMIT_", "");
                const reason = interaction.fields.getTextInputValue("reason").trim();

                await service.applyVeto(bot, {
                    guild: interaction.guild,
                    targetUserId,
                    actorId: interaction.user.id,
                    actorTag: interaction.user.tag || interaction.user.username,
                    vetoType: "PERMANENTE",
                    reason,
                    startDate: Date.now(),
                    endDate: null
                });

                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                return interaction.editReply(ui.buildMemberCard(snapshot));
            }

            // Modal Quitar Veto
            if (interaction.isButton() && id.startsWith("PERS_UNVETO_MODAL_")) {
                const targetUserId = id.replace("PERS_UNVETO_MODAL_", "");
                const modal = new ModalBuilder()
                    .setCustomId(`PERS_UNVETO_SUBMIT_${targetUserId}`)
                    .setTitle("Retirar Veto Institucional");

                modal.addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("reason")
                            .setLabel("Motivo del levantamiento del veto")
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(true)
                            .setMaxLength(500)
                    )
                );
                return interaction.showModal(modal);
            }

            if (interaction.isModalSubmit() && id.startsWith("PERS_UNVETO_SUBMIT_")) {
                await interaction.deferUpdate();
                const targetUserId = id.replace("PERS_UNVETO_SUBMIT_", "");
                const reason = interaction.fields.getTextInputValue("reason").trim();

                await service.liftVeto(bot, {
                    guild: interaction.guild,
                    targetUserId,
                    actorId: interaction.user.id,
                    actorTag: interaction.user.tag || interaction.user.username,
                    reason
                });

                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, targetUserId);
                return interaction.editReply(ui.buildMemberCard(snapshot));
            }
        } catch (err) {
            console.error("[personnel] Error en interacción:", err);
            const msg = "❌ Ocurrió un error procesando la operación de personal.";
            if (interaction.deferred && !interaction.replied) {
                await interaction.editReply({ content: msg, embeds: [], components: [] }).catch(() => null);
            } else if (!interaction.replied) {
                await interaction.reply({ content: msg, ephemeral: true }).catch(() => null);
            }
        }
    }
};
