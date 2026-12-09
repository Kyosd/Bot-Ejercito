"use strict";

const RANK_HIERARCHY = [
    { name: "Director General", code: "☆DG☆", level: 100, keywords: ["director general"] },
    { name: "General", code: "☆Gral☆", level: 95, keywords: ["general"] },
    { name: "Mayor General", code: "☆MG☆", level: 92, keywords: ["mayor general"] },
    { name: "Brigadier General", code: "☆BG☆", level: 90, keywords: ["brigadier general"] },
    { name: "Coronel", code: "☆Col☆", level: 85, keywords: ["coronel", "col"] },
    { name: "Teniente Coronel", code: "☆TC☆", level: 82, keywords: ["teniente coronel", "tte coronel"] },
    { name: "Mayor", code: "☆My☆", level: 80, keywords: ["mayor", "my"] },
    { name: "Capitán", code: "☆Cap☆", level: 70, keywords: ["capitán", "capitan", "cap"] },
    { name: "Teniente", code: "☆Tte☆", level: 65, keywords: ["teniente", "tte"] },
    { name: "Subteniente", code: "☆ST☆", level: 60, keywords: ["subteniente", "sub teniente"] },
    { name: "Sargento Mayor", code: "☆SM☆", level: 55, keywords: ["sargento mayor"] },
    { name: "Sargento Primero", code: "☆SP☆", level: 52, keywords: ["sargento primero"] },
    { name: "Sargento Vice Primero", code: "☆SV☆", level: 50, keywords: ["sargento vice primero", "sargento viceprimero"] },
    { name: "Sargento Segundo", code: "☆SS☆", level: 48, keywords: ["sargento segundo"] },
    { name: "Cabo Primero", code: "☆CB1☆", level: 42, keywords: ["cabo primero"] },
    { name: "Cabo Segundo", code: "☆CB2☆", level: 40, keywords: ["cabo segundo"] },
    { name: "Cabo Tercero", code: "☆CB3☆", level: 38, keywords: ["cabo tercero"] },
    { name: "Soldado Razo", code: "☆S☆", level: 20, keywords: ["soldado razo", "soldado raso", "soldado"] },
    { name: "Soldado Cadete", code: "☆SC☆", level: 10, keywords: ["soldado cadete", "cadete"] }
];

const RANK_CODES = {
    ...Object.fromEntries(
        RANK_HIERARCHY.flatMap(r => {
            const plain = r.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            return plain !== r.name ? [[r.name, r.code], [plain, r.code]] : [[r.name, r.code]];
        })
    ),
    // Compatibilidad histórica para registros antiguos en base de datos
    Cabo: "☆C☆",
    Sargento: "☆Sg☆",
    Soldado: "☆S☆",
    Recluta: "☆R☆"
};

const KNOWN_DIVISIONS = [
    { name: "Fuerzas Especiales", keywords: ["fuerzas especiales", "fuerza especial", "special forces", "ffee"] },
    { name: "Policía Militar", keywords: ["policía militar", "policia militar", "pm"] },
    { name: "Blindados", keywords: ["blindados", "caballería", "caballeria", "tanques"] },
    { name: "Fuerza Aérea", keywords: ["fuerza aérea", "fuerza aerea", "aviación", "aviacion", "piloto"] },
    { name: "Artillería", keywords: ["artillería", "artilleria"] },
    { name: "Sanidad Militar", keywords: ["sanidad", "médico", "medico", "paramédico", "paramedico"] },
    { name: "Logística", keywords: ["logística", "logistica", "abastecimiento"] },
    { name: "Infantería", keywords: ["infantería", "infanteria"] }
];

const RANK_MATCHERS = RANK_HIERARCHY
    .flatMap(item => item.keywords.map(kw => ({ item, kwNorm: normalizeText(kw) })))
    .filter(entry => entry.kwNorm.length > 0)
    .sort((a, b) => b.kwNorm.length - a.kwNorm.length || b.item.level - a.item.level);

