// modules/personnel/commands/personal.js
"use strict";

const { SlashCommandBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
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
                .setDescription("Lista paginada de integrantes con el rol @EjercitoNacional")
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
        ),

    async execute(bot, interaction) {
        const { permissionManager } = require("../../../core/permissions");
        const auth = await permissionManager.canExecute(interaction.member, "personal");
        if (!auth.ok) {
            return interaction.reply({
                content: `<:forbidden:1568246186702274733> No tienes autorización para administrar personal.\n*Detalle:* ${auth.reason}`,
                ephemeral: true
            });
        }

        const sub = interaction.options.getSubcommand();

        if (sub === "gestionar") {
            const target = interaction.options.getUser("usuario");
            if (target) {
                const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
                return interaction.reply({ ...ui.buildMemberCard(snapshot), ephemeral: true });
            }

            await interaction.deferReply({ ephemeral: true });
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
            const target = interaction.options.getUser("usuario");
            const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
            return interaction.reply({ ...ui.buildMemberCard(snapshot), ephemeral: true });
        }

        if (sub === "historial") {
            const target = interaction.options.getUser("usuario");
            const snapshot = await service.getMemberSnapshot(bot, interaction.guild, target.id);
            const history = await service.getFullHistory(bot, target.id);
            return interaction.reply({ embeds: [ui.buildHistoryEmbed(snapshot, history)], ephemeral: true });
        }

        if (sub === "baja") {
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

            return interaction.reply({
                ...ui.buildDischargeConfirmView(snapshot, tipo, motivo, interaction.user, token),
                ephemeral: true
            });
        }

        if (sub === "veto") {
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

            await service.applyVeto(bot, {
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

            return interaction.reply({
                content: `🚫 Veto **${tipo}** aplicado a <@${target.id}> (${vigencia}).\n**Motivo:** ${motivo}`,
                ephemeral: true
            });
        }

        if (sub === "quitar-veto") {
            const target = interaction.options.getUser("usuario");
            const motivo = interaction.options.getString("motivo");

            const res = await service.liftVeto(bot, {
                targetUserId: target.id,
                actorId: interaction.user.id,
                actorTag: interaction.user.tag || interaction.user.username,
                reason: motivo
            });

            if (!res.lifted) {
                return interaction.reply({ content: `ℹ️ ${res.message}`, ephemeral: true });
            }

            return interaction.reply({
                content: `✅ Veto retirado para <@${target.id}>.\n**Motivo:** ${motivo}\n*Nota: Sus roles anteriores no se restauran automáticamente; deberá verificarse si desea reingresar.*`,
                ephemeral: true
            });
        }
    }
};
