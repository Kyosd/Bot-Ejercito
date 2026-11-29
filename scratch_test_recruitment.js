// scratch/test_recruitment_system.js
"use strict";

const assert = require("assert");
const Database = require("./core/database");
const Loader = require("./core/loader");
const permissionManager = require("./core/permissions/permissionManager");
const recruitmentService = require("./modules/recruitment/services/recruitmentService");
const appointmentService = require("./modules/recruitment/services/appointmentService");
const formService = require("./modules/recruitment/services/formService");

async function runTests() {
    console.log("=== INICIANDO BATERÍA DE PRUEBAS DEL SISTEMA DE RECLUTAMIENTO ===");

    // 1. Inicializar base de datos
    const db = new Database();
    await db.init();
    console.log("✅ [1/10] Base de datos inicializada y tablas verificadas.");

    // Verificar existencia de tablas en SQLite
    const tables = await db.all("SELECT name FROM sqlite_master WHERE type='table'");
    const tableNames = tables.map(t => t.name);
    assert(tableNames.includes("recruitment_processes"), "Debe existir tabla recruitment_processes");
    assert(tableNames.includes("recruitment_phase_submissions"), "Debe existir tabla recruitment_phase_submissions");
    assert(tableNames.includes("recruitment_appointments"), "Debe existir tabla recruitment_appointments");
    assert(tableNames.includes("recruitment_appointment_logs"), "Debe existir tabla recruitment_appointment_logs");
    console.log("✅ [2/10] Tablas de reclutamiento confirmadas en la base de datos.");

    // Limpiar datos de prueba anteriores
    await db.run("DELETE FROM recruitment_appointment_logs WHERE performed_by LIKE 'test_%'");
    await db.run("DELETE FROM recruitment_appointments WHERE applicant_id LIKE 'test_%'");
    await db.run("DELETE FROM recruitment_phase_submissions WHERE applicant_id LIKE 'test_%'");
    await db.run("DELETE FROM recruitment_processes WHERE applicant_id LIKE 'test_%'");

    // 2. Mock del Bot y Loader
    const sentMessages = {
        ticket: [],
        appointmentsChannel: []
    };

    const mockTicketChannel = {
        id: "channel_ticket_1001",
        name: "ticket-juanperez-001",
        isTextBased: () => true,
        send: async (payload) => {
            const msg = {
                id: "msg_ticket_" + (sentMessages.ticket.length + 1),
                channel: { id: "channel_ticket_1001" },
                ...payload
            };
            sentMessages.ticket.push(msg);
            return msg;
        }
    };

    const mockApptChannel = {
        id: "channel_gestion_citas_999",
        name: "gestion-de-citas",
        isTextBased: () => true,
        send: async (payload) => {
            const msg = {
                id: "msg_appt_" + (sentMessages.appointmentsChannel.length + 1),
                channel: { id: "channel_gestion_citas_999" },
                embeds: payload.embeds,
                components: payload.components,
                edit: async (newPayload) => {
                    msg.embeds = newPayload.embeds;
                    msg.components = newPayload.components;
                    return msg;
                }
            };
            sentMessages.appointmentsChannel.push(msg);
            return msg;
        },
        messages: {
            fetch: async (id) => sentMessages.appointmentsChannel.find(m => m.id === id) || null
        }
    };

    const mockGuild = {
        id: "guild_army_01",
        channels: {
            cache: new Map([
                ["channel_ticket_1001", mockTicketChannel],
                ["channel_gestion_citas_999", mockApptChannel]
            ]),
            fetch: async (id) => {
                if (id === "channel_ticket_1001") return mockTicketChannel;
                if (id === "channel_gestion_citas_999") return mockApptChannel;
                return [mockTicketChannel, mockApptChannel];
            }
        }
    };

    const mockBot = {
        db,
        client: {
            guilds: {
                cache: new Map([["guild_army_01", mockGuild]])
            },
            channels: {
                cache: new Map([
                    ["channel_ticket_1001", mockTicketChannel],
                    ["channel_gestion_citas_999", mockApptChannel]
                ]),
                fetch: async (id) => {
                    if (id === "channel_ticket_1001") return mockTicketChannel;
                    if (id === "channel_gestion_citas_999") return mockApptChannel;
                    return null;
                }
            },
            users: {
                fetch: async (id) => ({
                    id,
                    username: "Aspirante_" + id,
                    tag: "Aspirante_" + id + "#0001"
                })
            },
            commands: new Map(),
            isReady: () => false,
            on: () => {}
        }
    };

    // Inicializar permisos
    await permissionManager.init(mockBot);
    mockBot.permissions = permissionManager;

    // Verificar registro del módulo en Loader
    Loader.registerModules(mockBot);
    assert(mockBot.modules.recruitment, "El módulo recruitment debe estar registrado en bot.modules");
    assert(mockBot.client.commands.has("reclutamiento"), "El comando /reclutamiento debe estar registrado");
    assert(mockBot.client.commands.has("cita"), "El comando /cita debe estar registrado");
    console.log("✅ [3/10] Loader registra correctamente el módulo recruitment y sus comandos /reclutamiento y /cita.");

    // 3. Probar inicio de proceso (/reclutamiento iniciar)
    const testApplicant = { id: "test_aspirante_01", username: "JuanPerez", tag: "JuanPerez#1234" };
    const testActor = { id: "test_staff_01", displayName: "Capitán Martínez" };

    const process = await recruitmentService.startRecruitment(mockBot, mockTicketChannel, testApplicant, testActor);
    assert.strictEqual(process.status, "FASE_1_PENDIENTE", "Estado inicial debe ser FASE_1_PENDIENTE");
    assert.strictEqual(process.current_phase, 1, "Fase actual inicial debe ser 1");
    assert(sentMessages.ticket.length >= 1, "Debe enviar embed de bienvenida con botón en el ticket");
    console.log("✅ [4/10] Inicio de proceso de reclutamiento exitoso (Fase 1 activada).");

    // Verificar que no se permita proceso duplicado
    let duplicateError = null;
    try {
        await recruitmentService.startRecruitment(mockBot, mockTicketChannel, testApplicant, testActor);
    } catch (err) {
        duplicateError = err;
    }
    assert(duplicateError, "Debe rechazar la creación de un proceso duplicado");
    console.log("✅ [5/10] Validación de proceso único por aspirante comprobada.");

    // 4. Completar formulario de Fase 1
    const phase1Answers = [
        { field_id: "field_name_age", label: "Nombre y Edad", value: "Juan Pérez (22 años)" },
        { field_id: "field_experience", label: "Experiencia", value: "2 años en guardia civil" },
        { field_id: "field_schedule", label: "Horario", value: "Tardes de 18:00 a 22:00" },
        { field_id: "field_motivation", label: "Motivación", value: "Servir al Ejército Nacional" },
        { field_id: "field_commitment", label: "Compromiso", value: "Sí" }
    ];

    const sub1 = await recruitmentService.submitPhaseForm(mockBot, process.id, 1, phase1Answers, testApplicant);
    assert.strictEqual(sub1.phase, 1, "Submission debe registrar fase 1");
    assert.strictEqual(sub1.status, "PENDIENTE_ASIGNACION", "Estado de solicitud debe ser PENDIENTE_ASIGNACION");
    assert(sentMessages.appointmentsChannel.length === 1, "Debe publicar exactamente 1 embed individual en gestion-de-citas");

    const updatedProcess1 = await recruitmentService.getProcessById(db, process.id);
    assert.strictEqual(updatedProcess1.status, "FASE_1_COMPLETADA", "Estado del proceso debe pasar a FASE_1_COMPLETADA");
    console.log("✅ [6/10] Entrega de formulario Fase 1 y publicación individual en gestion-de-citas completada.");

    // 5. Gestión de citas: Asignar, Aplazar y Cancelar
    const instructorActor = { id: "test_instructor_01", displayName: "Sgto. Gómez", user: { username: "sgto_gomez" } };
    
    // A) Asignar cita
    const appt = await appointmentService.assignAppointment(mockBot, sub1.id, {
        date: "20/12/2026",
        time: "19:00 UTC",
        instructorName: "Sgto. Gómez",
        location: "Base Militar - Polígono #2",
        observations: "Llevar uniforme de campaña"
    }, instructorActor);

    assert.strictEqual(appt.status, "CITA_ASIGNADA");
    const subAfterAssign = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [sub1.id]);
    assert.strictEqual(subAfterAssign.status, "CITA_ASIGNADA");
    
    // B) Aplazar cita
    await appointmentService.postponeAppointment(mockBot, sub1.id, {
        newDate: "22/12/2026",
        newTime: "20:30 UTC",
        reason: "Maniobras tácticas no programadas",
        observations: "Mismo lugar"
    }, instructorActor);

    const subAfterPostpone = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [sub1.id]);
    assert.strictEqual(subAfterPostpone.status, "CITA_APLAZADA");

    const logsPostpone = await db.all("SELECT * FROM recruitment_appointment_logs WHERE submission_id = ?", [sub1.id]);
    assert(logsPostpone.length >= 2, "Debe contener logs de asignación y aplazamiento");
    assert.strictEqual(logsPostpone[1].action, "POSTPONED");
    assert.strictEqual(logsPostpone[1].reason, "Maniobras tácticas no programadas");

    // C) Cancelar cita
    await appointmentService.cancelAppointment(mockBot, sub1.id, {
        reason: "Inclemencias meteorológicas severas"
    }, instructorActor);

    const subAfterCancel = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [sub1.id]);
    assert.strictEqual(subAfterCancel.status, "CITA_CANCELADA");
    const apptAfterCancel = await db.get("SELECT * FROM recruitment_appointments WHERE id = ?", [appt.id]);
    assert.strictEqual(apptAfterCancel.status, "CITA_CANCELADA");

    // D) Reasignar cita tras cancelación (sin duplicar solicitud)
    const reAppt = await appointmentService.assignAppointment(mockBot, sub1.id, {
        date: "25/12/2026",
        time: "18:00 UTC",
        instructorName: "Sgto. Gómez",
        location: "Base Militar - Sala A",
        observations: "Reasignación confirmada"
    }, instructorActor);

    const subAfterReassign = await db.get("SELECT * FROM recruitment_phase_submissions WHERE id = ?", [sub1.id]);
    assert.strictEqual(subAfterReassign.status, "CITA_ASIGNADA");
    console.log("✅ [7/10] Ciclo completo de citas (Asignar -> Aplazar -> Cancelar -> Reasignar) verificado con historial.");

    // 6. Intentar habilitar Fase 3 directamente (debe fallar porque no se ha completado Fase 2)
    let phaseSkipError = null;
    try {
        await recruitmentService.enableNextPhase(mockBot, process.id, 3, testActor);
    } catch (err) {
        phaseSkipError = err;
    }
    assert(phaseSkipError, "No debe permitir saltar fases");

    // Habilitar y completar Fase 2
    await recruitmentService.enableNextPhase(mockBot, process.id, 2, testActor);
    const processFase2 = await recruitmentService.getProcessById(db, process.id);
    assert.strictEqual(processFase2.status, "FASE_2_PENDIENTE");
    assert.strictEqual(processFase2.current_phase, 2);

    const sub2 = await recruitmentService.submitPhaseForm(mockBot, process.id, 2, [
        { field_id: "field_subordination", label: "Cadena de Mando", value: "Respeto absoluto y jerarquía" },
        { field_id: "field_radio_codes", label: "Radio", value: "10-4, 10-20 conocidos" },
        { field_id: "field_tactical_scenario", label: "Táctica", value: "Asumir cobertura y mando de repliegue" },
        { field_id: "field_stress_handling", label: "Estrés", value: "Serenidad y disciplina" },
        { field_id: "field_induction_availability", label: "Disponibilidad", value: "Sí" }
    ], testApplicant);

    assert.strictEqual(sub2.phase, 2);
    assert(sentMessages.appointmentsChannel.length === 2, "Debe haber publicado un segundo embed INDEPENDIENTE para Fase 2");
    console.log("✅ [8/10] Fase 2 completada y segundo embed independiente publicado en gestion-de-citas.");

    // 7. Habilitar y completar Fase 3 (Final)
    await recruitmentService.enableNextPhase(mockBot, process.id, 3, testActor);
    const processFase3 = await recruitmentService.getProcessById(db, process.id);
    assert.strictEqual(processFase3.status, "FASE_3_PENDIENTE");

    const sub3 = await recruitmentService.submitPhaseForm(mockBot, process.id, 3, [
        { field_id: "field_patriotism", label: "Honor", value: "Servir con honor a la patria" },
        { field_id: "field_confidentiality", label: "Reserva", value: "Sí" },
        { field_id: "field_deployment", label: "Despliegues", value: "Total disposición" },
        { field_id: "field_goals", label: "Metas", value: "Llegar a Suboficial de Operaciones" },
        { field_id: "field_oath", label: "Juramento", value: "Acepto someterme a las leyes y código militar del Ejército Nacional" }
    ], testApplicant);

    assert.strictEqual(sub3.phase, 3);
    assert(sentMessages.appointmentsChannel.length === 3, "Debe haber publicado un tercer embed INDEPENDIENTE para Fase 3");

    const processCompleted = await recruitmentService.getProcessById(db, process.id);
    assert.strictEqual(processCompleted.status, "FASES_COMPLETADAS", "Tras completar la Fase 3, el estado debe ser FASES_COMPLETADAS");
    console.log("✅ [9/10] Fase 3 completada. Estado FASES_COMPLETADAS y 3 embeds independientes confirmados.");

    // 8. Dictamen Final y Persistencia
    await recruitmentService.finalizeRecruitment(mockBot, process.id, "APROBADO", "Aspirante con excelente desempeño físico y doctrinal", testActor);
    const processFinal = await recruitmentService.getProcessById(db, process.id);
    assert.strictEqual(processFinal.status, "APROBADO");
    assert.strictEqual(processFinal.closed_by, testActor.id);

    // Verificar persistencia al recargar de DB
    const persistedProcess = await db.get("SELECT * FROM recruitment_processes WHERE id = ?", [process.id]);
    const persistedSubs = await db.all("SELECT * FROM recruitment_phase_submissions WHERE process_id = ?", [process.id]);
    assert.strictEqual(persistedProcess.status, "APROBADO");
    assert.strictEqual(persistedSubs.length, 3, "Deben persistir exactamente 3 entregas de formularios");
    console.log("✅ [10/10] Dictamen final APROBADO registrado y persistencia completa verificada.");

    // 9. Pruebas de Permisos Centralizados
    // A) Aspirante intentando asignar cita (debe ser denegado)
    const canApplicantManage = await permissionManager.canExecute(
        { id: testApplicant.id, roles: { cache: new Map() } },
        "recruitment_appointment_manage"
    );
    assert.strictEqual(canApplicantManage, false, "El aspirante no debe tener permiso de gestionar citas");

    // B) Usuario sin rol staff intentando iniciar reclutamiento (debe ser denegado)
    const canCivilStart = await permissionManager.canExecute(
        { id: "civil_001", roles: { cache: new Map() } },
        "reclutamiento_iniciar"
    );
    assert.strictEqual(canCivilStart, false, "Un civil no debe poder iniciar reclutamiento");

    // C) Instructor asignado explícitamente mediante rol o bypass
    const canGeneralStart = await permissionManager.canExecute(
        { id: "general_001", roles: { cache: new Map([["1398131944872480890", { id: "1398131944872480890" }]]) } },
        "reclutamiento_iniciar"
    );
    assert.strictEqual(canGeneralStart, true, "El Alto Mando debe poder ejecutar reclutamiento");
    console.log("✅ [11/11] Comprobaciones de seguridad y permisos centralizados aprobadas.");

    console.log("\n=======================================================");
    console.log("🎉 TODAS LAS PRUEBAS DEL SISTEMA DE RECLUTAMIENTO PASARON (11/11)");
    console.log("=======================================================");
    process.exit(0);
}

runTests().catch(err => {
    console.error("❌ ERROR EN PRUEBAS:", err);
    process.exit(1);
});