function normalizeText(text) {
    return String(text || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function escapeRegex(value) {
    return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rankCodeFor(rank, fallback = "☆R☆") {
    if (!rank) return fallback;
    if (RANK_CODES[rank]) return RANK_CODES[rank];
    const key = Object.keys(RANK_CODES).find(k => k.toLowerCase() === String(rank).toLowerCase());
    return key ? RANK_CODES[key] : fallback;
}

/**
 * Determina si un nombre de rol corresponde a un separador visual en Discord
 * (ej: «═══• CITEC •═══», «═══• DIVISIONES EJC •═══», <<<...>>>, /////.../////).
 */
function isSeparatorRole(roleName) {
    const raw = String(roleName || "").trim();
    if (!raw) return false;
    return (
        /[═━─—]{2,}/.test(raw) ||
        (/«/.test(raw) && /»/.test(raw)) ||
        /<<<.*>>>/.test(raw) ||
        /\/{3,}|-{3,}|_{3,}/.test(raw)
    );
}

/**
 * Limpia decoraciones visuales (flechas, barras, estrellas y emojis de borde) para mostrar el nombre real del rol.
 */
function cleanRoleDisplayName(roleName) {
    let cleaned = String(roleName || "").trim();
    const edgeStrip = /^[\s\p{Extended_Pictographic}\uFE0F\u200D«»‹›<>═━─—•·*|~_\/\\\[\](){}☆★\-+=]+|[\s\p{Extended_Pictographic}\uFE0F\u200D«»‹›<>═━─—•·*|~_\/\\\[\](){}☆★\-+=]+$/gu;
    let prev;
    do {
        prev = cleaned;
        cleaned = cleaned.replace(edgeStrip, "").replace(/\s+/g, " ").trim();
    } while (cleaned && cleaned !== prev);
    return cleaned || String(roleName || "").trim();
}

function classifySectionKind(cleanNorm) {
    if (!cleanNorm) return "OTHER";
    if (/\b(policia\s*nacional|cupula\s*policia)\b/.test(cleanNorm)) return "EXTERNAL_FACTION";
    if (/\b(division(es)?|unidades\s*(especiales|tacticas|ejc)?)\b/.test(cleanNorm)) return "DIVISIONS_MASTER";
    if (/\b(cursos?|capacitacion(es)?|entrenamiento|especialidades)\b/.test(cleanNorm)) return "COURSES";
    if (/\b(advertencias?|sancion(es)?|disciplina|multas?)\b/.test(cleanNorm)) return "SANCTIONS";
    if (/\b(medallas?|condecoraciones?|distinciones?|premios?|honores?)\b/.test(cleanNorm)) {
        return "MEDALS";
    }
    if (/\b(rrhh|recursos\s*humanos|asuntos\s*internos|estado\s*mayor|direccion\s*general|administrativo)\b/.test(cleanNorm)) {
        return "AREA";
    }
    if (/\b(general(es)?|cupula(\s+general)?|ayudante\s*cupula|soldados?|sub\s*oficiales|oficiales(\s+superiores|\s+generales|\s+subalternos)?|tropa|academia(\s+militar)?|alto\s*mando|rangos?|escalafon)\b/.test(cleanNorm)) {
        return "RANKS";
    }
    if (/\b(logros?|bots?|staff|admin(istracion)?|moderacion|soporte|pings?|notificaciones?|verificacion|estado|ausencias?|vetos?|ejercito\s*nacional)\b/.test(cleanNorm)) {
        return "SYSTEM";
    }
    return "UNKNOWN";
}

function getSortedRoles(collectionOrMap) {
    if (!collectionOrMap) return [];
    const arr = Array.isArray(collectionOrMap)
        ? collectionOrMap
        : Array.from(collectionOrMap.values ? collectionOrMap.values() : []);
    return arr
        .filter(r => r && r.name && r.name !== "@everyone" && !r.managed)
        .sort((a, b) => (Number(b.position || 0) - Number(a.position || 0)) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Parsea la jerarquía completa de roles del servidor en orden descendente de posición:
 * separador -> división -> rango de división, además de cursos, áreas, medallas, facciones aliadas y rangos generales.
 */
function parseGuildRoleStructure(guild, fallbackMemberRoles = null) {
    const guildRoles = guild?.roles?.cache?.size > 1
        ? getSortedRoles(guild.roles.cache)
        : getSortedRoles(fallbackMemberRoles);

    const divisions = [];
    const areas = [];
    const courses = [];
    const medals = [];
    const externalFactions = [];
    const excludedFromMainRankIds = new Set();

    let inDivisionsBlock = false;
    let currentDivision = null;
    let currentSection = null; // { kind, name, separatorRole, roles }

    for (const role of guildRoles) {
        if (guild && role.id === guild.id) continue;

        const sep = isSeparatorRole(role.name);
        const cleanName = cleanRoleDisplayName(role.name);
        const cleanNorm = normalizeText(cleanName);

        if (sep) {
            const kind = classifySectionKind(cleanNorm);

            if (kind === "DIVISIONS_MASTER") {
                inDivisionsBlock = true;
                currentDivision = null;
                currentSection = { kind, name: cleanName, separatorRole: role, roles: [] };
                excludedFromMainRankIds.add(role.id);
                continue;
            }

            if (inDivisionsBlock) {
                if (
                    kind === "COURSES" ||
                    kind === "MEDALS" ||
                    kind === "SANCTIONS" ||
                    kind === "RANKS" ||
                    kind === "SYSTEM" ||
                    kind === "AREA" ||
                    kind === "EXTERNAL_FACTION"
                ) {
                    inDivisionsBlock = false;
                    currentDivision = null;
                } else {
                    // Separador de una división dentro del bloque de Divisiones (ej: «═══• CITEC •═══»)
                    currentDivision = {
                        name: cleanName,
                        separatorRole: role,
                        rankRoles: []
                    };
                    divisions.push(currentDivision);
                    excludedFromMainRankIds.add(role.id);
                    continue;
                }
            }

            currentSection = { kind, name: cleanName, separatorRole: role, roles: [] };
            if (
                kind === "COURSES" ||
                kind === "MEDALS" ||
                kind === "SANCTIONS" ||
                kind === "SYSTEM" ||
                kind === "AREA" ||
                kind === "EXTERNAL_FACTION"
            ) {
                excludedFromMainRankIds.add(role.id);
                if (kind === "AREA") {
                    areas.push({ name: cleanName, separatorRole: role, rankRoles: [] });
                } else if (kind === "EXTERNAL_FACTION") {
                    externalFactions.push({ name: cleanName, separatorRole: role, roles: [] });
                }
            }
            continue;
        }

        // Rol normal (no separador): ignorar roles base institucionales (ej: EJERCITO NACIONAL, Verificado) en secciones
        const isBaseInstitutional = /\bejercito\s*nacional\b/.test(cleanNorm) || /^verificad[oa]s?$/.test(cleanNorm);
        if (isBaseInstitutional) {
            inDivisionsBlock = false;
            currentDivision = null;
            currentSection = { kind: "SYSTEM", name: cleanName, separatorRole: null, roles: [] };
            excludedFromMainRankIds.add(role.id);
            continue;
        }

        // Roles de facción policial aliada (no pertenecen al Ejército)
        if (currentSection?.kind === "EXTERNAL_FACTION" || /\bpolicia\s*nacional\b/.test(cleanNorm)) {
            inDivisionsBlock = false;
            currentDivision = null;
            excludedFromMainRankIds.add(role.id);
            let lastExt = externalFactions[externalFactions.length - 1];
            if (!lastExt) {
                lastExt = { name: "Policía Nacional", separatorRole: null, roles: [] };
                externalFactions.push(lastExt);
            }
            lastExt.roles.push(role);
            continue;
        }

        if (inDivisionsBlock) {
            excludedFromMainRankIds.add(role.id);
            if (currentDivision) {
                currentDivision.rankRoles.push(role);
            } else {
                // Caso sin sub-separador: el rol directo debajo de DIVISIONES representa la división
                divisions.push({
                    name: cleanName,
                    separatorRole: role,
                    rankRoles: []
                });
            }
            continue;
        }

        if (currentSection?.kind === "COURSES") {
            excludedFromMainRankIds.add(role.id);
            courses.push(role);
        } else if (currentSection?.kind === "MEDALS") {
            excludedFromMainRankIds.add(role.id);
            medals.push(role);
        } else if (currentSection?.kind === "SANCTIONS" || currentSection?.kind === "SYSTEM") {
            excludedFromMainRankIds.add(role.id);
        } else if (currentSection?.kind === "AREA") {
            excludedFromMainRankIds.add(role.id);
            const lastArea = areas[areas.length - 1];
            if (lastArea) lastArea.rankRoles.push(role);
        }
    }

    return {
        divisions,
        areas,
        courses,
        medals,
        externalFactions,
        excludedFromMainRankIds
    };
}

/**
 * Resuelve automáticamente el rango militar más alto de un miembro según sus roles de Discord.
 */
function resolveMemberRank(member) {
    const fallback = { rank: "Sin rango", code: "☆R☆", level: 0, role: null };
    if (!member || !member.roles?.cache) return fallback;

    const memberRoles = getSortedRoles(member.roles.cache);
    const structure = parseGuildRoleStructure(member.guild, member.roles.cache);

    const eligibleRoles = memberRoles.filter(r =>
        !isSeparatorRole(r.name) && !structure.excludedFromMainRankIds.has(r.id)
    );
    const pool = eligibleRoles.length > 0
        ? eligibleRoles
        : [];

    let bestMatch = null;
    for (const role of pool) {
        const roleNameNorm = normalizeText(cleanRoleDisplayName(role.name));
        for (const entry of RANK_MATCHERS) {
            const regex = new RegExp(`(^|[\\s_\\-\\[\\](){}|/])${escapeRegex(entry.kwNorm)}([\\s_\\-\\[\\](){}|/]|$)`, "i");
            if (regex.test(roleNameNorm) || roleNameNorm === entry.kwNorm) {
                const candidate = {
                    rank: entry.item.name,
                    code: entry.item.code,
                    level: entry.item.level,
                    role
                };
                if (
                    !bestMatch ||
                    candidate.level > bestMatch.level ||
                    (candidate.level === bestMatch.level && Number(role.position || 0) > Number(bestMatch.role?.position || 0))
                ) {
                    bestMatch = candidate;
                }
                break; // Ya coincidió la palabra clave más específica para este rol
            }
        }
    }

    return bestMatch || fallback;
}

/**
 * Resuelve detalladamente la(s) división(es), rango de división, áreas y cursos del miembro
 * respetando el orden jerárquico de Discord: separador -> división -> rango de división.
 */
function resolveMemberDivisionDetails(member, fallback = "Sin división") {
    const empty = {
        division: fallback,
        divisionRank: null,
        divisions: [],
        areas: [],
        courses: [],
        medals: [],
        externalFactions: [],
        matched: false
    };
    if (!member || !member.roles?.cache) return empty;

    const memberRoleIds = new Set(Array.from(member.roles.cache.keys()));
    const structure = parseGuildRoleStructure(member.guild, member.roles.cache);

    // 1. Divisiones detectadas por jerarquía real bajo «DIVISIONES»
    const matchedDivisions = [];
    for (const div of structure.divisions) {
        const matchedRanks = div.rankRoles.filter(r => memberRoleIds.has(r.id));
        const hasDivRole = div.separatorRole ? memberRoleIds.has(div.separatorRole.id) : false;

        if (matchedRanks.length > 0 || hasDivRole) {
            const topRank = matchedRanks[0] ? cleanRoleDisplayName(matchedRanks[0].name) : null;
            matchedDivisions.push({
                name: div.name,
                rank: topRank,
                allRanks: matchedRanks.map(r => cleanRoleDisplayName(r.name)),
                separatorRole: div.separatorRole
            });
        }
    }

    // 2. Respaldo con divisiones conocidas si no hay bloque «DIVISIONES» en el servidor/mock
    if (matchedDivisions.length === 0) {
        const roles = getSortedRoles(member.roles.cache).filter(r => !structure.excludedFromMainRankIds.has(r.id));
        for (const div of KNOWN_DIVISIONS) {
            const foundRole = roles.find(role => {
                const roleNameNorm = normalizeText(cleanRoleDisplayName(role.name));
                return div.keywords.some(kw => {
                    const kwNorm = normalizeText(kw);
                    const regex = new RegExp(`(^|[\\s_\\-\\[\\](){}|/])${escapeRegex(kwNorm)}([\\s_\\-\\[\\](){}|/]|$)`, "i");
                    return regex.test(roleNameNorm) || (kwNorm.length >= 4 && roleNameNorm.includes(kwNorm));
                });
            });
            if (foundRole) {
                matchedDivisions.push({
                    name: div.name,
                    rank: isSeparatorRole(foundRole.name) ? null : cleanRoleDisplayName(foundRole.name),
                    allRanks: [],
                    separatorRole: foundRole
                });
                break;
            }
        }
    }

    // 3. Áreas administrativas (ej: RRHH -> Supervisor | RRHH)
    const matchedAreas = [];
    for (const area of structure.areas) {
        const matchedRanks = area.rankRoles.filter(r => memberRoleIds.has(r.id));
        const hasAreaRole = area.separatorRole ? memberRoleIds.has(area.separatorRole.id) : false;
        if (matchedRanks.length > 0 || hasAreaRole) {
            matchedAreas.push({
                name: area.name,
                rank: matchedRanks[0] ? cleanRoleDisplayName(matchedRanks[0].name) : null,
                allRanks: matchedRanks.map(r => cleanRoleDisplayName(r.name))
            });
        }
    }

    // 4. Cursos completados bajo separador CURSOS
    const matchedCourses = structure.courses
        .filter(r => memberRoleIds.has(r.id))
        .map(r => cleanRoleDisplayName(r.name));

    // 5. Medallas / Condecoraciones bajo separador MEDALLAS
    const matchedMedals = structure.medals
        .filter(r => memberRoleIds.has(r.id))
        .map(r => cleanRoleDisplayName(r.name));

    // 6. Facciones aliadas externas (ej: Policía Nacional / Cupula Policia Nacional)
    const matchedExternal = [];
    for (const ext of structure.externalFactions) {
        const matchedRoles = ext.roles.filter(r => memberRoleIds.has(r.id));
        const hasSep = ext.separatorRole ? memberRoleIds.has(ext.separatorRole.id) : false;
        if (matchedRoles.length > 0 || hasSep) {
            matchedExternal.push({
                name: ext.name,
                role: matchedRoles[0] ? cleanRoleDisplayName(matchedRoles[0].name) : null,
                allRoles: matchedRoles.map(r => cleanRoleDisplayName(r.name))
            });
        }
    }

    const primary = matchedDivisions[0] || null;
    return {
        division: primary ? primary.name : fallback,
        divisionRank: primary ? primary.rank : null,
        divisions: matchedDivisions,
        areas: matchedAreas,
        courses: matchedCourses,
        medals: matchedMedals,
        externalFactions: matchedExternal,
        matched: Boolean(primary)
    };
}

function resolveMemberMedals(member) {
    return resolveMemberDivisionDetails(member).medals;
}

/**
 * Resuelve el nombre de la división táctica de un miembro según sus roles de Discord.
 */
function resolveMemberDivision(member, fallback = "Sin división") {
    return resolveMemberDivisionDetails(member, fallback).division;
}

function buildNickname(plate, displayName, rankCode) {
    const platePart = `[${plate}]`;
    const code = rankCode || "☆R☆";
    const extra = ` ${code}`;
    let name = String(displayName || "Soldado").replace(/\s+/g, " ").trim();
    const reserved = platePart.length + 1 + extra.length;
    const maxName = Math.max(1, 32 - reserved);
    if (name.length > maxName) name = name.slice(0, maxName).trim();
    return `${platePart} ${name}${extra}`.slice(0, 32);
}

module.exports = {
    RANK_HIERARCHY,
    RANK_CODES,
    KNOWN_DIVISIONS,
    rankCodeFor,
    isSeparatorRole,
    cleanRoleDisplayName,
    classifySectionKind,
    parseGuildRoleStructure,
    resolveMemberRank,
    resolveMemberDivisionDetails,
    resolveMemberDivision,
    resolveMemberMedals,
    buildNickname
};
