// modules/personnel/commands/personal.js
"use strict";

const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { RANK_HIERARCHY, KNOWN_DIVISIONS } = require("../../../core/identity");
const service = require("../service");
const ui = require("../ui");
const state = require("../state");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("personal")
        .setDescription("Administración centralizada de personal, bajas y vetos institucionales")
        .addSubcommand(sub =>
            sub.setName("gestionar")
                .setDescription("Abre el panel interactivo de administración de personal")
                .addUserOption(opt =>
                    opt.setName("usuario")
                        .setDescription("Abrir directamente la ficha de un integrante")
                        .setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("consultar")
                .setDescription("Consulta el estado institucional, rango, división y vetos de un usuario")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario a consultar").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("baja")
                .setDescription("Inicia el proceso de baja institucional con confirmación")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Integrante a dar de baja").setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("tipo")
                        .setDescription("Tipo de baja")
                        .setRequired(true)
                        .addChoices(
                            { name: "Voluntaria", value: "VOLUNTARIA" },
                            { name: "Administrativa", value: "ADMINISTRATIVA" },
                            { name: "Disciplinaria", value: "DISCIPLINARIA" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("motivo").setDescription("Motivo oficial de la baja").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("veto")
                .setDescription("Aplica un veto institucional temporal o permanente (no banea del servidor)")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario a vetar").setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("tipo")
                        .setDescription("Tipo de veto")
                        .setRequired(true)
                        .addChoices(
                            { name: "Temporal", value: "TEMPORAL" },
                            { name: "Permanente", value: "PERMANENTE" }
                        )
                )
                .addStringOption(opt =>
                    opt.setName("motivo").setDescription("Motivo del veto").setRequired(true)
                )
                .addIntegerOption(opt =>
                    opt.setName("dias")
                        .setDescription("Duración en días (para veto temporal; si se omite, se aplica 1 mes calendario)")
                        .setRequired(false)
                        .setMinValue(1)
                        .setMaxValue(3650)
                )
        )
        .addSubcommand(sub =>
            sub.setName("quitar-veto")
                .setDescription("Retira un veto institucional activo")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario con veto activo").setRequired(true)
                )
                .addStringOption(opt =>
                    opt.setName("motivo").setDescription("Motivo del levantamiento del veto").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("historial")
                .setDescription("Consulta el historial completo de bajas, vetos y sanciones de un usuario")
                .addUserOption(opt =>
                    opt.setName("usuario").setDescription("Usuario a consultar").setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName("listar")
                .setDescription("Lista paginada del personal militar activo y registrado")
                .addIntegerOption(opt =>
                    opt.setName("pagina").setDescription("Número de página").setRequired(false).setMinValue(1)
                )
                .addStringOption(opt =>
                    opt.setName("division")
                        .setDescription("Filtrar por división")
                        .setRequired(false)
                        .addChoices(...KNOWN_DIVISIONS.map(d => ({ name: d.name, value: d.name })))
                )
                .addStringOption(opt =>
                    opt.setName("rango")
                        .setDescription("Filtrar por rango")
                        .setRequired(false)
                        .addChoices(...RANK_HIERARCHY.map(r => ({ name: r.name, value: r.name })))
                )
        )
        .addSubcommand(sub =>
            sub.setName("canal-vetos")
                .setDescription("Configura o consulta el canal de Discord donde se publican los vetos para visualización general")
                .addChannelOption(opt =>
                    opt.setName("canal")
                        .setDescription("Canal de texto o anuncios para publicar vetos (si se omite, muestra el canal activo)")
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setRequired(false)
                )
        )
        .addSubcommand(sub =>
            sub.setName("canal-bajas")
                .setDescription("Configura o consulta el canal de Discord donde se publican las bajas institucionales")
                .addChannelOption(opt =>
                    opt.setName("canal")
                        .setDescription("Canal de texto o anuncios para publicar bajas (si se omite, muestra el canal activo)")
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setRequired(false)
                )
        ),

    async execute(bot, interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === "gestionar") {
            const target = interaction.options.getUser("usuario");
            await interaction.deferReply({ ephemeral: true });
            if (target) {
                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
                return interaction.editReply(ui.buildMemberCard(snapshot));
            }

            const filters = state.setFilterState(interaction.user.id, { page: 1, division: "ALL", rank: "ALL", search: "" });
            const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
            return interaction.editReply(ui.buildListView(members, role, filters));
        }

        if (sub === "listar") {
            await interaction.deferReply({ ephemeral: true });
            const page = interaction.options.getInteger("pagina") || 1;
            const division = interaction.options.getString("division") || "ALL";
            const rank = interaction.options.getString("rango") || "ALL";
            const filters = state.setFilterState(interaction.user.id, { page, division, rank, search: "" });
            const { role, members } = await service.listFactionMembers(bot, interaction.guild, filters);
            return interaction.editReply(ui.buildListView(members, role, filters));
        }

        if (sub === "consultar") {
            await interaction.deferReply({ ephemeral: true });
            const target = interaction.options.getUser("usuario");
            const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
            return interaction.editReply(ui.buildMemberCard(snapshot));
        }

        if (sub === "historial") {
            await interaction.deferReply({ ephemeral: true });
            const target = interaction.options.getUser("usuario");
            const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
            const history = await service.getFullHistory(bot, target.id);
            return interaction.editReply({ embeds: [ui.buildHistoryEmbed(snapshot, history)] });
        }

        if (sub === "baja") {
            await interaction.deferReply({ ephemeral: true });
            const target = interaction.options.getUser("usuario");
            const tipo = interaction.options.getString("tipo");
            const motivo = interaction.options.getString("motivo");

            const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
            const token = state.createDischargeToken({
                targetUserId: target.id,
                dischargeType: tipo,
                reason: motivo,
                actorId: interaction.user.id
            });

            return interaction.editReply(ui.buildDischargeConfirmView(snapshot, tipo, motivo, interaction.user, token));
        }

        if (sub === "veto") {
            await interaction.deferReply({ ephemeral: true });
            const target = interaction.options.getUser("usuario");
            const tipo = interaction.options.getString("tipo");
            const motivo = interaction.options.getString("motivo");
            const dias = interaction.options.getInteger("dias");

            const now = Date.now();
            let endDate = null;
            if (tipo === "TEMPORAL") {
                endDate = dias
                    ? now + dias * 24 * 60 * 60 * 1000
                    : service.addCalendarMonths(now, 1);
            }

            const vetoRecord = await service.applyVeto(bot, {
                guild: interaction.guild,
                targetUserId: target.id,
                actorId: interaction.user.id,
                actorTag: interaction.user.tag || interaction.user.username,
                vetoType: tipo,
                reason: motivo,
                startDate: now,
                endDate
            });

            const vigencia = tipo === "PERMANENTE"
                ? "Permanente"
                : `hasta <t:${Math.floor(endDate / 1000)}:F>`;

            const pubText = vetoRecord?.publishedChannelId
                ? `\n📢 Publicado para visualización general en <#${vetoRecord.publishedChannelId}>.`
                : "\nℹ️ *No hay canal público de vetos configurado (usa `/personal canal-vetos`).*";

            return interaction.editReply({
                content: `🚫 Veto **${tipo}** aplicado a <@${target.id}> (${vigencia}).\n**Motivo:** ${motivo}${pubText}`
            });
        }

        if (sub === "quitar-veto") {
            await interaction.deferReply({ ephemeral: true });
            const target = interaction.options.getUser("usuario");
            const motivo = interaction.options.getString("motivo");

            const res = await service.liftVeto(bot, {
                guild: interaction.guild,
                targetUserId: target.id,
                actorId: interaction.user.id,
                actorTag: interaction.user.tag || interaction.user.username,
                reason: motivo
            });

            if (!res.lifted) {
                return interaction.editReply({ content: `ℹ️ ${res.message}` });
            }

            const pubText = res.publishedChannelId
                ? `\n📢 Actualización publicada en <#${res.publishedChannelId}>.`
                : "";

            return interaction.editReply({
                content: `✅ Veto retirado para <@${target.id}>.\n**Motivo:** ${motivo}${pubText}\n*Nota: Sus roles anteriores no se restauran automáticamente; deberá verificarse si desea reingresar.*`
            });
        }

        if (sub === "canal-vetos") {
            await interaction.deferReply({ ephemeral: true });
            const canal = interaction.options.getChannel("canal");

            if (canal) {
                await service.setVetoesChannel(bot, canal.id);
                return interaction.editReply({
                    content:
                        `✅ **Canal general de vetos configurado:** <#${canal.id}>\n` +
                        `• Cada vez que se aplique o retire un veto (manual o automáticamente), se enviará el boletín correspondiente a este canal.`
                });
            }

            const current = await service.getVetoesChannelInfo(bot, interaction.guild);
            if (!current?.channel) {
                return interaction.editReply({
                    content:
                        `ℹ️ Actualmente **no hay ningún canal general de vetos configurado**.\n` +
                        `• Usa \`/personal canal-vetos canal:#tu-canal\` o define \`CHANNEL_VETOES\` en \`.env\` (o crea un canal llamado \`#vetos\` / \`#vetados\`).`
                });
            }

            const originLabel = {
                DB: "Configurado mediante `/personal canal-vetos`",
                ENV: "Configurado por variable `.env` (`CHANNEL_VETOES`)",
                AUTO: "Detectado automáticamente por nombre del canal"
            }[current.source] || "Configurado";

            return interaction.editReply({
                content:
                    `📢 **Canal general de vetos activo:** <#${current.channel.id}>\n` +
                    `• **Origen:** ${originLabel}`
            });
        }

        if (sub === "canal-bajas") {
            await interaction.deferReply({ ephemeral: true });
            const canal = interaction.options.getChannel("canal");

            if (canal) {
                await service.setDischargesChannel(bot, canal.id);
                return interaction.editReply({
                    content:
                        `✅ **Canal general de bajas configurado:** <#${canal.id}>\n` +
                        `• Cada vez que se dé de baja a un efectivo (manual o automáticamente), se publicará el boletín correspondiente en este canal.`
                });
            }

            const current = await service.getDischargesChannelInfo(bot, interaction.guild);
            if (!current?.channel) {
                return interaction.editReply({
                    content:
                        `ℹ️ Actualmente **no hay ningún canal general de bajas configurado**.\n` +
                        `• Usa \`/personal canal-bajas canal:#tu-canal\` o define \`CHANNEL_BAJAS\` en \`.env\` (o crea un canal llamado \`#bajas\`).`
                });
            }

            const originLabel = {
                DB: "Configurado mediante `/personal canal-bajas`",
                ENV: "Configurado por variable `.env` (`CHANNEL_BAJAS` / `CHANNEL_DISCHARGES`)",
                AUTO: "Detectado automáticamente por nombre del canal"
            }[current.source] || "Configurado";

            return interaction.editReply({
                content:
                    `📢 **Canal general de bajas activo:** <#${current.channel.id}>\n` +
                    `• **Origen:** ${originLabel}`
            });
        }
    }
};
