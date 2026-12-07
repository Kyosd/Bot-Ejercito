// modules/personnel/ui.js
"use strict";

const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder
} = require("discord.js");

const coreConfig = require("../../core/config");
const { RANK_HIERARCHY, KNOWN_DIVISIONS } = require("../../core/identity");
const sanctionsConfig = require("../sanctions/config");

const PAGE_SIZE = 8;

function formatDateShort(ts) {
    if (!ts) return "No disponible";
    return `<t:${Math.floor(Number(ts) / 1000)}:d>`;
}

module.exports = {
    PAGE_SIZE,

    buildListView(members, role, state = {}) {
        const page = Math.max(1, Number(state.page) || 1);
        const totalPages = Math.max(1, Math.ceil(members.length / PAGE_SIZE));
        const safePage = Math.min(page, totalPages);
        const startIdx = (safePage - 1) * PAGE_SIZE;
        const pageItems = members.slice(startIdx, startIdx + PAGE_SIZE);

        const activeFilters = [];
        if (state.division && state.division !== "ALL") activeFilters.push(`División: **${state.division}**`);
        if (state.rank && state.rank !== "ALL") activeFilters.push(`Rango: **${state.rank}**`);
        if (state.search) activeFilters.push(`Búsqueda: \`${state.search}\``);

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold)
            .setTitle("🎖️ PANEL DE ADMINISTRACIÓN DE PERSONAL — EJÉRCITO NACIONAL")
            .setDescription(
                `**Ámbito:** ${role ? `<@&${role.id}>` : "`Personal militar con rango, perfil o rol institucional`"}\n` +
                `**Total filtrados:** \`${members.length}\` integrante(s) • **Página:** \`${safePage}/${totalPages}\`\n` +
                (activeFilters.length ? `**Filtros:** ${activeFilters.join(" | ")}\n` : "") +
                `\n${pageItems.length ? pageItems.map((m, idx) => {
                    const num = startIdx + idx + 1;
                    const plateStr = m.plate ? `\`[${m.plate}]\`` : "`Sin placa`";
                    return (
                        `**${num}.** <@${m.userId}> — **${m.displayName}** ${plateStr}\n` +
                        `└ **Rango:** ${m.rank} ${m.rankCode} | **División:** ${m.divisionRank ? `${m.division} (${m.divisionRank})` : m.division} | **Ingreso:** ${formatDateShort(m.joinedAt)} | **Estado:** \`${m.status}\``
                    );
                }).join("\n\n") : "*No se encontraron integrantes con los criterios actuales.*"}`
            )
            .setFooter({ text: "Comando de Personal • Selecciona un integrante en el menú para gestionarlo" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const components = [];

        // Row 1: Seleccionar integrante de la página actual
        if (pageItems.length > 0) {
            const memberSelect = new StringSelectMenuBuilder()
                .setCustomId("PERS_SELECT_MEMBER")
                .setPlaceholder("Selecciona un integrante para gestionar...")
                .addOptions(
                    pageItems.map(m => ({
                        label: `${m.displayName} (${m.rank})`.slice(0, 100),
                        description: `${m.plate ? `[${m.plate}] ` : ""}${m.division} • ${m.status}`.slice(0, 100),
                        value: m.userId
                    }))
                );
            components.push(new ActionRowBuilder().addComponents(memberSelect));
        }

        // Row 2: Filtrar por división (incluyendo divisiones dinámicas del servidor)
        const seenDivs = new Set();
        const dynamicDivNames = [];
        for (const name of [
            ...members.map(m => m.division).filter(Boolean),
            ...KNOWN_DIVISIONS.map(d => d.name)
        ]) {
            if (!seenDivs.has(name)) {
                seenDivs.add(name);
                dynamicDivNames.push(name);
            }
        }
        const divOptions = [
            { label: "Todas las divisiones", value: "ALL", default: !state.division || state.division === "ALL" },
            ...dynamicDivNames.map(name => ({
                label: name.slice(0, 100),
                value: name.slice(0, 100),
                default: state.division === name
            }))
        ].slice(0, 25);

        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId("PERS_FILTER_DIV")
                    .setPlaceholder("Filtrar por división...")
                    .addOptions(divOptions)
            )
        );

        // Row 3: Filtrar por rango
        const rankOptions = [
            { label: "Todos los rangos", value: "ALL", default: !state.rank || state.rank === "ALL" },
            ...RANK_HIERARCHY.map(r => ({
                label: `${r.name} (${r.code})`,
                value: r.name,
                default: state.rank === r.name
            }))
        ].slice(0, 25);

        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId("PERS_FILTER_RANK")
                    .setPlaceholder("Filtrar por rango...")
                    .addOptions(rankOptions)
            )
        );

        // Row 4: Paginación y acciones de filtro
        components.push(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`PERS_PAGE_${Math.max(1, safePage - 1)}`)
                    .setLabel("◀️ Anterior")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(safePage <= 1),
                new ButtonBuilder()
                    .setCustomId(`PERS_PAGE_${Math.min(totalPages, safePage + 1)}`)
                    .setLabel("Siguiente ▶️")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(safePage >= totalPages),
                new ButtonBuilder()
                    .setCustomId("PERS_SEARCH_OPEN")
                    .setLabel("🔍 Buscar")
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId("PERS_CLEAR_FILTERS")
                    .setLabel("🧹 Limpiar")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(!activeFilters.length),
                new ButtonBuilder()
                    .setCustomId("PERS_REFRESH")
                    .setLabel("🔄 Actualizar")
                    .setStyle(ButtonStyle.Success)
            )
        );

        return { embeds: [embed], components };
    },

    buildMemberCard(snapshot) {
        const vetoText = snapshot.activeVeto
            ? (snapshot.activeVeto.veto_type === "PERMANENTE"
                ? `⛔ **PERMANENTE** — ${snapshot.activeVeto.reason}`
                : `⏳ **TEMPORAL** (hasta <t:${Math.floor(Number(snapshot.activeVeto.end_date) / 1000)}:F>) — ${snapshot.activeVeto.reason}`)
            : "✅ Sin vetos activos";

        const embed = new EmbedBuilder()
            .setColor(snapshot.activeVeto || snapshot.institutionalStatus === "BAJA" ? coreConfig.colors.danger : coreConfig.colors.embed)
            .setTitle(`📋 FICHA DE PERSONAL — ${snapshot.displayName}`)
            .setDescription(
                `**Usuario Discord:** <@${snapshot.userId}> (\`${snapshot.userId}\`)\n` +
                `**Nombre IC:** \`${snapshot.displayName}\`\n` +
                `**Identificador:** ${snapshot.plate ? `\`[${snapshot.plate}] ${snapshot.displayName} ${snapshot.rankCode}\`` : "`Sin placa`"}\n` +
                `**Rango:** **${snapshot.rank}** ${snapshot.rankCode}\n` +
                `**División:** **${snapshot.division}**${snapshot.divisionRank ? ` (\`${snapshot.divisionRank}\`)` : ""}\n` +
                (snapshot.medals?.length ? `**Condecoraciones:** ${snapshot.medals.map(m => `\`${m}\``).join(", ")}\n` : "") +
                `**Fecha de ingreso:** ${formatDateShort(snapshot.joinedAt)}\n` +
                `**Estado institucional:** \`${snapshot.institutionalStatus}\`\n` +
                `**Advertencias activas:** \`${snapshot.warnings}/4\`\n` +
                `**Veto institucional:** ${vetoText}`
            )
            .setFooter({ text: "Comando de Personal • Gestión Individual" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const row1 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`PERS_DOSSIER_${snapshot.userId}`)
                .setLabel("Consultar Expediente")
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`PERS_HISTORY_${snapshot.userId}`)
                .setLabel("Consultar Historial")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_PANEL_${snapshot.userId}`)
                .setLabel("⚠️ Gestionar ADV")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`PERS_DISCHARGE_MODAL_${snapshot.userId}`)
                .setLabel("Dar de Baja")
                .setStyle(ButtonStyle.Danger)
        );

        const row2Buttons = [
            new ButtonBuilder()
                .setCustomId(`PERS_VETO_TEMP_MODAL_${snapshot.userId}`)
                .setLabel("Veto Temporal")
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId(`PERS_VETO_PERM_MODAL_${snapshot.userId}`)
                .setLabel("Veto Permanente")
                .setStyle(ButtonStyle.Danger)
        ];

        if (snapshot.activeVeto) {
            row2Buttons.push(
                new ButtonBuilder()
                    .setCustomId(`PERS_UNVETO_MODAL_${snapshot.userId}`)
                    .setLabel("Quitar Veto")
                    .setStyle(ButtonStyle.Success)
            );
        }

        row2Buttons.push(
            new ButtonBuilder()
                .setCustomId("PERS_BACK_PANEL")
                .setLabel("⬅️ Volver al Panel")
                .setStyle(ButtonStyle.Secondary)
        );

        const row2 = new ActionRowBuilder().addComponents(row2Buttons);

        return { embeds: [embed], components: [row1, row2] };
    },

    buildAdvPanel(snapshot, activeSanctions = [], statusBanner = null) {
        const activeCount = Number(snapshot.warnings || 0);
        const listLines = activeSanctions.length
            ? activeSanctions.slice(0, 8).map((s, idx) => {
                const levelDef = sanctionsConfig.LEVELS[s.sanction_type] || null;
                const label = levelDef ? levelDef.name : (s.sanction_type === "LLAMADO_ATENCION" ? "Llamado de Atención" : `Advertencia ${s.warning_number}/4`);
                const fine = Number(s.fine_percentage || 0) > 0 ? ` • Multa: ${s.fine_percentage}%` : "";
                const dateStr = s.timestamp ? `<t:${Math.floor(Number(s.timestamp) / 1000)}:d>` : "N/A";
                return `**${idx + 1}. ${label}** (\`${s.warning_number}/4\`${fine})\n└ *Motivo:* ${String(s.reason || "Sin especificar").slice(0, 140)} (${dateStr})`;
            }).join("\n\n")
            : "*No registra advertencias activas actualmente.*";

        const descParts = [];
        if (statusBanner) {
            descParts.push(statusBanner);
        }
        descParts.push(
            `**Efectivo:** <@${snapshot.userId}> (\`${snapshot.displayName}\`)\n` +
            `**Rango / División:** **${snapshot.rank}** • **${snapshot.division}**\n` +
            `**Conteo actual:** \`${activeCount}/4\` advertencias activas`
        );

        const embed = new EmbedBuilder()
            .setColor(activeCount >= 3 ? coreConfig.colors.danger : (activeCount > 0 ? coreConfig.colors.warning : coreConfig.colors.embed))
            .setTitle(`⚠️ GESTIÓN DE ADVERTENCIAS (ADV) — ${snapshot.displayName}`)
            .setDescription(descParts.join("\n\n").slice(0, 4096))
            .addFields({
                name: `📋 Advertencias Activas (${activeSanctions.length})`,
                value: listLines.slice(0, 1024),
                inline: false
            })
            .setFooter({ text: "Comando de Personal • Régimen Disciplinario" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const levelSelect = new StringSelectMenuBuilder()
            .setCustomId(`PERS_ADV_ADD_PICK_${snapshot.userId}`)
            .setPlaceholder("➕ Aplicar advertencia o llamado de atención...")
            .addOptions([
                {
                    label: "1. Llamado de Atención (Cuenta 1/4 sin ser 1/3)",
                    description: "Advertencia verbal preventiva • Multa máxima 20%",
                    value: "LLAMADO"
                },
                {
                    label: "2. 1/3 Advertencia (Falta Leve)",
                    description: "Advertencia escrita • Multa máxima 40%",
                    value: "ADV_1"
                },
                {
                    label: "3. 2/3 Advertencia (Falta Moderada)",
                    description: "Observación 7 días, posible degradación • Multa máx 50%",
                    value: "ADV_2"
                },
                {
                    label: "4. 3/3 Advertencia (Falta Grave / Expulsión)",
                    description: "Expulsión, veto y remisión a Cúpula • Multa máx 100%",
                    value: "ADV_3"
                }
            ]);

        const row1 = new ActionRowBuilder().addComponents(levelSelect);

        const row2 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_REMOVE_LAST_${snapshot.userId}`)
                .setLabel("↩️ Anular Última ADV")
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(activeCount <= 0 && activeSanctions.length === 0),
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_RESET_CONFIRM_${snapshot.userId}`)
                .setLabel("♻️ Anular Todas")
                .setStyle(ButtonStyle.Danger)
                .setDisabled(activeCount <= 0 && activeSanctions.length === 0),
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_BACK_${snapshot.userId}`)
                .setLabel("⬅️ Volver a Ficha")
                .setStyle(ButtonStyle.Primary)
        );

        return { embeds: [embed], components: [row1, row2] };
    },

    buildAdvResetConfirmView(snapshot) {
        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle("⚠️ CONFIRMAR ANULACIÓN TOTAL DE ADV")
            .setDescription(
                `¿Confirmas **anular todas las advertencias activas** de <@${snapshot.userId}> (\`${snapshot.displayName}\`)?\n\n` +
                `• **Advertencias activas actuales:** \`${snapshot.warnings}/4\`\n` +
                `• Se retirarán los roles disciplinarios y bloqueos por Corte Marcial (el historial quedará marcado como anulado).`
            )
            .setFooter({ text: "Comando de Personal • Régimen Disciplinario" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_RESET_DO_${snapshot.userId}`)
                .setLabel("✅ Confirmar Anulación Total")
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId(`PERS_ADV_PANEL_${snapshot.userId}`)
                .setLabel("❌ Cancelar")
                .setStyle(ButtonStyle.Secondary)
        );

        return { embeds: [embed], components: [row] };
    },

    buildDischargeConfirmView(snapshot, dischargeType, reason, actorUser, confirmToken) {
        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.danger)
            .setTitle("⚠️ CONFIRMACIÓN DE BAJA INSTITUCIONAL")
            .setDescription(
                "Revisa cuidadosamente los detalles antes de confirmar esta operación administrativa:"
            )
            .addFields(
                { name: "Integrante seleccionado", value: `<@${snapshot.userId}> (\`${snapshot.displayName}\`)`, inline: true },
                { name: "Tipo de baja", value: `\`${dischargeType}\``, inline: true },
                { name: "Administrador responsable", value: `<@${actorUser.id}>`, inline: true },
                { name: "Motivo de la baja", value: reason, inline: false },
                {
                    name: "Consecuencias de la operación",
                    value:
                        "1. Se retirarán los roles institucionales de rango, división, servicio, sanciones y verificación.\n" +
                        "2. El estado institucional pasará a `BAJA`.\n" +
                        "3. Se bloqueará el registro de actividades institucionales.\n" +
                        "4. Se conservarán intactos su expediente e historial.\n" +
                        "5. Se registrará en la auditoría y se notificará al integrante por DM.",
                    inline: false
                }
            )
            .setFooter({ text: "Esta acción queda registrada en la auditoría oficial" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`PERS_CONFIRM_DISCHARGE_${confirmToken}`)
                .setLabel("✅ Confirmar Baja")
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId("PERS_CANCEL_CONFIRM")
                .setLabel("❌ Cancelar")
                .setStyle(ButtonStyle.Secondary)
        );

        return { embeds: [embed], components: [row] };
    },

    buildHistoryEmbed(snapshot, history) {
        const { discharges, vetoes, sanctions } = history;

        const dischargeLines = discharges.length
            ? discharges.slice(0, 5).map(d =>
                `• **${d.discharge_type}** — ${d.reason} (por <@${d.issued_by}>, <t:${Math.floor(Number(d.created_at) / 1000)}:d>)`
            ).join("\n")
            : "Sin bajas registradas.";

        const vetoLines = vetoes.length
            ? vetoes.slice(0, 5).map(v => {
                const exp = v.veto_type === "PERMANENTE" ? "Permanente" : `Hasta <t:${Math.floor(Number(v.end_date) / 1000)}:d>`;
                return `• **${v.veto_type}** [${v.status}] (${exp}) — ${v.reason}`;
            }).join("\n")
            : "Sin vetos registrados.";

        const sanctionLines = sanctions.length
            ? sanctions.slice(0, 8).map(s => {
                const kind = (s.sanction_type === "LLAMADO" || s.sanction_type === "LLAMADO_ATENCION")
                    ? "Llamado de atención (1/4)"
                    : `Advertencia ${s.warning_number}/4`;
                const statusTag = s.status === "REVOKED" ? " [ANULADA]" : "";
                return `• **${kind}${statusTag}** — ${s.reason} (<t:${Math.floor(Number(s.timestamp) / 1000)}:d>)`;
            }).join("\n")
            : "Sin sanciones ni llamados de atención.";

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.embed)
            .setTitle(`📚 HISTORIAL INSTITUCIONAL — ${snapshot.displayName}`)
            .setDescription(`**Usuario:** <@${snapshot.userId}> (\`${snapshot.userId}\`) • **Estado:** \`${snapshot.institutionalStatus}\``)
            .addFields(
                { name: "📤 Historial de Bajas", value: dischargeLines.slice(0, 1024), inline: false },
                { name: "🚫 Historial de Vetos", value: vetoLines.slice(0, 1024), inline: false },
                { name: "⚖️ Historial Disciplinario", value: sanctionLines.slice(0, 1024), inline: false }
            )
            .setFooter({ text: "Comando de Personal • Historial Completo Preservado" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);
        return embed;
    }
};
