use omnicanal_desktop_core::admin_dashboard::get_overview as admin_dashboard_overview;
use omnicanal_desktop_core::audit::{
    list as audit_list, record as audit_record, stats as audit_stats, AuditStatsParams,
    ListAuditLogsQuery, RecordAuditLogInput,
};
use omnicanal_desktop_core::auth::{login_local, logout, save_user, AuthUserInput, LoginParams};
use omnicanal_desktop_core::reports::{overview as reports_overview, ReportsOverviewParams};
use omnicanal_desktop_core::tickets::{
    add_comment as ticket_add_comment, agents as ticket_agents, create as ticket_create,
    get_by_id as ticket_get_by_id, list as ticket_list, stats as ticket_stats,
    update as ticket_update, AddTicketCommentParams, CreateTicketParams, GetTicketByIdParams,
    ListTicketsParams, TicketsTenantParams, UpdateTicketParams,
};
use omnicanal_desktop_core::{DesktopEngine, DesktopError};
use serde_json::json;
use std::path::PathBuf;
use uuid::Uuid;

fn temp_db_path() -> PathBuf {
    let mut p = std::env::temp_dir();
    p.push(format!("omni-m8-platform-test-{}.db", Uuid::new_v4()));
    p
}

#[test]
fn m8_reports_audit_admin_dashboard_and_tickets() {
    let db_path = temp_db_path();
    let engine = DesktopEngine::open_at_path(&db_path).expect("open & migrate pos.db");

    // 1. Login admin en eskinboots
    let admin_sess = login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");
    assert_eq!(admin_sess.tenant_id, "eskinboots");

    // 2. Reports overview vacío + con filtros
    let empty_rep = reports_overview(&engine, &ReportsOverviewParams::default())
        .expect("empty reports overview");
    assert_eq!(empty_rep.sales.tickets, 0);
    assert_eq!(empty_rep.sales.total, 0.0);
    assert_eq!(empty_rep.inventory.skus, 0);
    assert!(empty_rep.range.warehouse_id.is_none());

    let filtered_rep = reports_overview(
        &engine,
        &ReportsOverviewParams {
            tenant_id: Some("eskinboots".into()),
            warehouse_id: Some("main".into()),
            from: Some("2026-01-01".into()),
            to: Some("2026-12-31".into()),
            top_limit: Some(5),
        },
    )
    .expect("filtered reports overview");
    assert_eq!(filtered_rep.range.warehouse_id.as_deref(), Some("main"));
    assert_eq!(filtered_rep.range.from.as_deref(), Some("2026-01-01"));
    assert_eq!(filtered_rep.range.to.as_deref(), Some("2026-12-31"));

    // 3. Audit: record (fuerza tenant_id + identidad de sesión), list y stats
    let rec = audit_record(
        &engine,
        &RecordAuditLogInput {
            tenant_id: Some("otro_tenant".into()),
            user_id: Some("spoofed".into()),
            username: Some("spoofed".into()),
            user_role: Some("superadmin".into()),
            action: "TEST_AUDIT_M8".into(),
            module: "tickets".into(),
            severity: Some("WARN".into()),
            entity_type: Some("support_ticket".into()),
            entity_id: Some("tk-1".into()),
            description: "Evento de prueba M8".into(),
            details: Some(json!({ "source": "integration_test" })),
            ip_address: Some("127.0.0.1".into()),
            status: Some("success".into()),
        },
    )
    .expect("audit record");
    assert_eq!(rec.tenant_id, "eskinboots");
    assert_eq!(rec.username, "admin");
    assert_eq!(rec.user_role, "admin");
    assert_eq!(rec.severity, "WARN");

    let listed_audit = audit_list(
        &engine,
        &ListAuditLogsQuery {
            tenant_id: None,
            module: Some("tickets".into()),
            severity: Some("WARN".into()),
            username: Some("admin".into()),
            search: Some("M8".into()),
            start_date: None,
            end_date: None,
            limit: Some(20),
            offset: Some(0),
        },
    )
    .expect("audit list");
    assert!(listed_audit.total >= 1);
    assert!(listed_audit.items.iter().any(|r| r.id == rec.id));

    let a_stats = audit_stats(&engine, &AuditStatsParams { tenant_id: None }).expect("audit stats");
    assert!(a_stats.total_logs >= 2);
    assert!(a_stats.warn_count >= 1);
    assert!(a_stats.recent_24h_count >= 2);

    // 4. Admin dashboard scoping: admin solo ve su empresa (eskinboots)
    let admin_dash = admin_dashboard_overview(&engine).expect("admin dashboard overview");
    assert_eq!(admin_dash.companies.len(), 1);
    assert_eq!(admin_dash.companies[0].tenant_id, "eskinboots");
    assert_eq!(admin_dash.global_summary.total_companies, 1);

    // 5. Tickets: crear usuario cajero para probar scope y permisos de update
    let cashier = save_user(
        &engine,
        &AuthUserInput {
            tenant_id: None,
            id: None,
            username: "cajero_tk".into(),
            display_name: Some("Cajero Tickets".into()),
            role: "cashier".into(),
            password: Some("cajero123".into()),
            is_active: Some(true),
            allowed_modules: None,
            custom_permissions: None,
        },
    )
    .expect("save cashier")
    .expect("cashier row");

    // Cajero crea ticket
    logout(&engine).unwrap();
    login_local(
        &engine,
        &LoginParams {
            username: "cajero_tk".into(),
            password: "cajero123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("cashier login");

    let tk = ticket_create(
        &engine,
        &CreateTicketParams {
            tenant_id: None,
            title: "Falla impresora térmica en caja 1".into(),
            description: Some("No imprime el código de barras".into()),
            ticket_type: "incident".into(),
            priority: Some("high".into()),
            module: Some("pos".into()),
        },
    )
    .expect("create ticket");
    assert!(tk.folio.starts_with("TK-"));
    assert_eq!(tk.status, "open");
    assert_eq!(tk.priority, "high");
    assert_eq!(tk.created_by, cashier.id);

    // Cajero NO puede cambiar prioridad ni asignar (requiere tickets.manage)
    let forbidden_upd = ticket_update(
        &engine,
        &UpdateTicketParams {
            tenant_id: None,
            id: tk.id.clone(),
            status: None,
            priority: Some("critical".into()),
            assigned_to: None,
            resolution: None,
        },
    );
    assert!(matches!(forbidden_upd, Err(DesktopError::Forbidden(_))));

    // Cajero SÍ puede cerrar y reabrir su propio ticket
    let closed_by_cashier = ticket_update(
        &engine,
        &UpdateTicketParams {
            tenant_id: None,
            id: tk.id.clone(),
            status: Some("closed".into()),
            priority: None,
            assigned_to: None,
            resolution: None,
        },
    )
    .expect("cashier close own ticket");
    assert_eq!(closed_by_cashier.status, "closed");

    let reopened = ticket_update(
        &engine,
        &UpdateTicketParams {
            tenant_id: None,
            id: tk.id.clone(),
            status: Some("open".into()),
            priority: None,
            assigned_to: None,
            resolution: None,
        },
    )
    .expect("cashier reopen own ticket");
    assert_eq!(reopened.status, "open");

    // Cajero NO tiene tickets.manage -> stats/agents denegados
    assert!(matches!(
        ticket_stats(&engine, &TicketsTenantParams::default()),
        Err(DesktopError::Forbidden(_))
    ));
    assert!(matches!(
        ticket_agents(&engine, &TicketsTenantParams::default()),
        Err(DesktopError::Forbidden(_))
    ));

    // Admin (tickets.manage) lista, ve detalle, comenta (incl. interno), asigna y consulta stats/agents
    logout(&engine).unwrap();
    login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login 2");

    let all_tk = ticket_list(&engine, &ListTicketsParams::default()).expect("list tickets");
    assert_eq!(all_tk.len(), 1);

    let after_comment = ticket_add_comment(
        &engine,
        &AddTicketCommentParams {
            tenant_id: None,
            id: tk.id.clone(),
            body: "Revisando cable USB".into(),
            is_internal: Some(true),
        },
    )
    .expect("add comment");
    assert_eq!(after_comment.comment_count, 1);

    let agents_list =
        ticket_agents(&engine, &TicketsTenantParams::default()).expect("ticket agents");
    assert!(!agents_list.is_empty());
    let first_agent_id = agents_list[0].id.clone();

    let assigned_tk = ticket_update(
        &engine,
        &UpdateTicketParams {
            tenant_id: None,
            id: tk.id.clone(),
            status: None,
            priority: Some("critical".into()),
            assigned_to: Some(Some(first_agent_id.clone())),
            resolution: Some("Se reinstaló driver Winspool".into()),
        },
    )
    .expect("admin update ticket");
    assert_eq!(
        assigned_tk.assigned_to.as_deref(),
        Some(first_agent_id.as_str())
    );
    assert_eq!(assigned_tk.status, "in_progress");
    assert_eq!(assigned_tk.priority, "critical");

    let detail = ticket_get_by_id(
        &engine,
        &GetTicketByIdParams {
            tenant_id: None,
            id: tk.id.clone(),
        },
    )
    .expect("get ticket by id")
    .expect("ticket detail");
    assert!(detail
        .comments
        .iter()
        .any(|c| c.is_internal && c.body == "Revisando cable USB"));

    let t_stats = ticket_stats(&engine, &TicketsTenantParams::default()).expect("ticket stats");
    assert_eq!(t_stats.total, 1);
    assert_eq!(t_stats.in_progress, 1);
    assert_eq!(t_stats.critical, 1);
    assert_eq!(t_stats.unassigned, 0);

    // 6. Superadmin ve todas las empresas en admin_dashboard
    logout(&engine).unwrap();
    login_local(
        &engine,
        &LoginParams {
            username: "superadmin".into(),
            password: "omnipass321".into(),
            tenant_id: None,
            license_key: None,
        },
    )
    .expect("superadmin login");

    let super_dash = admin_dashboard_overview(&engine).expect("superadmin dashboard overview");
    assert!(super_dash.companies.len() >= 2);
    assert_eq!(
        super_dash.global_summary.total_companies,
        super_dash.companies.len()
    );

    let _ = std::fs::remove_file(&db_path);
}
