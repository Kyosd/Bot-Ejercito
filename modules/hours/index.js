"use strict";

const scheduler = require("./scheduler");
const livePanel = require("./livepanel");

module.exports = {
  name: "hours",

  onLoad(bot) {
    this.config  = require("./config");
    this.service = require("./service");
    this.embeds  = require("./embeds");
    this.admin   = require("./admin");
    this.weekly  = require("./weekly");
    this.ui      = require("./ui");
    this.logs    = require("./logs");
    this.livePanel = livePanel;

    bot.modules = bot.modules || {};
    bot.modules.hours = this;

    console.log("[hours] Módulo de servicio cargado correctamente.");
  },

  async onReady(bot) {
    try {
      scheduler.start(bot);
      console.log("[hours] Scheduler iniciado correctamente.");
    } catch (err) {
      console.error("[hours] Error iniciando scheduler:", err);
    }

    try {
      await livePanel.init(bot);
    } catch (err) {
      console.error("[hours] Error iniciando livePanel:", err);
    }
  },

  async deployUI(bot) {
    return this.ui.deploy(bot);
  },

  async weeklyReport(bot, auto = false) {
    return this.weekly.generate(bot, auto);
  }
};
