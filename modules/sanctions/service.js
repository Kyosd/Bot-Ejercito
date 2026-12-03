// modules/sanctions/service.js
"use strict";

const { EmbedBuilder } = require("discord.js");
const coreConfig = require("../../core/config");
const config = require("./config");
const { RANK_HIERARCHY, rankCodeFor, resolveMemberRank } = require("../../core/identity");

module.exports = {
    async getWarnings(bot, soldierId) {
        const row = await bot.db.get(
            "SELECT warnings FROM soldier_warnings WHERE soldier_id = ?",
            [soldierId]
        );
        return row ? Number(row.warnings || 0) : 0;
    },

    async updateWarnings(bot, soldierId, soldierTag, warnings) {
        const timestamp = Date.now();

        await bot.db.run(
            `
            INSERT INTO soldier_warnings (soldier_id, soldier_tag, warnings, last_update)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(soldier_id) DO UPDATE SET 
                warnings = excluded.warnings,
                soldier_tag = excluded.soldier_tag,
                last_update = excluded.last_update
        `,
            [soldierId, soldierTag, warnings, timestamp]
        );
    },

    /**
     * Aplica una degradación militar de 1 a 2 rangos en la jerarquía institucional.
     */
    async demoteSoldier(bot, guild, soldierId, demoteCount = 1, actorTag = "Alto Mando") {
        if (!demoteCount || demoteCount <= 0) return null;

        const profile = await bot.db.get("SELECT * FROM soldier_profiles WHERE user_id = ?", [soldierId]);
        let currentRankName = profile?.rank || "Soldado";

        let member = null;
        if (guild) {
            member = await guild.members.fetch(soldierId).catch(() => null);
            if (member) {
                const resolved = resolveMemberRank(member);
                if (resolved?.rank) currentRankName = resolved.rank;
            }
        }

        const currentIndex = RANK_HIERARCHY.findIndex(r => r.name.toLowerCase() === currentRankName.toLowerCase());
        const targetIndex = currentIndex !== -1
            ? Math.min(RANK_HIERARCHY.length - 1, currentIndex + demoteCount)
            : RANK_HIERARCHY.length - 1;

        const newRank = RANK_HIERARCHY[targetIndex];
        const newRankCode = rankCodeFor(newRank.name);

        // Actualizar soldier_profiles
        await bot.db.run(`
            INSERT INTO soldier_profiles (user_id, rank, rank_code)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                rank = excluded.rank,
                rank_code = excluded.rank_code;
        `, [soldierId, newRank.name, newRankCode]);

        // Manejo de roles en Discord si es posible
        if (member && guild) {
            if (guild.roles.cache.size <= 1) {
                await guild.roles.fetch().catch(() => null);
            }
            const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
            const findRankRole = (rolesList, rankName) => {
                const target = norm(rankName);
                const regex = new RegExp(`(^|[\\s_\\-\\[\\](){}|/])${target}([\\s_\\-\\[\\](){}|/]|$)`, "i");
                return rolesList.find(r => r.name && (norm(r.name) === target || regex.test(norm(r.name))));
            };

            const oldRankObj = currentIndex !== -1 ? RANK_HIERARCHY[currentIndex] : null;
            const rolesList = Array.from(guild.roles.cache.values ? guild.roles.cache.values() : []);
            if (oldRankObj) {
                const oldRole = findRankRole(rolesList, oldRankObj.name);
                if (oldRole && member.roles.cache.has(oldRole.id)) {
                    await member.roles.remove(oldRole.id, `Degradación disciplinaria impuesta por ${actorTag}`).catch(() => null);
                }
            }
            const newRole = findRankRole(rolesList, newRank.name);
            if (newRole && !member.roles.cache.has(newRole.id)) {
                await member.roles.add(newRole.id, `Degradación disciplinaria impuesta por ${actorTag}`).catch(() => null);
            }
        }

        return {
            oldRank: currentRankName,
            newRank: newRank.name,
            demoteCount
        };
    },

    /**
     * Sincroniza los roles disciplinarios en Discord:
     * - Si activeRoleKey es ('call', 'adv1', 'adv2', 'adv3'):
     *   Asegura el rol separador + el rol específico y retira los demás.
     * - Si activeRoleKey es null:
     *   Retira los roles de advertencia y el rol separador.
     */
    async syncDisciplinaryRoles(guild, soldierId, activeRoleKey, bot = null) {
        if (!guild || !soldierId) return;

        const roles = await config.getRoles(bot?.db);
        const member = await guild.members.fetch(soldierId).catch(() => null);
        if (!member) return;

        const warningRolesList = [roles.call, roles.adv1, roles.adv2, roles.adv3].filter(Boolean);

        if (activeRoleKey && roles[activeRoleKey]) {
            const targetRoleId = roles[activeRoleKey];

            // 1. Asignar rol separador si no lo tiene
            if (roles.separator && !member.roles.cache.has(roles.separator)) {
                await member.roles.add(roles.separator, "Separador disciplinario (advertencias)").catch(err => {
                    console.warn(`[sanctions] No se pudo asignar rol separador ${roles.separator}:`, err.message);
                });
            }

            // 2. Asignar rol de la sanción específica
            if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
                await member.roles.add(targetRoleId, `Sanción disciplinaria: ${activeRoleKey}`).catch(err => {
                    console.warn(`[sanctions] No se pudo asignar rol ${targetRoleId}:`, err.message);
                });
            }

            // 3. Remover cualquier otro rol de advertencia/llamado diferente al actual
            for (const rId of warningRolesList) {
                if (rId !== targetRoleId && member.roles.cache.has(rId)) {
                    await member.roles.remove(rId, "Actualización de escala disciplinaria").catch(err => {
                        console.warn(`[sanctions] No se pudo remover rol anterior ${rId}:`, err.message);
                    });
                }
            }
        } else if (!activeRoleKey) {
            // Limpieza total: remover todos los roles de advertencia
            for (const rId of warningRolesList) {
                if (member.roles.cache.has(rId)) {
                    await member.roles.remove(rId, "Retiro de sanciones disciplinarias").catch(() => null);
                }
            }
            // Y remover el rol separador
            if (roles.separator && member.roles.cache.has(roles.separator)) {
                await member.roles.remove(roles.separator, "Retiro de separador disciplinario").catch(() => null);
            }
        }
    },

    /**
     * Aplica cualquiera de los 7 niveles disciplinarios con validación de multas,
     * observación, degradación y expulsión según corresponda.
     */
    async applyDisciplinaryMeasure(bot, options) {
        const {
            guild,
            soldierId,
            soldierTag,
            levelId,
            reason,
            evidence = "No proporcionadas",
            observations = null,
            finePercentage = 0,
            demotionRanks = 0,
            issuedBy,
            issuedByTag
        } = options;

        const levelDef = config.LEVELS[levelId];
        if (!levelDef) {
            throw new Error(`Nivel disciplinario inválido: "${levelId}".`);
        }
        const now = Date.now();

        // Validar porcentaje de multa y degradación contra los topes del nivel
        const safeFine = Math.min(levelDef.maxFine || 0, Math.max(0, Number(finePercentage) || 0));
        const safeDemotion = Math.min(levelDef.maxDemotion || 0, Math.max(0, Number(demotionRanks) || 0));

        // Calcular estado de observación si aplica
        let observationUntil = null;
        if (levelDef.observationDays > 0) {
            observationUntil = now + (levelDef.observationDays * 24 * 60 * 60 * 1000);
        }

        let newWarning = 0;
        let isCourtMartial = false;
        let autoDischarged = false;
        let vetoEndDate = null;
        let demotionResult = null;

        const txRes = await bot.db.transaction(async (tx) => {
            const warnRow = await tx.get(
                "SELECT warnings FROM soldier_warnings WHERE soldier_id = ?",
                [soldierId]
            );
            const profileRow = await tx.get(
                "SELECT institutional_status FROM soldier_profiles WHERE user_id = ?",
                [soldierId]
            );

            const currentWarnings = warnRow ? Number(warnRow.warnings || 0) : 0;

            if (currentWarnings >= 4 && profileRow?.institutional_status === "BAJA") {
                return { alreadyAtLimit: true, newWarning: currentWarnings };
            }

            // Escala de 4 pasos (1/4 Llamado -> 2/4 ADV 1 -> 3/4 ADV 2 -> 4/4 ADV 3 / Expulsión)
            let nextWarn = levelDef.immediateDischarge ? 4 : Math.min(4, currentWarnings + 1);

            await tx.run(
                `
                INSERT INTO sanctions 
                (soldier_id, soldier_tag, reason, evidence, warning_number, issued_by, issued_by_tag, timestamp, status, sanction_type, observations, fine_percentage, observation_until, demotion_ranks, cupula_case)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?)
                `,
                [
                    soldierId, soldierTag, reason, evidence, nextWarn,
                    issuedBy, issuedByTag, now, levelDef.id, observations,
                    safeFine, observationUntil, safeDemotion, levelDef.cupula ? 1 : 0
                ]
            );

            await tx.run(
                `
                INSERT INTO soldier_warnings (soldier_id, soldier_tag, warnings, last_update)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(soldier_id) DO UPDATE SET 
                    warnings = excluded.warnings,
                    soldier_tag = excluded.soldier_tag,
                    last_update = excluded.last_update
                `,
                [soldierId, soldierTag, nextWarn, now]
            );

            return { alreadyAtLimit: false, newWarning: nextWarn };
        });

        if (txRes.alreadyAtLimit) {
            return {
                alreadyAtLimit: true,
                newWarning: txRes.newWarning,
                levelDef,
                finePercentage: safeFine
            };
        }

        newWarning = txRes.newWarning;
        isCourtMartial = newWarning >= 4 || Boolean(levelDef.immediateDischarge);

        let targetRoleKey = levelDef.roleKey || "call";
        if (isCourtMartial) targetRoleKey = "adv3";

        if (guild) {
            await this.syncDisciplinaryRoles(guild, soldierId, targetRoleKey, bot);
        }

        // Aplicar degradación militar dentro del tope permitido del nivel
        if (safeDemotion > 0) {
            demotionResult = await this.demoteSoldier(bot, guild, soldierId, safeDemotion, issuedByTag);
        }

        // Aplicar baja automática / expulsión y veto temporal (1 mes) si llega a 4/4 o falta extrema
        if (isCourtMartial) {
            const personnelService = bot.modules?.personnel?.service;
            if (personnelService) {
                const dischargeRes = await personnelService.executeDischarge(bot, {
                    guild,
                    targetUserId: soldierId,
                    actorId: issuedBy,
                    actorTag: issuedByTag,
                    reason: `Baja institucional por ${levelDef.name} (${newWarning}/4). Última infracción: ${reason}`,
                    dischargeType: levelDef.immediateDischarge ? "EXPULSION_INMEDIATA" : "AUTOMATICA_4_ADV",
                    skipNotify: true
                });

                if (!dischargeRes.alreadyDischarged) {
                    autoDischarged = true;
                    vetoEndDate = personnelService.addCalendarMonths(now, 1);

                    await personnelService.applyVeto(bot, {
                        guild,
                        targetUserId: soldierId,
                        actorId: issuedBy,
                        actorTag: issuedByTag,
                        vetoType: "TEMPORAL",
                        reason: levelDef.immediateDischarge
                            ? `Veto temporal inicial por ${levelDef.name}. Remitido a Cúpula militar.`
                            : `Veto automático de 1 mes por acumulación de ${newWarning}/4 advertencias.`,
                        startDate: now,
                        endDate: vetoEndDate
                    });
                }
            }
        }

        return {
            alreadyAtLimit: false,
            newWarning,
            levelDef,
            finePercentage: safeFine,
            observationUntil,
            demotionResult,
            isCourtMartial,
            autoDischarged,
            vetoEndDate
        };
    },

    async getLatestSanction(bot, soldierId) {
        return bot.db.get(
            `
            SELECT * FROM sanctions
            WHERE soldier_id = ? AND status = 'ACTIVE'
            ORDER BY id DESC LIMIT 1
        `,
            [soldierId]
        );
    },

    async getSanctionsList(bot) {
        return bot.db.all(`
            SELECT soldier_id, soldier_tag, warnings
            FROM soldier_warnings
            WHERE warnings > 0
            ORDER BY warnings DESC
        `);
    },

    async getHistory(bot, soldierId) {
        return bot.db.all(
            `
            SELECT * FROM sanctions WHERE soldier_id = ?
            ORDER BY id ASC
        `,
            [soldierId]
        );
    },

    /**
     * Anula la última advertencia activa y sincroniza los roles.
     */
    async removeOneWarning(bot, soldierId, revokedBy = "SYSTEM", revokeReason = "Anulación administrativa de última advertencia", guild = null) {
        const now = Date.now();
        let remainingWarnings = 0;

        await bot.db.transaction(async (tx) => {
            const warnRow = await tx.get("SELECT warnings FROM soldier_warnings WHERE soldier_id = ?", [soldierId]);
            const current = warnRow ? Number(warnRow.warnings || 0) : 0;

            const latest = await tx.get(
                "SELECT id FROM sanctions WHERE soldier_id = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1",
                [soldierId]
            );

            if (latest) {
                await tx.run(
                    "UPDATE sanctions SET status = 'REVOKED', revoked_by = ?, revoked_at = ?, revoke_reason = ? WHERE id = ?",
                    [revokedBy, now, revokeReason, latest.id]
                );
            }

            if (current > 1) {
                remainingWarnings = current - 1;
                await tx.run(
                    `
                    UPDATE soldier_warnings
                    SET warnings = warnings - 1,
                        last_update = ?
                    WHERE soldier_id = ?
                `,
                    [now, soldierId]
                );
            } else {
                remainingWarnings = 0;
                await tx.run(
                    `
                    DELETE FROM soldier_warnings WHERE soldier_id = ?
                `,
                    [soldierId]
                );
            }
        });

        // Sincronizar roles en Discord
        if (guild) {
            let roleKey = null;
            if (remainingWarnings > 0) {
                const latestRemaining = await bot.db.get(
                    "SELECT sanction_type FROM sanctions WHERE soldier_id = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1",
                    [soldierId]
                );
                const fallbackMap = { 1: "call", 2: "adv1", 3: "adv2", 4: "adv3" };
                roleKey = config.LEVELS[latestRemaining?.sanction_type]?.roleKey || fallbackMap[Math.min(4, remainingWarnings)] || "call";
            }

            await this.syncDisciplinaryRoles(guild, soldierId, roleKey, bot);
        }

        return remainingWarnings;
    },

    /**
     * Anula todas las advertencias activas y retira los roles disciplinarios.
     */
    async removeAllWarnings(bot, soldierId, revokedBy = "SYSTEM", revokeReason = "Reseteo administrativo de advertencias", guild = null) {
        const now = Date.now();
        await bot.db.transaction(async (tx) => {
            await tx.run(
                "DELETE FROM soldier_warnings WHERE soldier_id = ?",
                [soldierId]
            );
            await tx.run(
                `
                UPDATE sanctions
                SET status = 'REVOKED', revoked_by = ?, revoked_at = ?, revoke_reason = ?
                WHERE soldier_id = ? AND status = 'ACTIVE'
                `,
                [revokedBy, now, revokeReason, soldierId]
            );
        });

        // Retirar todos los roles disciplinarios y el separador
        if (guild) {
            await this.syncDisciplinaryRoles(guild, soldierId, null, bot);
        }
    }
};
