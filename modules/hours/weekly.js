// modules/hours/weekly.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const config = require("./config");
const coreConfig = require("../../core/config");
const { resolveMemberRank, resolveMemberDivision } = require("../../core/identity");
const logs = require("./logs");

const SOLDIERS_PER_EMBED = 10;

function hm(minutes) {
    const n = Math.max(0, Number(minutes) || 0);
    return `${Math.floor(n / 60)}h ${n % 60}m`;
}

function estimateEmbedChars(embed) {
    const d = typeof embed?.toJSON === "function" ? embed.toJSON() : (embed?.data || {});
    let len = (d.title?.length || 0) + (d.description?.length || 0) + (d.footer?.text?.length || 0);
    if (Array.isArray(d.fields)) {
        for (const f of d.fields) {
            len += (f.name?.length || 0) + (f.value?.length || 0);
        }
    }
    return len;
}

function chunkEmbedBatches(embeds, maxEmbeds = 5, maxChars = 5400) {
    const batches = [];
    let current = [];
    let currentChars = 0;

    for (const embed of embeds) {
        const size = estimateEmbedChars(embed);
        if (current.length > 0 && (current.length >= maxEmbeds || currentChars + size > maxChars)) {
            batches.push(current);
            current = [];
            currentChars = 0;
        }
        current.push(embed);
        currentChars += size;
    }

    if (current.length > 0) {
        batches.push(current);
    }

    return batches;
}

