// modules/sanctions/embeds.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const cfg = require("./config");
const coreConfig = require("../../core/config");

module.exports = {
    warningsEmbed(soldierTag, warnings) {
        const embed = new EmbedBuilder()
            .setColor(cfg.colors.warning)
            .setTitle("Advertencias Activas")
            .setDescription(
                `**Efectivo:** ${soldierTag}\n<a:alert:1565453809038262432> **${warnings}/3 advertencias activas**`
            )
            .setTimestamp();
        return coreConfig.applyInstitutionThumbnail(embed);
    },

    listEmbed(list) {
        const embed = new EmbedBuilder()
            .setColor(cfg.colors.warning)
            .setTitle("Lista de Efectivos Sancionados");
        coreConfig.applyInstitutionThumbnail(embed);

        if (!list.length) {
            embed.setDescription("No hay efectivos con sanciones activas en el escalafón.");
            return embed;
        }

        const txt = list
            .map(
                (x, i) =>
                    `${i + 1}. <@${x.soldier_id}> — **${x.warnings}/3** advertencias`
            )
            .join("\n");

        embed.setDescription(txt);
        return embed;
    },

    historyEmbed(soldierTag, history) {
        const embed = new EmbedBuilder()
            .setColor(cfg.colors.warning)
            .setTitle(`Historial Disciplinario Militar — ${soldierTag}`);
        coreConfig.applyInstitutionThumbnail(embed);

        if (!history.length) {
            embed.setDescription("Este efectivo no cuenta con infracciones ni llamados de atención registrados.");
            return embed;
        }

        const txt = history
            .map(x => {
                const date = `<t:${Math.floor(Number(x.timestamp) / 1000)}:d>`;
                const levelDef = cfg.LEVELS[x.sanction_type] || null;
                const title = levelDef ? levelDef.name : (x.sanction_type === "LLAMADO_ATENCION" ? "Llamado de atención" : `Advertencia ${x.warning_number}/3`);
                const revoked = x.status === "REVOKED" ? " ~~[ANULADA]~~" : "";
                const fineTxt = x.fine_percentage > 0 ? ` [Multa: ${x.fine_percentage}%]` : "";
                const obsTxt = x.observation_until ? " [En observación]" : "";
                return `• **${title}${revoked}** — ${x.reason}${fineTxt}${obsTxt} (${date})`;
            })
            .join("\n");

        embed.setDescription(txt.slice(0, 4000));
        return embed;
    },

    /**
     * Construye el boletín disciplinario oficial para el canal #sanciones
     */
    sanctionNoticeEmbed(result, data) {
        const levelDef = result.levelDef;
        const isExpulsion = result.autoDischarged || levelDef.immediateDischarge;

        let color = cfg.colors.warning;
        if (isExpulsion || result.isCourtMartial) color = cfg.colors.danger;
        else if (!levelDef.isWarning) color = cfg.colors.call;

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(
                isExpulsion
                    ? "🚨 EXPEDIENTE DISCIPLINARIO — EXPULSIÓN INMEDIATA"
                    : `📋 BOLETÍN DISCIPLINARIO — ${levelDef.name.toUpperCase()}`
            )
            .setDescription(
                `<:prohibition:1565457686806397093> **Efectivo Sancionado:** ${data.soldierTag} (\`${data.soldierId}\`)\n` +
                `⚖️ **Grado de la Medida:** **${levelDef.name}**\n` +
                `<a:read:1563965558884671638> **Infracción / Motivo:** ${data.reason}\n` +
                (data.observations ? `📝 **Observaciones:** ${data.observations}\n` : "") +
                (levelDef.isWarning
                    ? `<a:alert:1565453809038262432> **Acumulación de ADV:** \`${result.newWarning}/3\` ${result.isCourtMartial ? "**[LÍMITE ALCANZADO]**" : ""}\n`
                    : "ℹ️ **Medida Preventiva:** No acumula advertencias escritas (0/3)\n")
            )
            .setFooter({
                text: levelDef.cupula
                    ? "CASO REMITIDO A REUNIÓN DE CÚPULA MILITAR"
                    : "Reglamento Disciplinario • Fuerzas Militares"
            })
            .setTimestamp(data.timestamp || Date.now());

        if (result.finePercentage > 0) {
            embed.addFields({
                name: "💰 Multa Económica Impuesta",
                value: `• **${result.finePercentage}%** de sanción pecuniaria.\n*(Tope aplicable para este grado: ${levelDef.maxFine}%)*`,
                inline: true
            });
        }

        if (result.observationUntil) {
            embed.addFields({
                name: "⏱️ Estado de Observación",
                value: `• Entrada en periodo de seguimiento hasta: <t:${Math.floor(result.observationUntil / 1000)}:F> (<t:${Math.floor(result.observationUntil / 1000)}:R>).`,
                inline: true
            });
        }

        if (result.demotionResult) {
            embed.addFields({
                name: "⬇️ Degradación Militar Aplicada",
                value: `• **${result.demotionResult.oldRank}** ➔ **${result.demotionResult.newRank}** (-${result.demotionResult.demoteCount} rango).`,
                inline: false
            });
        }

        if (result.vetoEndDate) {
            embed.addFields({
                name: "🚫 Veto Institucional Temporal",
                value: `• Veto aplicado hasta: <t:${Math.floor(result.vetoEndDate / 1000)}:F>.`,
                inline: false
            });
        }

        embed.addFields(
            { name: "📎 Pruebas Registradas", value: data.evidence || "No aportadas", inline: false },
            { name: "🎖️ Oficial Instructor", value: `${data.generalTag}`, inline: true },
            { name: "📅 Fecha", value: `<t:${Math.floor((data.timestamp || Date.now()) / 1000)}:F>`, inline: true }
        );

        coreConfig.applyInstitutionThumbnail(embed);
        return embed;
    },

    /**
     * Embed de configuración y estado de los 5 roles disciplinarios.
     */
    rolesConfigEmbed(roles, guild = null) {
        const resolveRole = (id) => {
            if (!id) return "`❌ No configurado`";
            if (guild?.roles?.cache) {
                const r = guild.roles.cache.get(id);
                if (r) return `<@&${id}> (\`${r.name}\`)`;
            }
            return `<@&${id}>`;
        };

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.primary || coreConfig.colors.ui || "#2d5a27")
            .setTitle("⚙️ Configuración de Roles Disciplinarios")
            .setDescription(
                "A continuación se muestra el mapeo de roles asignados automáticamente por el sistema disciplinario:\n\n" +
                "El bot asignará automáticamente el **Rol Separador** junto con el **Rol correspondiente al nivel de sanción**, y removerá los roles anteriores al subir de grado o anular la advertencia."
            )
            .addFields(
                {
                    name: "1. 🏷️ Rol Separador",
                    value: resolveRole(roles.separator) + "\n*(Ej. `/////advertencias//////`)*",
                    inline: false
                },
                {
                    name: "2. ⚠️ Rol de Llamado de Atención",
                    value: resolveRole(roles.call) + "\n*(Llamado verbal, 1.er grado y 2.º grado)*",
                    inline: false
                },
                {
                    name: "3. 🟡 Rol Advertencia 1/3",
                    value: resolveRole(roles.adv1) + "\n*(Falta Leve o 1ra ADV acumulada)*",
                    inline: true
                },
                {
                    name: "4. 🟠 Rol Advertencia 2/3",
                    value: resolveRole(roles.adv2) + "\n*(Falta Moderada o 2da ADV acumulada)*",
                    inline: true
                },
                {
                    name: "5. 🔴 Rol Advertencia 3/3",
                    value: resolveRole(roles.adv3) + "\n*(Falta Grave / Extrema o 3ra ADV acumulada)*",
                    inline: true
                }
            )
            .setFooter({ text: "Para actualizar usa /sancionar roles separador:... llamado:... adv1:... adv2:... adv3:..." })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);
        return embed;
    }
};
