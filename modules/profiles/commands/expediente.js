// modules/profiles/commands/expediente.js
"use strict";

const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const coreConfig = require("../../../core/config");
const { getWeekStart } = require("../../../core/week");
const { resolveMemberRank, resolveMemberDivisionDetails, rankCodeFor } = require("../../../core/identity");

function hm(minutes) {
    const n = Math.max(0, Number(minutes) || 0);
    return `${Math.floor(n / 60)}h ${n % 60}m`;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("expediente")
        .setDescription("Consulta la hoja de vida militar y estadísticas de un soldado")
        .addUserOption(opt =>
            opt.setName("soldado")
                .setDescription("Soldado a consultar (opcional, por defecto tú mismo)")
                .setRequired(false)
        ),

    async execute(bot, interaction) {
        await interaction.deferReply();
        const targetUser = interaction.options.getUser("soldado") || interaction.user;
        const userId = targetUser.id;
        const db = bot.db;

        // Obtener GuildMember y asegurar roles del servidor cargados para resolver rango y división con precisión
        if (interaction.guild?.roles?.cache?.size <= 1) {
            await interaction.guild.roles.fetch().catch(() => null);
        }
        const member = interaction.guild?.members.cache.get(userId)
            || await interaction.guild?.members.fetch(userId).catch(() => null);

        const resolvedRank = member ? resolveMemberRank(member) : null;
        const divDetails = member ? resolveMemberDivisionDetails(member, "Sin división") : null;
        const resolvedDivision = divDetails ? divDetails.division : null;
        const roleMedals = divDetails?.medals || [];
        const serializedRoleMedals = JSON.stringify(roleMedals);

        let profile = await db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [userId]);
        if (!profile) {
            const initRank = resolvedRank?.role
                ? resolvedRank.rank
                : (divDetails?.externalFactions?.length ? "Policía Nacional (Aliado)" : "Sin rango");
            const initCode = resolvedRank?.role ? resolvedRank.code : (divDetails?.externalFactions?.length ? "" : "☆R☆");
            const initDiv = resolvedDivision || "Sin división";
            await db.run(
                "INSERT INTO soldier_profiles (user_id, rank, division, joined_at, medals, rank_code) VALUES (?, ?, ?, ?, ?, ?)",
                [userId, initRank, initDiv, Date.now(), serializedRoleMedals, initCode]
            );
            profile = {
                user_id: userId,
                rank: initRank,
                division: initDiv,
                joined_at: Date.now(),
                medals: serializedRoleMedals,
                notes: "",
                display_name: null,
                plate: null,
                rank_code: initCode,
                verified_at: null,
                institutional_status: member ? "ACTIVE" : "INACTIVE"
            };
        } else if (member && resolvedRank) {
            const effectiveRank = resolvedRank.role
                ? resolvedRank.rank
                : (divDetails?.externalFactions?.length ? "Policía Nacional (Aliado)" : resolvedRank.rank);
            const effectiveCode = resolvedRank.role ? resolvedRank.code : "";
            // Sincronizar automáticamente en BD solo cuando el miembro sigue en el servidor
            if (
                profile.rank !== effectiveRank ||
                profile.rank_code !== effectiveCode ||
                profile.division !== resolvedDivision ||
                (profile.medals || "[]") !== serializedRoleMedals
            ) {
                await db.run(
                    "UPDATE soldier_profiles SET rank = ?, rank_code = ?, division = ?, medals = ? WHERE user_id = ?",
                    [effectiveRank, effectiveCode, resolvedDivision, serializedRoleMedals, userId]
                ).catch(() => null);
                profile.rank = effectiveRank;
                profile.rank_code = effectiveCode;
                profile.division = resolvedDivision;
                profile.medals = serializedRoleMedals;
            }
        }

        // Estado del servicio
        const active = await db.get("SELECT * FROM hours_active WHERE user_id = ?", [userId]);
        const absence = await bot.modules?.absences?.service?.isAbsent(bot, userId).catch(() => null);
        const veto = await bot.modules?.personnel?.service?.getActiveVeto(bot, userId).catch(() => null);

        let estadoServicio = "<:online:1565829960638267414> **Libre de Servicio**";
        if (profile.institutional_status === "BAJA" || profile.institutional_status === "INACTIVO") {
            estadoServicio = `📤 **BAJA INSTITUCIONAL** (${profile.discharge_type || "ADMINISTRATIVA"})\n└ *Motivo:* ${profile.discharge_reason || "Sin especificar"}`;
        } else if (absence) {
            estadoServicio = `<a:offline:1567957044928192673> **Inactivo / Permiso Militar**\n└ *Motivo:* ${absence.reason} (Retorno: \`${absence.duration}\`)`;
        } else if (active) {
            if (active.paused_at) {
                estadoServicio = `<:paused:1565446432058638386> **En Pausa** (desde <t:${Math.floor(active.paused_at / 1000)}:R>)`;
            } else {
                estadoServicio = `<:active:1565445915781763336> **En Servicio Activo** (iniciado <t:${Math.floor(active.start / 1000)}:R>)`;
            }
        }

        const hoursMod = bot.modules?.hours;
        let weeklyMinutes = 0;
        if (hoursMod?.weekly) {
            weeklyMinutes = await hoursMod.weekly.getUserWeeklyMinutes(bot, userId);
        }

        const totalRow = await db.get("SELECT SUM(duration) AS total FROM hours_sessions WHERE user_id = ?", [userId]);
        const totalMinutes = Number(totalRow?.total || 0);

        const warnRow = await db.get("SELECT warnings FROM soldier_warnings WHERE soldier_id = ?", [userId]);
        const warnings = warnRow?.warnings || 0;
        const blocked = await db.get("SELECT reason FROM hours_blocked WHERE user_id = ?", [userId]);

        let disciplinario = `<a:alert:1565453809038262432> **Advertencias:** \`${warnings}/4\``;
        if (veto) {
            const vetoExp = veto.veto_type === "PERMANENTE" ? "Permanente" : `hasta <t:${Math.floor(Number(veto.end_date) / 1000)}:d>`;
            disciplinario += `\n🚫 **VETO ${veto.veto_type}** (${vetoExp})\n*Motivo:* ${veto.reason}`;
        } else if (blocked) {
            disciplinario += `\n<:suspended:1565457686806397093> **ESTADO:** \`SUSPENDIDO / BLOQUEADO\`\n*Motivo:* ${blocked.reason}`;
        } else if (warnings === 0) {
            disciplinario += "\n<:verified:1565457686806397093> **Conducta:** `Impecable`";
        }

        let medalEntries = member ? [...roleMedals] : [];
        if (medalEntries.length === 0) {
            try {
                const parsed = JSON.parse(profile.medals || "[]");
                if (Array.isArray(parsed)) medalEntries = parsed;
            } catch (_) {}
        }
        const medalsList = medalEntries.length > 0
            ? medalEntries.map(m => `🎖️ ${m}`).join(" • ")
            : "Sin condecoraciones aún.";

        const weekStart = await getWeekStart(db);
        const arrestsWeek = await db.get(
            "SELECT COUNT(*) AS n FROM arrests WHERE soldier_id = ? AND created_at >= ?",
            [userId, weekStart]
        ).catch(() => ({ n: 0 }));
        const arrestsTotal = await db.get(
            "SELECT COUNT(*) AS n FROM arrests WHERE soldier_id = ?",
            [userId]
        ).catch(() => ({ n: 0 }));
        const lastArrest = await db.get(
            "SELECT civilian_name, infraction_label, created_at FROM arrests WHERE soldier_id = ? ORDER BY created_at DESC LIMIT 1",
            [userId]
        ).catch(() => null);

        const suppliesWeek = await db.get(
            "SELECT COUNT(*) AS n, COALESCE(SUM(vehicles_filled), 0) AS v FROM supplies WHERE soldier_id = ? AND created_at >= ?",
            [userId, weekStart]
        ).catch(() => ({ n: 0, v: 0 }));
        const suppliesTotal = await db.get(
            "SELECT COUNT(*) AS n, COALESCE(SUM(vehicles_filled), 0) AS v FROM supplies WHERE soldier_id = ?",
            [userId]
        ).catch(() => ({ n: 0, v: 0 }));

        const isPoliceAllyOnly = Boolean(member && !resolvedRank?.role && divDetails?.externalFactions?.length > 0);
        const code = resolvedRank?.role
            ? resolvedRank.code
            : (isPoliceAllyOnly ? "" : (profile.rank_code || rankCodeFor(profile.rank, "")));
        const rankName = resolvedRank?.role
            ? resolvedRank.rank
            : (isPoliceAllyOnly ? "Policía Nacional (Aliado)" : (profile.rank || "Sin rango"));
        const divisionName = resolvedDivision || profile.division || "Sin división";

        let divisionFieldValue = `**${divisionName}**`;
        if (divDetails?.divisions?.length > 1) {
            divisionFieldValue = divDetails.divisions
                .map(d => (d.rank ? `• **${d.name}** (\`${d.rank}\`)` : `• **${d.name}**`))
                .join("\n")
                .slice(0, 1024);
        } else if (divDetails?.divisionRank) {
            divisionFieldValue = `**${divisionName}**\n└ *Cargo:* \`${divDetails.divisionRank}\``.slice(0, 1024);
        }

        const extraFields = [];
        if (divDetails?.externalFactions?.length > 0) {
            const extText = divDetails.externalFactions
                .map(e => (e.role ? `• **${e.name}:** \`${e.role}\`` : `• **${e.name}**`))
                .join("\n")
                .slice(0, 1024);
            extraFields.push({ name: "🤝 Facción Aliada", value: extText, inline: true });
        }
        if (divDetails?.areas?.length > 0) {
            const areasText = divDetails.areas
                .map(a => (a.rank ? `• **${a.name}:** \`${a.rank}\`` : `• **${a.name}**`))
                .join("\n")
                .slice(0, 1024);
            extraFields.push({ name: "🏛️ Áreas / Dependencias", value: areasText, inline: true });
        }
        if (divDetails?.courses?.length > 0) {
            const coursesText = divDetails.courses
                .map(c => `• ${c}`)
                .join("\n")
                .slice(0, 1024);
            extraFields.push({ name: "🎓 Cursos", value: coursesText, inline: true });
        }

        const identity = profile.plate
            ? `\`[${profile.plate}] ${profile.display_name || targetUser.username}${code ? ` ${code}` : ""}\``
            : "`Sin placa — pendiente de verificación`";
        const verified = profile.verified_at
            ? `<a:verified:1563959567191244892> Verificado <t:${Math.floor(Number(profile.verified_at) / 1000)}:d>`
            : "<a:unverified:1565457686806397093> Sin verificar";
        const recruitedLine = profile.recruiting_officer
            ? `\n🎖️ **Contratado por:** \`${String(profile.recruiting_officer).slice(0, 100)}\``
            : "";

        let arrestLine = `• **Semana:** \`${Number(arrestsWeek?.n || 0)}\` efectuados\n• **Total:** \`${Number(arrestsTotal?.n || 0)}\` efectuados`;
        if (lastArrest) {
            const civText = lastArrest.civilian_name ? ` (${lastArrest.civilian_name})` : "";
            arrestLine += `\n• **Último:** ${lastArrest.infraction_label}${civText} (<t:${Math.floor(lastArrest.created_at / 1000)}:R>)`;
        }

        const embed = new EmbedBuilder()
            .setColor(coreConfig.colors.militaryGold || "#d4af37")
            .setTitle(`<:profile:1565472624921018491> EXPEDIENTE MILITAR — ${targetUser.username}`)
            .setDescription(`Identidad operativa: ${identity}\n${verified}${recruitedLine}`)
            .addFields([
                { name: "<:soldier:1567962392921505963> Soldado", value: `<@${userId}>`, inline: true },
                { name: "<:rank:1567997890356445373> Rango", value: code ? `**${rankName}** ${code}` : `**${rankName}**`, inline: true },
                { name: "<:division:1567999300116414494> División", value: divisionFieldValue, inline: true },
                ...extraFields,
                { name: "<:status:1565445915781763336> Estado actual", value: estadoServicio, inline: false },
                { name: "<a:clock:1563960095950245888> Servicio", value: `• **Semana:** \`${hm(weeklyMinutes)}\`\n• **Histórico:** \`${hm(totalMinutes)}\``, inline: true },
                { name: "<:discipline:1568001868964167781> Disciplina", value: String(disciplinario).slice(0, 1024), inline: true },
                { name: "<a:arrest:1565823848610406523> Arrestos", value: arrestLine.slice(0, 1024), inline: true },
                { name: "<:supplies:1568241632489508945> Abastecimiento", value: `• **Semana:** \`${Number(suppliesWeek?.n || 0)}\` abast. (\`${Number(suppliesWeek?.v || 0)}\` veh.)\n• **Total:** \`${Number(suppliesTotal?.n || 0)}\` abast. (\`${Number(suppliesTotal?.v || 0)}\` veh.)`, inline: true },
                { name: "<:stars:1568242028213706752> Condecoraciones", value: String(medalsList).slice(0, 1024), inline: false }
            ])
            .setFooter({ text: "Comando General • Sistema Táctico de Personal" })
            .setTimestamp();

        coreConfig.applyInstitutionThumbnail(embed);

        return interaction.editReply({ embeds: [embed] });
    }
};
