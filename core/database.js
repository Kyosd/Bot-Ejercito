// core/database.js
"use strict";

const path = require("path");
const fs = require("fs");

class Database {
    constructor() {
        this.type = "sqlite"; // "postgres" o "sqlite"
        this.client = null;
        this.db = null;
    }

    async init() {
        const databaseUrl = process.env.DATABASE_URL;

        if (databaseUrl) {
            try {
                const { Pool } = require("pg");
                const isSslDisabled = process.env.DATABASE_SSL === "false";

                this.client = new Pool({
                    connectionString: databaseUrl,
                    ssl: isSslDisabled ? false : { rejectUnauthorized: false }
                });

                // Test de conexión
                await this.client.query("SELECT 1;");
                this.type = "postgres";
                console.log("[DATABASE] ✅ Conectado exitosamente a PostgreSQL (Nube/Railway). ¡Persistencia indestructible activa!");
            } catch (err) {
                console.error("[DATABASE] ⚠️ Error conectando a PostgreSQL. Haciendo fallback a SQLite local:", err.message);
                await this._initSqlite();
            }
        } else {
            console.log("[DATABASE] ℹ️ No se detectó DATABASE_URL. Iniciando en modo SQLite local.");
            await this._initSqlite();
        }

        await this._createTables();
    }

    async _initSqlite() {
        const sqlite3 = require("sqlite3");
        const { open } = require("sqlite");

        const folder = path.join(__dirname, "../data");
        const dbFile = path.join(folder, "database.sqlite");

        if (!fs.existsSync(folder)) {
            fs.mkdirSync(folder, { recursive: true });
        }

        this.db = await open({
            filename: dbFile,
            driver: sqlite3.Database
        });

        // Habilitar WAL mode para mayor rendimiento y resistencia a caídas
        await this.db.exec("PRAGMA journal_mode = WAL;");
        this.type = "sqlite";
        console.log("[DATABASE] ✅ Base de datos SQLite local inicializada (WAL mode activo).");
    }

