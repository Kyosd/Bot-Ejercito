// modules/sanctions/embeds.js
const { EmbedBuilder } = require("discord.js");
const cfg = require("./config");
const coreConfig = require("../../core/config");

module.exports = {
    warningsEmbed(soldierTag, warnings) {
        const embed = new EmbedBuilder()
            .setColor(cfg.colors.warning)
            .setTitle("Advertencias activas")
            .setDescription(
                `Soldado: ${soldierTag}\n<a:alert:1565453809038262432> **${warnings}/3 advertencias activas**`
            )
            .setTimestamp();
        return coreConfig.applyInstitutionThumbnail(embed);
    },

    listEmbed(list) {
        const embed = new EmbedBuilder()
            .setColor(cfg.colors.warning)
            .setTitle("Lista de sancionados");
        coreConfig.applyInstitutionThumbnail(embed);

        if (!list.length) {
            embed.setDescription("No hay sancionados actualmente.");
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
            .setTitle(`Historial disciplinario — ${soldierTag}`);
        coreConfig.applyInstitutionThumbnail(embed);

        if (!history.length) {
            embed.setDescription("Este soldado no tiene sanciones ni llamados de atención registrados.");
            return embed;
        }

        const txt = history
            .map(x => {
                const date = new Date(Number(x.timestamp)).toLocaleDateString("es-ES");
                const isCall = x.sanction_type === "LLAMADO_ATENCION";
                const prefix = isCall ? "Llamado de atención" : `Advertencia ${x.warning_number}/3`;
                const revoked = x.status === "REVOKED" ? " [ANULADA]" : "";
                return `• **${prefix}${revoked}** — ${x.reason} (${date})`;
            })
            .join("\n");

        embed.setDescription(txt.slice(0, 4000));
        return embed;
    }
};
