"use strict";

const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
const { getWeekStart } = require("../../../core/week");
const { rankCodeFor, resolveMemberRank } = require("../../../core/identity");
const { permissionManager } = require("../../../core/permissions");
const suppliesService = require("../service");

const TIPOS = ["Munición", "Combustible", "Médico", "Equipo", "Carga mixta"];

module.exports = {
    data: new SlashCommandBuilder()
        .setName("abastecer")
        .setDescription("Registra un abastecimiento de carga en patrulla")
        .addStringOption(opt =>
            opt.setName("tipo")
                .setDescription("Tipo de abastecimiento")
                .setRequired(true)
                .addChoices(...TIPOS.map(t => ({ name: t, value: t })))
        )
        .addIntegerOption(opt =>
            opt.setName("cantidad")
                .setDescription("Unidades / cargas de referencia (el conteo suma 1 por cada abastecimiento)")
                .setRequired(true)
                .setMinValue(1)
        )
        .addIntegerOption(opt =>
            opt.setName("vehiculos")
                .setDescription("Cantidad de vehículos llenados en este abastecimiento")
                .setRequired(true)
                .setMinValue(0)
        )
        .addAttachmentOption(opt =>
            opt.setName("evidencia")
                .setDescription("Prueba del abastecimiento")
                .setRequired(true)
        )
        .addUserOption(opt =>
            opt.setName("soldado")
                .setDescription("Soldado que realizó el abastecimiento (por defecto tú)")
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName("detalle")
                .setDescription("Descripción de la carga o patrulla")
                .setMaxLength(900)
                .setRequired(false)
        ),

    async execute(bot, interaction) {
        const actor = interaction.options.getUser("soldado") || interaction.user;
        const isSelf = actor.id === interaction.user.id;

        await interaction.deferReply({ ephemeral: true });

        // Si se registra para otro soldado, verificar permiso específico configurable
        if (!isSelf) {
            const authOther = await permissionManager.canExecute(interaction.member, "abastecer_otro", { guild: interaction.guild });
            if (!authOther.ok) {
                return interaction.editReply({
                    content: `<:forbidden:1568246186702274733> No tienes autorización para registrar abastecimientos en nombre de otro efectivo.\n*Detalle:* ${authOther.reason}`
                });
            }
        }

        // CANDADO INSTITUCIONAL (Baja, Veto o Bloqueo)
        const personnelService = bot.modules?.personnel?.service;
        if (personnelService) {
            const block = await personnelService.isBlockedFromActivity(bot, actor.id);
            if (block.blocked) {
                return interaction.editReply({
                    content: `<:forbidden:1568246186702274733> **Acceso Denegado:** ${isSelf ? "Tu estado institucional actual impide" : `El estado de <@${actor.id}> impide`} registrar abastecimientos (${block.reason}).`
                });
            }
        }

        // CANDADO DE AUSENCIA MILITAR
        const absenceService = bot.modules?.absences?.service;
        if (absenceService) {
            const abs = await absenceService.isAbsent(bot, actor.id);
            if (abs) {
                const msg = isSelf
                    ? `<:forbidden:1568246186702274733> **Acceso Denegado:** Cuentas con un reporte de ausencia militar activo (${abs.reason}). No puedes registrar abastecimientos hasta que te reincorpores.`
                    : `<:forbidden:1568246186702274733> **Operación Denegada:** El soldado <@${actor.id}> tiene un reporte de ausencia militar activo (${abs.reason}).`;
                return interaction.editReply({ content: msg });
            }
        }

        const tipo = interaction.options.getString("tipo");
        const cantidad = interaction.options.getInteger("cantidad");
        const vehiculos = interaction.options.getInteger("vehiculos") ?? 0;
        const evidencia = interaction.options.getAttachment("evidencia");
        const detalle = interaction.options.getString("detalle") || "Abastecimiento de patrulla.";
        const now = Date.now();
        const db = bot.db;

        await db.run(
            `
            INSERT INTO supplies (soldier_id, soldier_tag, supply_type, amount, vehicles_filled, evidence, notes, logged_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [
                actor.id,
                actor.tag || actor.username,
                tipo,
                cantidad,
                vehiculos,
                evidencia.url,
                detalle,
                interaction.user.id,
                now
            ]
        );

        const weekStart = await getWeekStart(db);
        const weeklyRow = await db.get(
            "SELECT COUNT(*) AS n, COALESCE(SUM(vehicles_filled), 0) AS v FROM supplies WHERE soldier_id = ? AND created_at >= ?",
            [actor.id, weekStart]
        );
        const totalRow = await db.get(
            "SELECT COUNT(*) AS n, COALESCE(SUM(vehicles_filled), 0) AS v FROM supplies WHERE soldier_id = ?",
            [actor.id]
        );
        const weeklyCount = Number(weeklyRow?.n || 0);
        const weeklyVehicles = Number(weeklyRow?.v || 0);
        const totalCount = Number(totalRow?.n || 0);
        const totalVehicles = Number(totalRow?.v || 0);

        const profile = await db.get("SELECT display_name, plate, rank, rank_code FROM soldier_profiles WHERE user_id = ?", [actor.id]);
        const member = interaction.guild?.members.cache.get(actor.id)
            || await interaction.guild?.members.fetch(actor.id).catch(() => null);
        const resolved = resolveMemberRank(member);
        const code = resolved.code || profile?.rank_code || rankCodeFor(profile?.rank);

        const identity = profile?.plate
            ? `\`[${profile.plate}] ${profile.display_name || actor.username} ${code}\``
            : `<@${actor.id}>`;

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.success)
            .setTitle("<:inventory:1568241632489508945> ABASTECIMIENTO LOGÍSTICO REGISTRADO")
            .addFields(
                { name: "Soldado", value: `${identity}\n<@${actor.id}>`, inline: true },
                { name: "Tipo de Carga", value: `**${tipo}**`, inline: true },
                { name: "Vehículos / Carga", value: `**${vehiculos}** vehículo(s)\n*(Carga ref.: ${cantidad})*`, inline: true },
                { name: "Semanal", value: `**${weeklyCount}** abast. • **${weeklyVehicles}** veh.`, inline: true },
                { name: "Total histórico", value: `**${totalCount}** abast. • **${totalVehicles}** veh.`, inline: true },
                { name: "Detalles", value: String(detalle).slice(0, 1024), inline: false }
            )
            .setImage(evidencia.contentType?.startsWith("image/") ? evidencia.url : null)
            .setFooter({ text: `Registrado por: ${interaction.user.tag || interaction.user.username} • Ejército Nacional` })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        // Publicar automáticamente en el hilo personal de abastecimiento del soldado
        if (interaction.guild) {
            const threadRes = await suppliesService.getOrCreateUserSupplyThread(bot, interaction.guild, actor.id);
            if (threadRes.thread?.isTextBased?.()) {
                const sent = await threadRes.thread.send({
                    embeds: [embed],
                    files: evidencia.contentType?.startsWith("image/") ? [] : [evidencia]
                }).catch(() => null);

                if (sent) {
                    const msg = isSelf
                        ? `<:inventory:1568241632489508945> **Abastecimiento registrado con éxito.** Publicado en tu hilo personal: <#${threadRes.thread.id}>.`
                        : `<:inventory:1568241632489508945> **Abastecimiento registrado con éxito.** Publicado en el hilo de <@${actor.id}>: <#${threadRes.thread.id}>.`;
                    return interaction.editReply({ content: msg });
                }
            }
        }

        // Fallback si no se pudo resolver el hilo personal
        const targetChannelId = coreConfig.channels.supplies;
        if (targetChannelId && interaction.guild && targetChannelId !== interaction.channelId) {
            const targetChannel = interaction.guild.channels.cache.get(targetChannelId)
                || await interaction.guild.channels.fetch(targetChannelId).catch(() => null);

            if (targetChannel?.isTextBased()) {
                const sent = await targetChannel.send({
                    embeds: [embed],
                    files: evidencia.contentType?.startsWith("image/") ? [] : [evidencia]
                }).catch(() => null);

                if (sent) {
                    return interaction.editReply({
                        content: `<:inventory:1568241632489508945> **Abastecimiento registrado con éxito.** Publicado en <#${targetChannel.id}>.`
                    });
                }
            }
        }

        return interaction.editReply({
            embeds: [embed],
            files: evidencia.contentType?.startsWith("image/") ? [] : [evidencia]
        });
    }
};
