"use strict";

const { EmbedBuilder } = require("discord.js");
const config = require("./config");
const coreConfig = require("../../core/config");
const { minutesToHM, ts } = require("./utils");

module.exports = {
  serviceIn(user, startMs, totalMinutes, weeklyMinutes) {
    const total = minutesToHM(totalMinutes);
    const week = minutesToHM(weeklyMinutes);

    const embed = new EmbedBuilder()
      .setColor(config.colors.success)
      .setTitle("<:active:1565445915781763336> En servicio")
      .setDescription(`<@${user.id}> inició guardia.`)
      .addFields(
        { name: "Entrada", value: `${ts(startMs, "F")}\n${ts(startMs, "R")}`, inline: true },
        { name: "Semana", value: `**${week.text}**`, inline: true },
        { name: "Histórico", value: `**${total.text}**`, inline: true }
      )
      .setFooter({ text: config.system.footer })
      .setTimestamp(Number(startMs) || Date.now());

    return coreConfig.applyInstitutionThumbnail(embed);
  },

  serviceOut(user, startMs, endMs, sessionMinutes, totalMinutes, weeklyMinutes) {
    const ses = minutesToHM(sessionMinutes);
    const total = minutesToHM(totalMinutes);
    const week = minutesToHM(weeklyMinutes);

    const embed = new EmbedBuilder()
      .setColor(config.colors.danger)
      .setTitle("<:exit:1565446798586282165> Servicio cerrado")
      .setDescription(`<@${user.id}> finalizó su turno.`)
      .addFields(
        { name: "Inicio", value: ts(startMs, "t"), inline: true },
        { name: "Fin", value: ts(endMs, "t"), inline: true },
        { name: "Duración neta", value: `**${ses.text}**`, inline: true },
        { name: "Semana", value: `**${week.text}**`, inline: true },
        { name: "Histórico", value: `**${total.text}**`, inline: true }
      )
      .setFooter({ text: config.system.footer })
      .setTimestamp(Number(endMs) || Date.now());

    return coreConfig.applyInstitutionThumbnail(embed);
  }
};