    async _createTables() {
        const isPg = this.type === "postgres";
        const pkAuto = isPg ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
        const intBig = isPg ? "BIGINT" : "INTEGER";

        // 1. SISTEMA DE HORAS
        await this.exec(`
            CREATE TABLE IF NOT EXISTS hours_active (
                user_id TEXT PRIMARY KEY,
                start ${intBig} NOT NULL,
                paused_at ${intBig} DEFAULT NULL,
                total_paused INTEGER DEFAULT 0
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS hours_sessions (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                start ${intBig} NOT NULL,
                "end" ${intBig} NOT NULL,
                duration INTEGER NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS hours_blocked (
                user_id TEXT PRIMARY KEY,
                reason TEXT DEFAULT 'Bloqueado por Alto Mando',
                blocked_by TEXT DEFAULT NULL,
                blocked_at ${intBig} DEFAULT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS hours_meta (
                key TEXT PRIMARY KEY,
                value TEXT
            );
        `);

        // 2. SISTEMA DE SANCIONES
        await this.exec(`
            CREATE TABLE IF NOT EXISTS sanctions (
                id ${pkAuto},
                soldier_id TEXT NOT NULL,
                soldier_tag TEXT NOT NULL,
                reason TEXT NOT NULL,
                evidence TEXT,
                warning_number INTEGER NOT NULL,
                issued_by TEXT NOT NULL,
                issued_by_tag TEXT NOT NULL,
                timestamp ${intBig} NOT NULL,
                status TEXT DEFAULT 'ACTIVE',
                sanction_type TEXT DEFAULT 'WARNING',
                observations TEXT DEFAULT NULL,
                revoked_by TEXT DEFAULT NULL,
                revoked_at ${intBig} DEFAULT NULL,
                revoke_reason TEXT DEFAULT NULL
            );
        `);

        const sanctionAlters = [
            "ALTER TABLE sanctions ADD COLUMN sanction_type TEXT DEFAULT 'WARNING'",
            "ALTER TABLE sanctions ADD COLUMN observations TEXT DEFAULT NULL",
            `ALTER TABLE sanctions ADD COLUMN revoked_by TEXT DEFAULT NULL`,
            `ALTER TABLE sanctions ADD COLUMN revoked_at ${intBig} DEFAULT NULL`,
            "ALTER TABLE sanctions ADD COLUMN revoke_reason TEXT DEFAULT NULL",
            "ALTER TABLE sanctions ADD COLUMN fine_percentage INTEGER DEFAULT 0",
            `ALTER TABLE sanctions ADD COLUMN observation_until ${intBig} DEFAULT NULL`,
            "ALTER TABLE sanctions ADD COLUMN demotion_ranks INTEGER DEFAULT 0",
            "ALTER TABLE sanctions ADD COLUMN cupula_case INTEGER DEFAULT 0"
        ];
        for (const sql of sanctionAlters) {
            try { await this.exec(sql); } catch (_) {}
        }

        await this.exec(`
            CREATE TABLE IF NOT EXISTS soldier_warnings (
                soldier_id TEXT PRIMARY KEY,
                soldier_tag TEXT NOT NULL,
                warnings INTEGER NOT NULL,
                last_update ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS sanction_logs (
                log_id ${pkAuto},
                action TEXT NOT NULL,
                general_id TEXT NOT NULL,
                target_soldier_id TEXT,
                detail TEXT,
                timestamp ${intBig} NOT NULL
            );
        `);

        // 3. EXPEDIENTES MILITARES
        await this.exec(`
            CREATE TABLE IF NOT EXISTS soldier_profiles (
                user_id TEXT PRIMARY KEY,
                rank TEXT DEFAULT 'Recluta',
                division TEXT DEFAULT 'Infantería',
                joined_at ${intBig} DEFAULT NULL,
                medals TEXT DEFAULT '[]',
                notes TEXT DEFAULT ''
            );
        `);

        // 4. CONVOCATORIAS TÁCTICAS
        await this.exec(`
            CREATE TABLE IF NOT EXISTS convocations (
                id ${pkAuto},
                message_id TEXT UNIQUE NOT NULL,
                channel_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                date_text TEXT NOT NULL,
                created_by TEXT NOT NULL,
                created_at ${intBig} NOT NULL,
                status TEXT DEFAULT 'OPEN'
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS convocation_attendees (
                id ${pkAuto},
                convocation_id INTEGER NOT NULL,
                user_id TEXT NOT NULL,
                user_tag TEXT NOT NULL,
                status TEXT NOT NULL,
                updated_at ${intBig} NOT NULL,
                UNIQUE (convocation_id, user_id)
            );
        `);

        // 5. SISTEMA DE TICKETS
        await this.exec(`
            CREATE TABLE IF NOT EXISTS tickets (
                id ${pkAuto},
                channel_id TEXT UNIQUE NOT NULL,
                user_id TEXT NOT NULL,
                category TEXT NOT NULL,
                claimed_by TEXT DEFAULT NULL,
                status TEXT DEFAULT 'OPEN',
                created_at ${intBig} NOT NULL,
                closed_at ${intBig} DEFAULT NULL,
                closed_by TEXT DEFAULT NULL
            );
        `);

        // 5.1 NUEVAS TABLAS DE PANELES DINÁMICOS INSTITUCIONALES (V2)
        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_panels (
                id ${pkAuto},
                custom_id TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                channel_id TEXT DEFAULT NULL,
                message_id TEXT DEFAULT NULL,
                default_category_id TEXT DEFAULT NULL,
                embed_title TEXT DEFAULT 'Atención Institucional',
                embed_description TEXT DEFAULT 'Selecciona una opción del menú desplegable para abrir un ticket.',
                embed_color TEXT DEFAULT '#2d5a27',
                embed_image TEXT DEFAULT NULL,
                embed_thumbnail TEXT DEFAULT NULL,
                embed_footer TEXT DEFAULT 'Sistema Institucional de Atención',
                default_roles TEXT DEFAULT '[]',
                status TEXT DEFAULT 'ACTIVE',
                created_by TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_options (
                id ${pkAuto},
                panel_id INTEGER NOT NULL,
                custom_id TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                emoji TEXT DEFAULT '🎫',
                prefix TEXT DEFAULT 'ticket-',
                discord_category_id TEXT DEFAULT NULL,
                roles TEXT DEFAULT '[]',
                welcome_message TEXT DEFAULT '',
                ticket_limit INTEGER DEFAULT 1,
                status TEXT DEFAULT 'ACTIVE',
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL,
                UNIQUE (panel_id, custom_id)
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_forms (
                id ${pkAuto},
                option_id INTEGER UNIQUE NOT NULL,
                title TEXT DEFAULT 'Formulario de Atención',
                description TEXT DEFAULT '',
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_form_fields (
                id ${pkAuto},
                form_id INTEGER NOT NULL,
                custom_id TEXT NOT NULL,
                label TEXT NOT NULL,
                description TEXT DEFAULT '',
                field_type TEXT DEFAULT 'SHORT',
                placeholder TEXT DEFAULT '',
                required INTEGER DEFAULT 1,
                min_length INTEGER DEFAULT NULL,
                max_length INTEGER DEFAULT NULL,
                field_order INTEGER DEFAULT 0,
                UNIQUE (form_id, custom_id)
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_responses (
                id ${pkAuto},
                ticket_id INTEGER NOT NULL,
                field_id INTEGER DEFAULT NULL,
                field_label TEXT NOT NULL,
                response_value TEXT NOT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        // Migración suave sobre tabla tickets
        try { await this.exec("ALTER TABLE tickets ADD COLUMN panel_id INTEGER DEFAULT NULL;"); } catch (_) {}
        try { await this.exec("ALTER TABLE tickets ADD COLUMN option_id INTEGER DEFAULT NULL;"); } catch (_) {}
        try { await this.exec("ALTER TABLE tickets ADD COLUMN option_name TEXT DEFAULT NULL;"); } catch (_) {}

        // 6. SECCIONES Y PANELES DE TICKETS PERSONALIZADOS
        await this.exec(`
            CREATE TABLE IF NOT EXISTS ticket_sections (
                id ${pkAuto},
                name TEXT NOT NULL,
                category_name TEXT DEFAULT NULL,
                panel_channel_id TEXT NOT NULL,
                panel_message_id TEXT DEFAULT NULL,
                discord_category_id TEXT DEFAULT NULL,
                role_id TEXT DEFAULT NULL,
                button_label TEXT DEFAULT 'Abrir Ticket',
                button_emoji TEXT DEFAULT '📩',
                embed_title TEXT NOT NULL,
                embed_description TEXT NOT NULL,
                embed_color TEXT DEFAULT '#2d5a27',
                embed_image TEXT DEFAULT NULL,
                embed_thumbnail TEXT DEFAULT NULL,
                created_by TEXT NOT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        try {
            await this.exec("ALTER TABLE ticket_sections ADD COLUMN category_name TEXT DEFAULT NULL;");
        } catch (_) {}

        try { await this.exec("ALTER TABLE verification_requests ADD COLUMN rejection_reason TEXT DEFAULT NULL"); } catch (_) {}

        const profileAlters = [
            "ALTER TABLE soldier_profiles ADD COLUMN display_name TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN plate TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN rank_code TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN verified_at " + intBig + " DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN verified_by TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN institutional_status TEXT DEFAULT 'ACTIVE'",
            "ALTER TABLE soldier_profiles ADD COLUMN discharged_at " + intBig + " DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN discharged_by TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN discharge_reason TEXT DEFAULT NULL",
            "ALTER TABLE soldier_profiles ADD COLUMN discharge_type TEXT DEFAULT NULL"
        ];
        for (const sql of profileAlters) {
            try { await this.exec(sql); } catch (_) {}
        }

        await this.exec(`
            CREATE TABLE IF NOT EXISTS verification_requests (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                display_name TEXT NOT NULL,
                channel_id TEXT NOT NULL,
                message_id TEXT NOT NULL,
                status TEXT DEFAULT 'PENDING',
                created_at ${intBig} NOT NULL,
                reviewed_by TEXT DEFAULT NULL,
                reviewed_at ${intBig} DEFAULT NULL,
                rejection_reason TEXT DEFAULT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS arrests (
                id ${pkAuto},
                soldier_id TEXT NOT NULL,
                soldier_tag TEXT NOT NULL,
                civilian_name TEXT NOT NULL,
                infraction_code INTEGER NOT NULL,
                infraction_label TEXT NOT NULL,
                evidence TEXT,
                notes TEXT,
                issued_by TEXT NOT NULL,
                issued_by_tag TEXT NOT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        try {
            await this.exec("ALTER TABLE arrests ADD COLUMN civilian_name TEXT DEFAULT 'Civil no identificado';");
        } catch (_) {}

        await this.exec(`
            CREATE TABLE IF NOT EXISTS supplies (
                id ${pkAuto},
                soldier_id TEXT NOT NULL,
                soldier_tag TEXT NOT NULL,
                supply_type TEXT NOT NULL,
                amount INTEGER NOT NULL,
                evidence TEXT,
                notes TEXT,
                logged_by TEXT NOT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        // 7. SISTEMA DE AUSENCIAS / INACTIVIDADES
        await this.exec(`
            CREATE TABLE IF NOT EXISTS absences (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                user_tag TEXT NOT NULL,
                user_name TEXT NOT NULL,
                reason TEXT NOT NULL,
                duration TEXT NOT NULL,
                start_date ${intBig} NOT NULL,
                end_date ${intBig} DEFAULT NULL,
                status TEXT DEFAULT 'ACTIVE',
                created_at ${intBig} NOT NULL,
                ended_at ${intBig} DEFAULT NULL
            );
        `);

        // 8. HILOS PERSONALES DE ABASTECIMIENTO (FASE 3)
        await this.exec(`
            CREATE TABLE IF NOT EXISTS supply_threads (
                id ${pkAuto},
                user_id TEXT UNIQUE NOT NULL,
                channel_id TEXT NOT NULL,
                thread_id TEXT NOT NULL,
                mode TEXT DEFAULT 'thread',
                status TEXT DEFAULT 'ACTIVE',
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        // 9. BAJAS, VETOS Y AUDITORÍA DE PERSONAL (FASES 2, 4 y 6)
        await this.exec(`
            CREATE TABLE IF NOT EXISTS institutional_discharges (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                user_tag TEXT NOT NULL,
                display_name TEXT DEFAULT NULL,
                plate TEXT DEFAULT NULL,
                rank TEXT DEFAULT NULL,
                division TEXT DEFAULT NULL,
                discharge_type TEXT NOT NULL,
                reason TEXT NOT NULL,
                issued_by TEXT NOT NULL,
                issued_by_tag TEXT NOT NULL,
                removed_roles TEXT DEFAULT '[]',
                created_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS institutional_vetoes (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                user_tag TEXT NOT NULL,
                veto_type TEXT NOT NULL,
                reason TEXT NOT NULL,
                start_date ${intBig} NOT NULL,
                end_date ${intBig} DEFAULT NULL,
                issued_by TEXT NOT NULL,
                issued_by_tag TEXT NOT NULL,
                status TEXT DEFAULT 'ACTIVE',
                lifted_by TEXT DEFAULT NULL,
                lifted_at ${intBig} DEFAULT NULL,
                lift_reason TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS personnel_audit_logs (
                id ${pkAuto},
                action TEXT NOT NULL,
                actor_id TEXT NOT NULL,
                actor_tag TEXT NOT NULL,
                target_user_id TEXT NOT NULL,
                detail TEXT NOT NULL,
                metadata TEXT DEFAULT '{}',
                created_at ${intBig} NOT NULL
            );
        `);

                // 10. SISTEMA DE RECLUTAMIENTO, FORMULARIOS Y GESTI?N DE CITAS
        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_processes (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                ticket_id TEXT NOT NULL,
                status TEXT DEFAULT 'PENDIENTE_DE_INICIO',
                current_phase INTEGER DEFAULT 1,
                started_by TEXT DEFAULT NULL,
                started_at ${intBig} DEFAULT NULL,
                completed_at ${intBig} DEFAULT NULL,
                final_decision TEXT DEFAULT NULL,
                final_decision_by TEXT DEFAULT NULL,
                final_decision_at ${intBig} DEFAULT NULL,
                final_notes TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_stages (
                id ${pkAuto},
                process_id INTEGER NOT NULL,
                phase INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'PENDIENTE',
                form_responses TEXT DEFAULT '[]',
                submitted_at ${intBig} DEFAULT NULL,
                citas_channel_id TEXT DEFAULT NULL,
                citas_message_id TEXT DEFAULT NULL,
                appointment_id INTEGER DEFAULT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL,
                UNIQUE (process_id, phase)
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_appointments (
                id ${pkAuto},
                stage_id INTEGER NOT NULL,
                process_id INTEGER NOT NULL,
                user_id TEXT NOT NULL,
                phase INTEGER NOT NULL,
                date_text TEXT NOT NULL,
                time_text TEXT NOT NULL,
                instructor_id TEXT NOT NULL,
                instructor_name TEXT NOT NULL,
                location TEXT NOT NULL,
                notes TEXT DEFAULT NULL,
                status TEXT DEFAULT 'CITA_ASIGNADA',
                created_by TEXT NOT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_appointment_history (
                id ${pkAuto},
                appointment_id INTEGER NOT NULL,
                action TEXT NOT NULL,
                actor_id TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                previous_date TEXT DEFAULT NULL,
                previous_time TEXT DEFAULT NULL,
                new_date TEXT DEFAULT NULL,
                new_time TEXT DEFAULT NULL,
                reason TEXT DEFAULT NULL,
                notes TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

                // 11. SISTEMA CENTRALIZADO DE PERMISOS Y AUDITORÍA
        await this.exec(`
            CREATE TABLE IF NOT EXISTS permissions_config (
                id ${pkAuto},
                feature_key TEXT UNIQUE NOT NULL,
                module_name TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                category TEXT NOT NULL,
                allowed_roles TEXT DEFAULT '[]',
                allowed_users TEXT DEFAULT '[]',
                require_institutional_role INTEGER DEFAULT 0,
                enabled INTEGER DEFAULT 1,
                updated_by TEXT DEFAULT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS permissions_audit_logs (
                id ${pkAuto},
                feature_key TEXT NOT NULL,
                module_name TEXT NOT NULL,
                action TEXT NOT NULL,
                actor_id TEXT NOT NULL,
                actor_tag TEXT NOT NULL,
                old_config TEXT NOT NULL,
                new_config TEXT NOT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        // 13. MÓDULO DE RECLUTAMIENTO, FORMULARIOS Y GESTIÓN DE CITAS
        // Sincronizar esquemas (si existían tablas antiguas vacías, actualizar estructura)
        try {
            const procCols = await this.all("PRAGMA table_info(recruitment_processes);");
            if (procCols && procCols.length > 0 && !procCols.some(c => c.name === "applicant_id")) {
                const count = await this.get("SELECT COUNT(*) as cnt FROM recruitment_processes;");
                if (!count || count.cnt === 0) {
                    await this.exec("DROP TABLE IF EXISTS recruitment_appointments;");
                    await this.exec("DROP TABLE IF EXISTS recruitment_phase_submissions;");
                    await this.exec("DROP TABLE IF EXISTS recruitment_processes;");
                }
            }
        } catch (_) {}

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_processes (
                id ${pkAuto},
                ticket_id INTEGER NOT NULL,
                channel_id TEXT NOT NULL,
                applicant_id TEXT NOT NULL,
                applicant_tag TEXT NOT NULL,
                status TEXT DEFAULT 'PENDIENTE_INICIO',
                current_phase INTEGER DEFAULT 0,
                created_by TEXT NOT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL,
                closed_at ${intBig} DEFAULT NULL,
                closed_by TEXT DEFAULT NULL,
                close_reason TEXT DEFAULT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_phase_submissions (
                id ${pkAuto},
                process_id INTEGER NOT NULL,
                applicant_id TEXT NOT NULL,
                phase INTEGER NOT NULL,
                answers_json TEXT NOT NULL,
                submitted_at ${intBig} NOT NULL,
                appointment_channel_id TEXT DEFAULT NULL,
                appointment_message_id TEXT DEFAULT NULL,
                appointment_id INTEGER DEFAULT NULL,
                status TEXT DEFAULT 'PENDIENTE_ASIGNACION'
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_appointments (
                id ${pkAuto},
                submission_id INTEGER NOT NULL,
                process_id INTEGER NOT NULL,
                applicant_id TEXT NOT NULL,
                phase INTEGER NOT NULL,
                appointment_date TEXT NOT NULL,
                appointment_time TEXT NOT NULL,
                instructor_id TEXT NOT NULL,
                instructor_name TEXT NOT NULL,
                location TEXT NOT NULL,
                observations TEXT DEFAULT NULL,
                status TEXT DEFAULT 'CITA_ASIGNADA',
                assigned_by TEXT NOT NULL,
                assigned_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        await this.exec(`
            CREATE TABLE IF NOT EXISTS recruitment_appointment_logs (
                id ${pkAuto},
                appointment_id INTEGER NOT NULL,
                submission_id INTEGER NOT NULL,
                action TEXT NOT NULL,
                performed_by TEXT NOT NULL,
                old_date TEXT DEFAULT NULL,
                new_date TEXT DEFAULT NULL,
                old_time TEXT DEFAULT NULL,
                new_time TEXT DEFAULT NULL,
                reason TEXT DEFAULT NULL,
                observations TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL
            );
        `);

        // 14. SISTEMA DE ASCENSOS INSTITUCIONALES POST-CEREMONIA
        await this.exec(`
            CREATE TABLE IF NOT EXISTS promotion_requests (
                id ${pkAuto},
                user_id TEXT NOT NULL,
                user_tag TEXT NOT NULL,
                current_rank TEXT NOT NULL,
                claimed_rank TEXT NOT NULL,
                authorized_by TEXT NOT NULL,
                ceremony_date TEXT NOT NULL,
                evidence TEXT DEFAULT NULL,
                status TEXT DEFAULT 'PENDIENTE',
                dispatch_channel_id TEXT DEFAULT NULL,
                dispatch_message_id TEXT DEFAULT NULL,
                reviewed_by TEXT DEFAULT NULL,
                reviewed_by_tag TEXT DEFAULT NULL,
                reviewed_at ${intBig} DEFAULT NULL,
                new_role_id TEXT DEFAULT NULL,
                removed_role_id TEXT DEFAULT NULL,
                rejection_reason TEXT DEFAULT NULL,
                created_at ${intBig} NOT NULL,
                updated_at ${intBig} NOT NULL
            );
        `);

        console.log("[DATABASE] Esquemas y tablas sincronizadas correctamente.");
    }

    // Adaptador de sintaxis SQL: Convierte '?' en '$1, $2...' para PostgreSQL
    _formatSql(sql) {
        if (this.type !== "postgres") return sql;
        let index = 1;
        return sql.replace(/\?/g, () => `$${index++}`);
    }

    async get(sql, params = []) {
        if (this.type === "postgres") {
            const formatted = this._formatSql(sql);
            const res = await this.client.query(formatted, params);
            return res.rows[0] || null;
        }
        return this.db.get(sql, params);
    }

    async all(sql, params = []) {
        if (this.type === "postgres") {
            const formatted = this._formatSql(sql);
            const res = await this.client.query(formatted, params);
            return res.rows || [];
        }
        return this.db.all(sql, params);
    }

    async run(sql, params = []) {
        if (this.type === "postgres") {
            const formatted = this._formatSql(sql);
            const res = await this.client.query(formatted, params);
            return {
                changes: res.rowCount,
                rowCount: res.rowCount,
                rows: res.rows
            };
        }
        return this.db.run(sql, params);
    }

    async exec(sql) {
        if (this.type === "postgres") {
            return this.client.query(sql);
        }
        return this.db.exec(sql);
    }

    /**
     * Ejecuta múltiples operaciones de base de datos de forma atómica.
     */
    async transaction(callback) {
        if (this.type === "postgres") {
            const client = await this.client.connect();
            const tx = {
                type: "postgres",
                get: async (sql, params = []) => {
                    const res = await client.query(this._formatSql(sql), params);
                    return res.rows[0] || null;
                },
                all: async (sql, params = []) => {
                    const res = await client.query(this._formatSql(sql), params);
                    return res.rows || [];
                },
                run: async (sql, params = []) => {
                    const res = await client.query(this._formatSql(sql), params);
                    return { changes: res.rowCount, rowCount: res.rowCount, rows: res.rows };
                },
                exec: async (sql) => client.query(sql)
            };

            try {
                await client.query("BEGIN");
                const result = await callback(tx);
                await client.query("COMMIT");
                return result;
            } catch (err) {
                await client.query("ROLLBACK").catch(() => null);
                throw err;
            } finally {
                client.release();
            }
        }

        const tx = {
            type: "sqlite",
            get: (sql, params = []) => this.db.get(sql, params),
            all: (sql, params = []) => this.db.all(sql, params),
            run: (sql, params = []) => this.db.run(sql, params),
            exec: (sql) => this.db.exec(sql)
        };

        await this.db.exec("BEGIN IMMEDIATE;");
        try {
            const result = await callback(tx);
            await this.db.exec("COMMIT;");
            return result;
        } catch (err) {
            await this.db.exec("ROLLBACK;").catch(() => null);
            throw err;
        }
    }
}

module.exports = Database;