module.exports = {
    chunkEmbedBatches,

    async ensureMeta(bot) {
        const row = await bot.db.get(
            "SELECT value FROM hours_meta WHERE key = 'weekly_reset_at'"
        );

        if (row?.value) {
            const n = Number(row.value);
            if (Number.isFinite(n) && n > 0) return n;
        }

        const now = new Date();
        const day = now.getDay(); // 0 domingo
        const diff = day;

        const lastSunday = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() - diff,
            config.settings.weeklyResetHour,
            config.settings.weeklyResetMinute,
            0, 0
        );

        const resetAt = lastSunday.getTime();

        await bot.db.run(
            "INSERT INTO hours_meta (key, value) VALUES ('weekly_reset_at', ?) ON CONFLICT(key) DO NOTHING",
            [resetAt]
        );

        return resetAt;
    },

    async setWeeklyResetNow(bot) {
        const now = Date.now();
        await bot.db.run(
            `
            INSERT INTO hours_meta (key, value)
            VALUES ('weekly_reset_at', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            `,
            [now]
        );
    },

    async _setLastAutoRunMinute(bot, minuteKey) {
        await bot.db.run(
            `
            INSERT INTO hours_meta (key, value)
            VALUES ('weekly_last_auto_run', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            `,
            [minuteKey]
        );
    },

    async _getLastAutoRunMinute(bot) {
        const row = await bot.db.get("SELECT value FROM hours_meta WHERE key = 'weekly_last_auto_run'");
        return row?.value ?? null;
    },

    async getUserWeeklyMinutes(bot, userId) {
        const resetAt = await this.ensureMeta(bot);
        const row = await bot.db.get(
            `
            SELECT SUM(duration) AS total
            FROM hours_sessions
            WHERE user_id = ?
              AND start >= ?
            `,
            [userId, resetAt]
        );
        return Number(row?.total || 0);
    },

    /**
     * Recopila todos los datos de la semana y arma la evaluación unificada por soldado.
     */
    async collectWeeklyData(bot, resetAt) {
        const db = bot.db;

        // 1. HORAS DE SERVICIO Y TURNOS
        const hoursRows = await db.all(
            `
            SELECT user_id, SUM(duration) AS total, COUNT(*) AS sessions
            FROM hours_sessions
            WHERE start >= ?
            GROUP BY user_id
            ORDER BY total DESC
            `,
            [resetAt]
        );
        const totalMinutesBatch = hoursRows.reduce((acc, r) => acc + Number(r.total || 0), 0);

        // 2. ARRESTOS DE LA SEMANA
        const arrestsRows = await db.all(
            `
            SELECT soldier_id, COUNT(*) AS count
            FROM arrests
            WHERE created_at >= ?
            GROUP BY soldier_id
            ORDER BY count DESC
            `,
            [resetAt]
        ).catch(() => []);
        const totalArrests = arrestsRows.reduce((acc, r) => acc + Number(r.count || 0), 0);

        // 3. ABASTECIMIENTOS DE LA SEMANA (1 registro = 1 abastecimiento + suma de vehículos llenados)
        const suppliesRows = await db.all(
            `
            SELECT soldier_id,
                   COUNT(*) AS supply_count,
                   COALESCE(SUM(vehicles_filled), 0) AS vehicles_count
            FROM supplies
            WHERE created_at >= ?
            GROUP BY soldier_id
            ORDER BY supply_count DESC, vehicles_count DESC
            `,
            [resetAt]
        ).catch(() => []);
        const totalSuppliesCount = suppliesRows.reduce((acc, r) => acc + Number(r.supply_count || 0), 0);
        const totalVehiclesFilled = suppliesRows.reduce((acc, r) => acc + Number(r.vehicles_count || 0), 0);

        const suppliesByType = await db.all(
            `
            SELECT supply_type,
                   COUNT(*) AS type_count,
                   COALESCE(SUM(vehicles_filled), 0) AS type_vehicles
            FROM supplies
            WHERE created_at >= ?
            GROUP BY supply_type
            ORDER BY type_count DESC, type_vehicles DESC
            `,
            [resetAt]
        ).catch(() => []);

        // 4. SANCIONES Y ADVERTENCIAS (SIN BORRARLAS)
        const weekSanctions = await db.all(
            `
            SELECT soldier_id, reason, warning_number, issued_by, timestamp
            FROM sanctions
            WHERE timestamp >= ?
            ORDER BY timestamp DESC
            `,
            [resetAt]
        ).catch(() => []);

        const activeWarnings = await db.all(
            `
            SELECT soldier_id, warnings
            FROM soldier_warnings
            WHERE warnings > 0
            ORDER BY warnings DESC
            `
        ).catch(() => []);

        const courtMartials = await db.all(
            "SELECT user_id, reason FROM hours_blocked"
        ).catch(() => []);

        // 5. AUSENCIAS DE LA SEMANA / ACTIVAS
        const absences = await db.all(
            `
            SELECT user_id, reason, duration, status, start_date
            FROM absences
            WHERE start_date >= ? OR status = 'ACTIVE'
            ORDER BY start_date DESC
            `,
            [resetAt]
        ).catch(() => []);

        // 6. CONSOLIDADO INDIVIDUAL POR SOLDADO PARA EVALUACIÓN DIRECTA
        const profiles = await db.all(
            "SELECT user_id, display_name, plate, rank, division FROM soldier_profiles"
        ).catch(() => []);
        const profileMap = new Map(profiles.map(p => [p.user_id, p]));

        const guild = bot.client?.guilds?.cache?.get?.(config.guildId) || null;
        if (guild?.roles?.cache?.size <= 1) {
            await guild.roles.fetch().catch(() => null);
        }

        const warnMap = new Map(activeWarnings.map(w => [w.soldier_id, Number(w.warnings || 0)]));
        const courtSet = new Set(courtMartials.map(c => c.user_id));
        const activeAbsenceSet = new Set(absences.filter(a => a.status === "ACTIVE").map(a => a.user_id));

        const perfMap = new Map();
        const ensureSoldier = (userId) => {
            if (!userId) return null;
            if (!perfMap.has(userId)) {
                const profile = profileMap.get(userId);
                const member = guild?.members?.cache?.get?.(userId) || null;
                const resolvedRank = member ? resolveMemberRank(member) : null;
                const resolvedDiv = member ? resolveMemberDivision(member, "Sin división") : null;

                const rank = resolvedRank?.role
                    ? resolvedRank.rank
                    : (profile?.rank && profile.rank !== "Recluta" ? profile.rank : null);
                const division = resolvedDiv && resolvedDiv !== "Sin división"
                    ? resolvedDiv
                    : (profile?.division && profile.division !== "Sin división" && profile.division !== "Infantería"
                        ? profile.division
                        : (resolvedDiv || profile?.division || null));

                perfMap.set(userId, {
                    userId,
                    rank: rank || "Sin rango",
                    division: division || "Sin división",
                    minutes: 0,
                    sessions: 0,
                    arrests: 0,
                    suppliesCount: 0,
                    vehiclesFilled: 0,
                    weekSanctionsCount: 0,
                    activeWarnings: warnMap.get(userId) || 0,
                    isCourtMartial: courtSet.has(userId),
                    hasActiveAbsence: activeAbsenceSet.has(userId)
                });
            }
            return perfMap.get(userId);
        };

        for (const r of hoursRows) {
            const entry = ensureSoldier(r.user_id);
            if (!entry) continue;
            entry.minutes = Number(r.total || 0);
            entry.sessions = Number(r.sessions || 0);
        }

        for (const r of arrestsRows) {
            const entry = ensureSoldier(r.soldier_id);
            if (!entry) continue;
            entry.arrests = Number(r.count || 0);
        }

        for (const r of suppliesRows) {
            const entry = ensureSoldier(r.soldier_id);
            if (!entry) continue;
            entry.suppliesCount = Number(r.supply_count || 0);
            entry.vehiclesFilled = Number(r.vehicles_count || 0);
        }

        for (const s of weekSanctions) {
            const entry = ensureSoldier(s.soldier_id);
            if (!entry) continue;
            entry.weekSanctionsCount += 1;
        }

        for (const a of absences) {
            ensureSoldier(a.user_id);
        }

        const soldierPerformances = Array.from(perfMap.values()).sort((a, b) =>
            (b.minutes - a.minutes) ||
            (b.arrests - a.arrests) ||
            (b.suppliesCount - a.suppliesCount) ||
            (b.vehiclesFilled - a.vehiclesFilled)
        );

        return {
            resetAt,
            hoursRows,
            totalMinutesBatch,
            arrestsRows,
            totalArrests,
            suppliesRows,
            totalSuppliesCount,
            totalVehiclesFilled,
            suppliesByType,
            weekSanctions,
            activeWarnings,
            courtMartials,
            absences,
            soldierPerformances
        };
    },

    buildWeeklyEmbeds(data) {
        const startSec = Math.floor(data.resetAt / 1000);
        const endSec = Math.floor(Date.now() / 1000);
        const performances = data.soldierPerformances || [];

        // ============================
        // EMBED 1: RESUMEN EJECUTIVO & CUADRO DE HONOR
        // ============================
        const topHours = data.hoursRows[0]
            ? `<@${data.hoursRows[0].user_id}> (${hm(data.hoursRows[0].total)})`
            : "*Ninguno*";
        const topArrests = data.arrestsRows[0]
            ? `<@${data.arrestsRows[0].soldier_id}> (${data.arrestsRows[0].count} arrestos)`
            : "*Ninguno*";
        const topSupplies = data.suppliesRows[0]
            ? `<@${data.suppliesRows[0].soldier_id}> (${data.suppliesRows[0].supply_count} abast. • ${data.suppliesRows[0].vehicles_count} veh.)`
            : "*Ninguno*";

        const activeDutyCount = data.hoursRows.length;
        const avgMinutes = activeDutyCount > 0 ? Math.round(data.totalMinutesBatch / activeDutyCount) : 0;

        const overviewEmbed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle(`🎖️ CIERRE SEMANAL DE DESEMPEÑO — ${config.system.name}`)
            .setDescription(
                `Balance consolidado e individual del contingente militar:\n` +
                `📅 **Desde:** <t:${startSec}:F>\n` +
                `📅 **Hasta:** <t:${endSec}:F>\n` +
                `👥 **Efectivos evaluados:** \`${performances.length}\` (${activeDutyCount} con servicio de guardia)\n\n` +
                `────────────────────────────────────────\n` +
                `🏆 **CUADRO DE HONOR DEL BATALLÓN**\n` +
                `• 🥇 **Mayor Servicio:** ${topHours}\n` +
                `• 🚨 **Líder de Capturas:** ${topArrests}\n` +
                `• 📦 **Líder Logístico:** ${topSupplies}\n` +
                `────────────────────────────────────────`
            )
            .addFields(
                {
                    name: "⏱️ Horas de Guardia",
                    value: `\`${hm(data.totalMinutesBatch)}\`\n*(Prom.: ${hm(avgMinutes)}/sold.)*`,
                    inline: true
                },
                {
                    name: "🚨 Arrestos Realizados",
                    value: `\`${data.totalArrests}\` procedimientos`,
                    inline: true
                },
                {
                    name: "📦 Abastecimientos",
                    value: `\`${data.totalSuppliesCount}\` realizados\n(\`${data.totalVehiclesFilled}\` vehículos llenos)`,
                    inline: true
                }
            )
            .setFooter({ text: "Comando General • Evaluación Semanal Consolidada" })
            .setTimestamp();

        if (data.suppliesByType.length > 0) {
            const breakdown = data.suppliesByType
                .map(t => `• **${t.supply_type}:** \`${t.type_count}\` abast. (\`${t.type_vehicles}\` veh.)`)
                .join("\n")
                .slice(0, 1024);
            overviewEmbed.addFields({
                name: "🚛 Desglose Logístico por Tipo",
                value: breakdown,
                inline: false
            });
        }

        // ============================
        // EMBEDS 2..N: EVALUACIÓN INDIVIDUAL POR SOLDADO (TODOS LOS EFECTIVOS)
        // ============================
        const evaluationEmbeds = [];
        if (performances.length === 0) {
            evaluationEmbeds.push(
                new EmbedBuilder()
                    .setColor(config.colors.ui)
                    .setTitle("📊 EVALUACIÓN INDIVIDUAL DE DESEMPEÑO")
                    .setDescription("*No se registró actividad operativa ni novedades durante este periodo.*")
                    .setFooter({ text: "Dirección de Operaciones Militares" })
            );
        } else {
            const totalPages = Math.ceil(performances.length / SOLDIERS_PER_EMBED);
            for (let page = 0; page < totalPages; page++) {
                const slice = performances.slice(page * SOLDIERS_PER_EMBED, (page + 1) * SOLDIERS_PER_EMBED);
                const lines = slice.map((s, idx) => {
                    const globalIdx = page * SOLDIERS_PER_EMBED + idx;
                    const badge = ["🥇", "🥈", "🥉"][globalIdx] || `\`#${globalIdx + 1}\``;

                    const statusFlags = [];
                    if (s.isCourtMartial) statusFlags.push("🔴 Corte Marcial");
                    else if (s.activeWarnings > 0) statusFlags.push(`⚠️ ${s.activeWarnings}/4 ADV`);
                    if (s.weekSanctionsCount > 0) statusFlags.push(`📄 ${s.weekSanctionsCount} sanc.`);
                    if (s.hasActiveAbsence) statusFlags.push("🏖️ Ausencia");
                    const statusLabel = statusFlags.length > 0 ? statusFlags.join(" • ") : "✅ Al día";

                    const metaParts = [];
                    if (s.rank && s.rank !== "Sin rango") metaParts.push(s.rank);
                    if (s.division && s.division !== "Sin división") metaParts.push(s.division);
                    const metaText = metaParts.length > 0 ? ` — *${metaParts.join(" • ")}*` : "";

                    return (
                        `${badge} <@${s.userId}>${metaText}\n` +
                        `└ ⏱️ **${hm(s.minutes)}** (\`${s.sessions}\` t.) │ 🚨 **${s.arrests}** arr. │ 📦 **${s.suppliesCount}** abast. (\`${s.vehiclesFilled}\` veh.) │ ${statusLabel}`
                    );
                });

                const titleSuffix = totalPages > 1 ? ` (${page + 1}/${totalPages})` : "";
                evaluationEmbeds.push(
                    new EmbedBuilder()
                        .setColor(config.colors.ui)
                        .setTitle(`📊 EVALUACIÓN INDIVIDUAL POR SOLDADO${titleSuffix}`)
                        .setDescription(lines.join("\n\n").slice(0, 4096))
                        .setFooter({ text: "Dirección de Operaciones Militares • Ficha consolidada (t. = turnos, veh. = vehículos)" })
                );
            }
        }

        // ============================
        // EMBED FINAL: AUDITORÍA DISCIPLINARIA & AUSENCIAS
        // ============================
        let disciplineDesc = "✅ **Comportamiento Impecable:** No hay soldados con advertencias activas.";
        if (data.activeWarnings.length > 0) {
            disciplineDesc = data.activeWarnings.map(w => {
                const isCourt = data.courtMartials.some(c => c.user_id === w.soldier_id);
                const tagStatus = isCourt ? "🔴 `SUSPENDIDO / CORTE MARCIAL`" : "⚠️ `Activa`";
                return `• <@${w.soldier_id}> — **${w.warnings}/4 advertencias** (${tagStatus})`;
            }).join("\n");
        }

        let weekSanctionsDesc = "*Sin sanciones aplicadas durante la semana.*";
        if (data.weekSanctions.length > 0) {
            weekSanctionsDesc = data.weekSanctions.slice(0, 12).map(s => {
                return `• <@${s.soldier_id}> — Adv \`${s.warning_number}/4\`: *${String(s.reason || "").slice(0, 140)}* (por <@${s.issued_by}>)`;
            }).join("\n");
        }

        let absencesDesc = "✅ Todo el contingente militar estuvo en disponibilidad completa.";
        if (data.absences.length > 0) {
            absencesDesc = data.absences.slice(0, 15).map(a => {
                const st = a.status === "ACTIVE" ? "🟢 `Vigente`" : "⚪ `Concluida`";
                return `• <@${a.user_id}> — *${String(a.reason || "").slice(0, 100)}* (${a.duration}) [${st}]`;
            }).join("\n");
        }

        const disciplineBody =
            "📌 **Normativa:** Las advertencias disciplinarias son **acumulativas y no se eliminan** en el cierre semanal para preservar el historial del expediente.\n\n" +
            "**⚠️ Censo de Advertencias Militares Activas:**\n" +
            disciplineDesc + "\n\n" +
            "**📄 Sanciones Aplicadas en esta Semana:**\n" +
            weekSanctionsDesc;

        const disciplineEmbed = new EmbedBuilder()
            .setColor(data.activeWarnings.length > 0 ? coreConfig.colors.warning : coreConfig.colors.success)
            .setTitle("⚖️ ESTADO DISCIPLINARIO Y REGISTRO DE AUSENCIAS")
            .setDescription(disciplineBody.slice(0, 4096))
            .addFields(
                { name: "📋 Novedades y Permisos de Ausencia", value: absencesDesc.slice(0, 1024), inline: false }
            )
            .setFooter({ text: "Auditoría Interna • Ejército Nacional" });

        return [overviewEmbed, ...evaluationEmbeds, disciplineEmbed];
    },

    async generate(bot, auto = false, interaction = null, privateForGeneral = false) {
        if (interaction && !interaction.deferred && !interaction.replied) {
            await interaction.deferReply({ ephemeral: Boolean(privateForGeneral) }).catch(() => null);
        }

        const resetAt = await this.ensureMeta(bot);
        const data = await this.collectWeeklyData(bot, resetAt);

        const hasActivity =
            data.hoursRows.length > 0 ||
            data.totalArrests > 0 ||
            data.totalSuppliesCount > 0 ||
            data.weekSanctions.length > 0 ||
            data.absences.length > 0;

        if (!hasActivity && interaction) {
            const payload = {
                content: "ℹ️ No se ha registrado actividad (horas, arrestos, suministros ni novedades) desde el último cierre semanal.",
                ephemeral: true
            };
            return interaction.deferred ? interaction.editReply(payload) : interaction.reply(payload);
        }

        const embeds = this.buildWeeklyEmbeds(data);
        const batches = chunkEmbedBatches(embeds);

        // Envío Automático por Cron
        if (auto) {
            const now = new Date();
            const minuteKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()} ${now.getHours()}:${now.getMinutes()}`;

            const channelId = config.channels.report || coreConfig.channels.report;
            if (!channelId) return;

            const guild = await bot.client.guilds.fetch(config.guildId).catch(() => null);
            if (!guild) return;

            const channel = await guild.channels.fetch(channelId).catch(() => null);
            if (!channel || !channel.isTextBased()) return;

            for (const batch of batches) {
                await channel.send({ embeds: batch });
            }

            // Actualizar reinicio de la semana para el nuevo ciclo de horas, arrestos y suministros
            await this.setWeeklyResetNow(bot);
            await this._setLastAutoRunMinute(bot, minuteKey);
            await logs.weeklyReport(bot, true, null);
            return;
        }

        // Envío Manual Privado para General (Previsualización)
        if (interaction && privateForGeneral) {
            const firstBatch = batches[0] || [];
            await (interaction.deferred
                ? interaction.editReply({ embeds: firstBatch })
                : interaction.reply({ embeds: firstBatch, ephemeral: true }));
            for (const batch of batches.slice(1)) {
                await interaction.followUp({ embeds: batch, ephemeral: true }).catch(() => null);
            }
            await logs.weeklyReport(bot, false, interaction.user);
            return;
        }

        // Envío Manual Público al canal de cierre de semana
        if (interaction && !privateForGeneral) {
            const channelId = config.channels.report || coreConfig.channels.report;
            const targetChannel = (channelId && interaction.guild)
                ? (interaction.guild.channels.cache.get(channelId) || await interaction.guild.channels.fetch(channelId).catch(() => null))
                : interaction.channel;

            if (targetChannel && targetChannel.id !== interaction.channelId && targetChannel.isTextBased()) {
                for (const batch of batches) {
                    await targetChannel.send({ embeds: batch });
                }
                const payload = {
                    content: `✅ **Cierre semanal emitido exitosamente.** Publicado en <#${targetChannel.id}>.`
                };
                await (interaction.deferred ? interaction.editReply(payload) : interaction.reply({ ...payload, ephemeral: true }));
            } else {
                const firstBatch = batches[0] || [];
                await (interaction.deferred
                    ? interaction.editReply({ embeds: firstBatch })
                    : interaction.reply({ embeds: firstBatch, ephemeral: false }));
                for (const batch of batches.slice(1)) {
                    await interaction.followUp({ embeds: batch, ephemeral: false }).catch(() => null);
                }
            }

            // Actualizar reinicio de la semana para el nuevo ciclo
            await this.setWeeklyResetNow(bot);
            await logs.weeklyReport(bot, false, interaction.user);
        }
    }
};
