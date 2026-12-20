use omnicanal_desktop_core::auth::{
    list_users, login_local, logout, require_permission, LoginParams,
};
use omnicanal_desktop_core::direct_print::{
    print_labels_batch, InlineLabelTemplate, PrintLabelsBatchDirectParams,
};
use omnicanal_desktop_core::licenses::{delete_license, list_licenses, save_license, SaveTenantLicenseInput};
use omnicanal_desktop_core::system::{get_company_config, get_stats, get_tenant_context};
use omnicanal_desktop_core::{DesktopEngine, DesktopError};
use omnicanal_print::LabelProtocol;
use serde_json::{json, Map};
use std::path::PathBuf;
use uuid::Uuid;

fn temp_db_path() -> PathBuf {
    let mut p = std::env::temp_dir();
    p.push(format!("omni-desktop-test-{}.db", Uuid::new_v4()));
    p
}

#[test]
fn desktop_core_auth_acl_licenses_company_config_and_direct_print() {
    let db_path = temp_db_path();
    let engine = DesktopEngine::open_at_path(&db_path).expect("open & migrate pos.db");

    // 1. Pre-login: licenses.list redacta licenseKey y adminUser
    let public_list = list_licenses(&engine).expect("public licenses");
    assert!(!public_list.is_empty());
    assert!(public_list[0].license_key.is_none());
    assert!(public_list[0].admin_user.is_none());

    // 2. Login admin por defecto (compatibilidad exacta scrypt Node.js)
    let sess = login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");
    assert_eq!(sess.tenant_id, "eskinboots");
    assert_eq!(sess.role, "admin");

    // 3. Admin no tiene `licenses.manage`
    assert!(matches!(
        require_permission(&engine, "licenses.manage"),
        Err(DesktopError::Forbidden(_))
    ));

    // 4. Contexto, stats y company config
    let ctx = get_tenant_context(&engine).expect("tenant context");
    assert_eq!(ctx.tenant_id, "eskinboots");
    assert_eq!(ctx.warehouse_id, "main");
    let stats = get_stats(&engine, None).expect("stats");
    assert_eq!(stats.products, 0);
    let cfg = get_company_config(&engine, None).expect("company config");
    assert!(cfg.allow_half_sizes);

    // 5. DirectPrint preview ZPL con medio punto 25.5 -> 25½
    let mut row = Map::new();
    row.insert("size".into(), json!("25.5"));
    let zpl = print_labels_batch(
        &engine,
        &PrintLabelsBatchDirectParams {
            tenant_id: None,
            template_id: None,
            template: Some(InlineLabelTemplate {
                name: Some("Test".into()),
                width_mm: 50.0,
                height_mm: 30.0,
                elements_json: r#"[{"id":"1","type":"text","name":"Talla","x":2,"y":2,"width":20,"height":8,"field":"size"}]"#.into(),
            }),
            rows: vec![row],
            protocol: Some(LabelProtocol::Zpl),
            dpi: Some(203),
            copies: Some(1),
            target: None,
            preview_only: true,
        },
    )
    .expect("zpl preview");
    assert!(zpl.compiled_text.unwrap().contains("25½"));

    // 6. Superadmin puede ver secretos, crear empresa y eliminarla limpiamente
    logout(&engine).unwrap();
    let super_sess = login_local(
        &engine,
        &LoginParams {
            username: "superadmin".into(),
            password: "omnipass321".into(),
            tenant_id: None,
            license_key: None,
        },
    )
    .expect("superadmin login");
    assert!(super_sess.is_super_admin);

    let users = list_users(&engine, Some("eskinboots")).expect("list users");
    assert!(!users.is_empty());

    let saved = save_license(
        &engine,
        &SaveTenantLicenseInput {
            tenant_id: None,
            slug: "tauri-test-co".into(),
            name: "Zapatería Tauri Test".into(),
            is_active: Some(true),
            plan: Some("business".into()),
            license_key: Some("OMNI-TAURI-TEST-01".into()),
            license_status: Some("active".into()),
            license_expires_at: None,
            allowed_modules: None,
            max_users: Some(5),
            max_warehouses: Some(2),
            admin_username: Some("admin".into()),
            admin_password: Some("secret123".into()),
            admin_display_name: None,
            admin_allowed_modules: None,
            admin_custom_permissions: None,
        },
    )
    .expect("save license");
    assert_eq!(saved.slug, "tauri-test-co");
    assert!(delete_license(&engine, &saved.id).expect("delete license"));

    let _ = std::fs::remove_file(&db_path);
}

#[tokio::test]
async fn m6_commercial_pos_clearance_shield_transfers_sessions_credit_and_codi() {
    use omnicanal_desktop_core::codi::{
        confirm_sale, create_charge, get_config as codi_get_config, simulate_payment,
        CodiChargeLookupInput, ConfirmCodiSaleInput, CreateCodiChargeInput,
    };
    use omnicanal_desktop_core::customers::{save as customer_save, SaveCustomerParams};
    use omnicanal_desktop_core::inventory::{
        adjust as inv_adjust, list_by_warehouse, AdjustInventoryParams, ListByWarehouseParams,
    };
    use omnicanal_desktop_core::products::{
        list as products_list, set_barcode, toggle_clearance, update_details, variant_save,
        variants_list, ListProductsParams, SetBarcodeParams, ToggleClearanceParams,
        VariantSaveParams, VariantsListParams,
    };
    use omnicanal_desktop_core::purchases::{
        receive as purchase_receive, save as purchase_save, GetPurchaseByIdParams,
        PurchaseItemInput, PurchaseItemShoeMeta, SavePurchaseParams,
    };
    use omnicanal_desktop_core::sales::{
        create as sale_create, get_by_id as sale_get_by_id, pay_credit, summary as sales_summary,
        void_sale, CreateSaleInput, GetSaleByIdParams, RegisterCreditPaymentParams,
        SaleItemInput, SalesSummaryParams, VoidSaleParams,
    };
    use omnicanal_desktop_core::sessions::{
        close as session_close, open as session_open, CloseSessionParams, OpenSessionParams,
    };
    use omnicanal_desktop_core::suppliers::{save as supplier_save, SaveSupplierParams};
    use omnicanal_desktop_core::sync_client::queue_size;
    use omnicanal_desktop_core::transfers::{
        cancel as transfer_cancel, create as transfer_create, receive as transfer_receive,
        CreateTransferParams, TransferActionParams, TransferItemInput,
    };
    use omnicanal_desktop_core::warehouses::{save as warehouse_save, SaveWarehouseParams};

    let db_path = temp_db_path();
    let engine = DesktopEngine::open_at_path(&db_path).expect("open & migrate pos.db");

    login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");

    // 1. Proveedor + Compra con calzado medio punto "25.5" vía shoeMeta + recepción a inventario
    let sup = supplier_save(
        &engine,
        &SaveSupplierParams {
            tenant_id: None,
            id: None,
            name: "Botas León SA".into(),
            contact_name: Some("Mario".into()),
            tax_id: None,
            email: None,
            phone: None,
            address: None,
            city: Some("León".into()),
            website: None,
            notes: None,
            is_active: Some(true),
        },
    )
    .expect("save supplier");
    assert!(sup.code.starts_with("PRV"));

    let po = purchase_save(
        &engine,
        &SavePurchaseParams {
            tenant_id: None,
            id: None,
            order_number: None,
            supplier_id: Some(sup.id.clone()),
            warehouse_id: "main".into(),
            status: Some("ordered".into()),
            expected_at: None,
            notes: Some("Pedido inicial medio punto".into()),
            meta: None,
            items: vec![PurchaseItemInput {
                product_id: None,
                variant_id: None,
                size: Some("25.5".into()),
                color: Some("Negro".into()),
                quantity: 10.0,
                unit_cost: Some(250.0),
                discount_amount: None,
                tax_rate: Some(0.0),
                pack_size: Some(1.0),
                description: None,
                notes: None,
                shoe_meta: Some(PurchaseItemShoeMeta {
                    row_key: None,
                    marca: Some("ESKIN".into()),
                    tipo: Some("Bota".into()),
                    estilo: Some("9001".into()),
                    color: Some("Negro".into()),
                    corte: Some("Piel".into()),
                    suela: Some("Hule".into()),
                    cajas: Some(1.0),
                    size: Some("25.5".into()),
                    pairs_per_box: Some(10.0),
                    precio_sd: Some(250.0),
                    desc_por_par: None,
                    precio_cd: None,
                    size_range: Some("25-28".into()),
                }),
            }],
        },
    )
    .expect("save purchase");
    assert_eq!(po.order.status, "ordered");
    let boot_product_id = po.items[0].product_id.clone().expect("product created");
    let boot_variant_id = po.items[0].variant_id.clone().expect("variant created");

    let received_po = purchase_receive(
        &engine,
        &GetPurchaseByIdParams {
            tenant_id: None,
            id: po.order.id.clone(),
        },
    )
    .expect("receive purchase");
    assert_eq!(received_po.order.status, "received");

    let inv_main = list_by_warehouse(
        &engine,
        &ListByWarehouseParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            q: None,
            limit: None,
            offset: None,
        },
    )
    .expect("list inventory");
    let boot_stock = inv_main
        .iter()
        .find(|i| i.product_id == boot_product_id && i.variant_id == boot_variant_id)
        .expect("boot inventory row");
    assert!((boot_stock.quantity_available - 10.0).abs() < 0.01);
    assert_eq!(boot_stock.size.as_deref(), Some("25.5"));

    // Actualizar precio de lista exacto a $500.00 y código de barras
    update_details(
        &engine,
        &json!({
            "productId": boot_product_id,
            "salePrice": 500.0
        }),
    )
    .expect("update price to 500");
    set_barcode(
        &engine,
        &SetBarcodeParams {
            tenant_id: None,
            product_id: boot_product_id.clone(),
            barcode: "7509001255001".into(),
        },
    )
    .expect("set barcode");

    // Verificar alta y listado de variante adicional 26.5
    let extra_var = variant_save(
        &engine,
        &VariantSaveParams {
            tenant_id: None,
            product_id: boot_product_id.clone(),
            size: Some("26.5".into()),
            color: Some("Café".into()),
            sku: None,
            price: None,
        },
    )
    .expect("variant save");
    let vars = variants_list(
        &engine,
        &VariantsListParams {
            tenant_id: None,
            product_id: boot_product_id.clone(),
            warehouse_id: Some("main".into()),
        },
    )
    .expect("variants list");
    assert!(vars.iter().any(|v| v.id == extra_var));

    // 2. Segundo almacén + Traspaso recibido + Traspaso cancelado
    let wh2 = warehouse_save(
        &engine,
        &SaveWarehouseParams {
            tenant_id: None,
            id: None,
            code: "suc-centro".into(),
            name: "Sucursal Centro".into(),
            role_type: "pos".into(),
            is_default: Some(false),
            is_active: Some(true),
            address: None,
            phone: None,
            email: None,
        },
    )
    .expect("save warehouse");

    let tr1 = transfer_create(
        &engine,
        &CreateTransferParams {
            tenant_id: None,
            from_warehouse_id: "main".into(),
            to_warehouse_id: wh2.id.clone(),
            items: vec![TransferItemInput {
                product_id: boot_product_id.clone(),
                qty: 3.0,
                variant_id: Some(boot_variant_id.clone()),
            }],
            notes: Some("Surtiendo centro".into()),
        },
    )
    .expect("create transfer");
    assert_eq!(tr1.status, "transit");

    let tr1_rec = transfer_receive(
        &engine,
        &TransferActionParams {
            tenant_id: None,
            id: tr1.id.clone(),
        },
    )
    .expect("receive transfer");
    assert_eq!(tr1_rec.status, "received");

    let tr2 = transfer_create(
        &engine,
        &CreateTransferParams {
            tenant_id: None,
            from_warehouse_id: "main".into(),
            to_warehouse_id: wh2.id.clone(),
            items: vec![TransferItemInput {
                product_id: boot_product_id.clone(),
                qty: 2.0,
                variant_id: Some(boot_variant_id.clone()),
            }],
            notes: None,
        },
    )
    .expect("create transfer 2");
    transfer_cancel(
        &engine,
        &TransferActionParams {
            tenant_id: None,
            id: tr2.id.clone(),
        },
    )
    .expect("cancel transfer 2");

    // Deben quedar 7 en main (10 - 3 traspasados - 2 + 2 cancelados) y 3 en suc-centro
    let inv_main_after_tr = list_by_warehouse(
        &engine,
        &ListByWarehouseParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            q: None,
            limit: None,
            offset: None,
        },
    )
    .unwrap();
    let main_qty = inv_main_after_tr
        .iter()
        .find(|i| i.product_id == boot_product_id && i.variant_id == boot_variant_id)
        .unwrap()
        .quantity_available;
    assert!((main_qty - 7.0).abs() < 0.01);

    // 3. Producto normal vs Producto en REMATE (is_clearance = 1) con 20% descuento
    let po_remate = purchase_save(
        &engine,
        &SavePurchaseParams {
            tenant_id: None,
            id: None,
            order_number: None,
            supplier_id: Some(sup.id.clone()),
            warehouse_id: "main".into(),
            status: Some("ordered".into()),
            expected_at: None,
            notes: None,
            meta: None,
            items: vec![PurchaseItemInput {
                product_id: None,
                variant_id: None,
                size: Some("27".into()),
                color: Some("Miel".into()),
                quantity: 5.0,
                unit_cost: Some(200.0),
                discount_amount: None,
                tax_rate: Some(0.0),
                pack_size: None,
                description: None,
                notes: None,
                shoe_meta: Some(PurchaseItemShoeMeta {
                    row_key: None,
                    marca: Some("ESKIN".into()),
                    tipo: Some("Botín".into()),
                    estilo: Some("REM7".into()),
                    color: Some("Miel".into()),
                    corte: Some("Nobuk".into()),
                    suela: Some("TR".into()),
                    cajas: None,
                    size: Some("27".into()),
                    pairs_per_box: None,
                    precio_sd: Some(200.0),
                    desc_por_par: None,
                    precio_cd: None,
                    size_range: Some("27".into()),
                }),
            }],
        },
    )
    .expect("save purchase remate");
    let remate_pid = po_remate.items[0].product_id.clone().unwrap();
    let remate_vid = po_remate.items[0].variant_id.clone().unwrap();
    purchase_receive(
        &engine,
        &GetPurchaseByIdParams {
            tenant_id: None,
            id: po_remate.order.id.clone(),
        },
    )
    .unwrap();
    let toggled = toggle_clearance(
        &engine,
        &ToggleClearanceParams {
            tenant_id: None,
            product_id: remate_pid.clone(),
            is_clearance: true,
            clearance_price: Some(350.0),
        },
    )
    .expect("toggle clearance")
    .expect("clearance product");
    assert_eq!(toggled.is_clearance, 1);

    // 4. Apertura de caja + rechazo de doble apertura + Venta mixta (Normal $500 + Remate $350 con 20% desc)
    let session = session_open(
        &engine,
        &OpenSessionParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            cashier_name: "Ana Caja".into(),
            opening_float: 1000.0,
        },
    )
    .expect("open cash session");
    assert!(session_open(
        &engine,
        &OpenSessionParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            cashier_name: "Otro".into(),
            opening_float: 0.0,
        },
    )
    .is_err());

    // Normal: 500 - 20% = 400. Remate: 350 - 0% = 350. Total = 750.
    let mixed_sale = sale_create(
        &engine,
        &CreateSaleInput {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            customer_id: None,
            discount_percent: Some(20.0),
            is_credit: Some(false),
            credit_days: None,
            payment_method: Some("cash".into()),
            payments: None,
            cash_received: Some(800.0),
            notes: None,
            items: vec![
                SaleItemInput {
                    product_id: boot_product_id.clone(),
                    qty: 1.0,
                    price_unit: None,
                    variant_id: Some(boot_variant_id.clone()),
                },
                SaleItemInput {
                    product_id: remate_pid.clone(),
                    qty: 1.0,
                    price_unit: None,
                    variant_id: Some(remate_vid.clone()),
                },
            ],
        },
    )
    .expect("mixed clearance sale");
    assert!((mixed_sale.discount_amount - 100.0).abs() < 0.01);
    assert!((mixed_sale.total_amount - 750.0).abs() < 0.01);
    assert!((mixed_sale.change_amount - 50.0).abs() < 0.01);
    let clearance_line = mixed_sale
        .items
        .iter()
        .find(|i| i.product_id == remate_pid)
        .unwrap();
    assert_eq!(clearance_line.is_clearance, 1);
    assert!((clearance_line.discount_amount - 0.0).abs() < 0.001);
    assert!((clearance_line.line_total - 350.0).abs() < 0.01);

    let closed = session_close(
        &engine,
        &CloseSessionParams {
            tenant_id: None,
            id: session.session.id.clone(),
            counted_cash: 1750.0,
            notes: Some("Cuadre exacto".into()),
        },
    )
    .expect("close session");
    assert!((closed.session.expected_cash.unwrap() - 1750.0).abs() < 0.01);
    assert!((closed.session.difference.unwrap() - 0.0).abs() < 0.01);

    // 5. Cliente con crédito + rechazo exceso + abono parcial/total + anulación restaura stock
    let cust = customer_save(
        &engine,
        &SaveCustomerParams {
            tenant_id: None,
            id: None,
            code: None,
            name: "Zapatería El Rodeo".into(),
            customer_type: Some("business".into()),
            customer_tier: Some("wholesale".into()),
            discount_percent: Some(10.0),
            tax_id: None,
            email: None,
            phone: None,
            address: None,
            city: Some("Guadalajara".into()),
            credit_limit: Some(1000.0),
            credit_days: Some(30),
            notes: None,
            is_active: Some(true),
        },
    )
    .expect("save customer");

    // 3 * 500 = 1500 > límite 1000 -> debe rechazarse
    assert!(sale_create(
        &engine,
        &CreateSaleInput {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            customer_id: Some(cust.customer.id.clone()),
            discount_percent: Some(0.0),
            is_credit: Some(true),
            credit_days: Some(30),
            payment_method: None,
            payments: None,
            cash_received: None,
            notes: None,
            items: vec![SaleItemInput {
                product_id: boot_product_id.clone(),
                qty: 3.0,
                price_unit: None,
                variant_id: Some(boot_variant_id.clone()),
            }],
        },
    )
    .is_err());

    // 1 * 500 = 500 <= límite 1000 -> ok
    let credit_sale = sale_create(
        &engine,
        &CreateSaleInput {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            customer_id: Some(cust.customer.id.clone()),
            discount_percent: Some(0.0),
            is_credit: Some(true),
            credit_days: Some(15),
            payment_method: None,
            payments: None,
            cash_received: None,
            notes: None,
            items: vec![SaleItemInput {
                product_id: boot_product_id.clone(),
                qty: 1.0,
                price_unit: None,
                variant_id: Some(boot_variant_id.clone()),
            }],
        },
    )
    .expect("credit sale ok");
    assert_eq!(credit_sale.status, "open");
    assert!((credit_sale.balance_due - 500.0).abs() < 0.01);

    let after_p1 = pay_credit(
        &engine,
        &RegisterCreditPaymentParams {
            tenant_id: None,
            sale_id: credit_sale.id.clone(),
            method: "transfer".into(),
            amount: 200.0,
            reference: Some("SPEI-01".into()),
        },
    )
    .expect("pay credit 1")
    .unwrap();
    assert_eq!(after_p1.summary.status, "partial");
    assert!((after_p1.summary.balance_due - 300.0).abs() < 0.01);

    let after_p2 = pay_credit(
        &engine,
        &RegisterCreditPaymentParams {
            tenant_id: None,
            sale_id: credit_sale.id.clone(),
            method: "cash".into(),
            amount: 300.0,
            reference: None,
        },
    )
    .expect("pay credit 2")
    .unwrap();
    assert_eq!(after_p2.summary.status, "paid");
    assert!((after_p2.summary.balance_due - 0.0).abs() < 0.01);

    void_sale(
        &engine,
        &VoidSaleParams {
            tenant_id: None,
            id: credit_sale.id.clone(),
            reason: Some("Devolución de prueba".into()),
        },
    )
    .expect("void sale");
    let voided_detail = sale_get_by_id(
        &engine,
        &GetSaleByIdParams {
            tenant_id: None,
            id: credit_sale.id.clone(),
        },
    )
    .expect("get voided sale")
    .unwrap();
    assert_eq!(voided_detail.summary.status, "void");

    // 6. Flujo CoDi demo + confirmación idempotente
    let cfg = codi_get_config(&engine, None).expect("codi config");
    assert_eq!(cfg.mode, "demo");
    let charge = create_charge(
        &engine,
        &CreateCodiChargeInput {
            tenant_id: None,
            amount: 350.0,
            concept: Some("Bota remate CoDi".into()),
            laundry_order_id: None,
        },
    )
    .await
    .expect("create codi charge");
    assert_eq!(charge.status, "CREATED");

    let paid_charge = simulate_payment(
        &engine,
        &CodiChargeLookupInput {
            tenant_id: None,
            charge_id: charge.id.clone(),
        },
    )
    .await
    .expect("simulate codi payment");
    assert_eq!(paid_charge.status, "PAID");

    let codi_sale_1 = confirm_sale(
        &engine,
        &ConfirmCodiSaleInput {
            tenant_id: None,
            charge_id: charge.id.clone(),
            sale: CreateSaleInput {
                tenant_id: None,
                warehouse_id: Some("main".into()),
                customer_id: None,
                discount_percent: None,
                is_credit: None,
                credit_days: None,
                payment_method: None,
                payments: None,
                cash_received: None,
                notes: None,
                items: vec![SaleItemInput {
                    product_id: remate_pid.clone(),
                    qty: 1.0,
                    price_unit: None,
                    variant_id: Some(remate_vid.clone()),
                }],
            },
        },
    )
    .expect("confirm codi sale 1");
    assert_eq!(codi_sale_1.payment_method, "codi");

    let codi_sale_2 = confirm_sale(
        &engine,
        &ConfirmCodiSaleInput {
            tenant_id: None,
            charge_id: charge.id.clone(),
            sale: CreateSaleInput {
                tenant_id: None,
                warehouse_id: Some("main".into()),
                customer_id: None,
                discount_percent: None,
                is_credit: None,
                credit_days: None,
                payment_method: None,
                payments: None,
                cash_received: None,
                notes: None,
                items: vec![SaleItemInput {
                    product_id: remate_pid.clone(),
                    qty: 1.0,
                    price_unit: None,
                    variant_id: Some(remate_vid.clone()),
                }],
            },
        },
    )
    .expect("confirm codi sale idempotent");
    assert_eq!(codi_sale_1.id, codi_sale_2.id);

    // 7. Resumen de ventas, ajuste directo y outbox de sincronización automático
    let sum = sales_summary(
        &engine,
        &SalesSummaryParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            from: None,
            to: None,
        },
    )
    .expect("sales summary");
    assert_eq!(sum.paid, 2);
    assert_eq!(sum.voided, 1);

    let adj = inv_adjust(
        &engine,
        &AdjustInventoryParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            product_id: boot_product_id.clone(),
            variant_id: Some(boot_variant_id.clone()),
            delta: 4.0,
        },
    )
    .expect("adjust inventory");
    assert!((adj.new_qty - 10.0).abs() < 0.01);

    let prods = products_list(
        &engine,
        &ListProductsParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            q: Some("9001".into()),
            limit: None,
            offset: None,
        },
    )
    .expect("products list");
    assert_eq!(prods.len(), 1);
    assert_eq!(prods[0].barcode.as_deref(), Some("7509001255001"));

    let pending_sync = queue_size(&engine, None).expect("queue size");
    assert!(pending_sync > 0);

    let _ = std::fs::remove_file(&db_path);
}

#[tokio::test]
async fn m7_tannery_variance_block_production_tech_sheets_laundry_hr_biometric_and_labels() {
    use omnicanal_desktop_core::biometric::{
        attendance_check, profile_enroll, request_override, simulate_scan, AttendanceCheckParams,
        EnrollBiometricProfileParams, RequestOverrideParams, SimulateScanParams,
    };
    use omnicanal_desktop_core::hr::{
        department_save, employee_save, payroll_save, stats as hr_stats, HrPayrollItemLine,
        HrTenantParams, SaveHrDepartmentParams, SaveHrEmployeeParams, SaveHrPayrollParams,
    };
    use omnicanal_desktop_core::labels::{
        execute_query, templates_list, ExecuteLabelQueryParams, LabelsTenantParams,
    };
    use omnicanal_desktop_core::laundry::{
        finish_in_store_cycle, machines_save, orders_create, services_save, start_in_store_cycle,
        ticket_lookup, ticket_pay, CreateOrderParams, FinishInStoreCycleParams, OrderItemInput,
        SaveMachineParams, SaveServiceParams, StartInStoreCycleParams, TicketLookupParams,
        TicketPayParams,
    };
    use omnicanal_desktop_core::production::{
        card_update_stage, cards_list, material_dispatch_create, materials_list, order_save,
        schedule_assign_orders, schedule_save, work_orders_list, AssignOrdersToScheduleParams,
        CardsListParams, CreateDispatchItemInput, CreateProductionMaterialDispatchInput,
        MaterialsListParams, ProductionOrderItemInput, SaveProductionOrderInput,
        SaveProductionScheduleInput, UpdateCardStageParams, WorkOrdersListParams,
    };
    use omnicanal_desktop_core::tannery::{
        batch_approve_variance, batch_create, batch_record_consumptions, batch_record_output,
        chemical_save, recipe_save, ApproveTanneryVarianceParams, CreateTanneryBatchInput,
        RecordTanneryConsumptionsInput, RecordTanneryOutputInput, SaveTanneryChemicalInput,
        SaveTanneryRecipeInput, SaveTanneryRecipeItemInput, TanneryConsumptionEntryInput,
        TanneryOutputEntryInput,
    };
    use omnicanal_desktop_core::technical_sheets::{
        explode, save as save_technical_sheet, ExplodeTechnicalSheetParams,
        SaveTechnicalSheetInput, TechnicalSheetBomItem, TechnicalSheetIndirectCostItem,
        TechnicalSheetLaborItem,
    };
    use std::collections::HashMap;

    let db_path = temp_db_path();
    let engine = DesktopEngine::open_at_path(&db_path).expect("open & migrate pos.db");

    let sess = login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");

    // 1. Tenería: regla ±5% (variance block -> aprobación -> salida -> production_materials dm2)
    let chem = chemical_save(
        &engine,
        &SaveTanneryChemicalInput {
            tenant_id: None,
            id: None,
            code: "QUIM-CR-01".into(),
            name: "Cromo Básico 33%".into(),
            category: "curtiente_cromo".into(),
            unit: "kg".into(),
            stock_on_hand: Some(500.0),
            min_stock: Some(10.0),
            unit_cost: 28.0,
            supplier_name: Some("Química Bajío".into()),
            safety_sheet: None,
            notes: None,
            is_active: Some(true),
        },
    )
    .expect("save chemical");

    let recipe = recipe_save(
        &engine,
        &SaveTanneryRecipeInput {
            tenant_id: None,
            id: None,
            code: "REC-CRAZY-01".into(),
            name: "Receta Crazy Horse Tabaco".into(),
            process_stage: Some("recurtido_tenido_engrase".into()),
            raw_type: Some("wet_blue".into()),
            target_leather_type: Some("Crazy Horse".into()),
            target_calibre_mm: Some("1.8 mm".into()),
            expected_yield_dm2_per_kg: Some(16.5),
            max_variance_pct: Some(5.0),
            estimated_labor_cost_per_kg: Some(4.5),
            estimated_overhead_per_kg: Some(2.0),
            notes: None,
            is_active: Some(true),
            items: vec![SaveTanneryRecipeItemInput {
                chemical_id: chem.id.clone(),
                chemical_code: None,
                chemical_name: None,
                stage_order: Some(1),
                stage_name: Some("Recurtido".into()),
                percentage_on_hide_weight: 10.0,
                temperature_c: Some(42.0),
                duration_minutes: Some(90),
                notes: None,
            }],
        },
    )
    .expect("save recipe");

    let batch = batch_create(
        &engine,
        &CreateTanneryBatchInput {
            tenant_id: None,
            batch_folio: None,
            raw_type: "wet_blue".into(),
            supplier_name: "Rastro León".into(),
            origin_rastro: None,
            hides_count: 20,
            input_weight_kg: 1000.0,
            raw_cost_per_kg: 30.0,
            recipe_id: recipe.id.clone(),
            drum_code: "TAMBOR-01".into(),
            target_color: Some("Tabaco".into()),
            target_calibre_mm: Some("1.8 mm".into()),
            target_finish: Some("Crazy Horse".into()),
            notes: None,
            created_by: None,
        },
    )
    .expect("create batch");

    let cons_id = batch
        .consumptions
        .as_ref()
        .and_then(|list| list.first())
        .expect("batch consumption line")
        .id
        .clone();

    // Desviación +12% (> ±5%) debe bloquear el lote
    let blocked_batch = batch_record_consumptions(
        &engine,
        &RecordTanneryConsumptionsInput {
            tenant_id: None,
            batch_id: batch.id.clone(),
            consumptions: vec![TanneryConsumptionEntryInput {
                consumption_id: cons_id.clone(),
                actual_qty_kg: 112.0,
                notes: Some("Sobredosificación por piel gruesa".into()),
            }],
        },
    )
    .expect("record consumptions");
    assert_eq!(blocked_batch.status, "blocked_variance");
    assert!(blocked_batch.has_variance_alert);

    let output_payload = RecordTanneryOutputInput {
        tenant_id: None,
        batch_id: batch.id.clone(),
        leather_name: "Piel Crazy Horse Tabaco".into(),
        calibre_mm: "1.8 mm".into(),
        color: "Tabaco".into(),
        finish_type: "Crazy".into(),
        notes: None,
        outputs: vec![TanneryOutputEntryInput {
            quality_grade: "primera".into(),
            hides_count: 20,
            output_dm2: 16000.0,
            notes: None,
        }],
    };
    assert!(batch_record_output(&engine, &output_payload).is_err());

    let unlocked = batch_approve_variance(
        &engine,
        &ApproveTanneryVarianceParams {
            tenant_id: None,
            batch_id: batch.id.clone(),
            consumption_id: cons_id,
            approved_by: Some("Gerencia Tenería".into()),
            justification: "Cuero de mayor grosor autorizado".into(),
            signature: None,
        },
    )
    .expect("approve variance");
    assert_eq!(unlocked.status, "in_progress");

    let completed = batch_record_output(&engine, &output_payload).expect("record output");
    assert_eq!(completed.status, "completed");

    let mats = materials_list(
        &engine,
        &MaterialsListParams {
            tenant_id: None,
            category: Some("corte".into()),
            only_low_stock: None,
            q: Some("Tabaco".into()),
        },
    )
    .expect("list synced leather materials");
    assert!(!mats.is_empty());
    let synced_mat = &mats[0];
    assert_eq!(synced_mat.unit, "dm2");
    assert!(synced_mat.stock_on_hand >= 16000.0);

    // 2. Fichas Técnicas + Producción (bom, explosión, programación, tarjetas, despacho)
    let sheet = save_technical_sheet(
        &engine,
        &SaveTechnicalSheetInput {
            tenant_id: None,
            id: None,
            product_id: None,
            model_name: "Rodeo Apache 701".into(),
            folio: None,
            project_name: Some("Colección Otoño".into()),
            stage: Some("liberada".into()),
            design_id: None,
            customer_ref: None,
            color_name: Some("Tabaco".into()),
            line: Some("Vaquera".into()),
            last_code: Some("HORMA-310".into()),
            gender: Some("Caballero".into()),
            photos: None,
            specifications: None,
            bom_items: Some(vec![TechnicalSheetBomItem {
                id: "bom-1".into(),
                material_id: Some(synced_mat.id.clone()),
                material_code: synced_mat.code.clone(),
                description: synced_mat.name.clone(),
                category: Some("corte".into()),
                consumption_per_pair: 22.0,
                unit: "dm2".into(),
                unit_cost: synced_mat.cost_unit,
                waste_percentage: Some(5.0),
                total_cost_per_pair: 0.0,
                notes: None,
            }]),
            labor_items: Some(vec![TechnicalSheetLaborItem {
                id: "lab-1".into(),
                code: Some("PESP".into()),
                concept: "Pespunte Goodyear".into(),
                department: Some("Pespunte".into()),
                cost_per_pair: 45.0,
                notes: None,
            }]),
            indirect_cost_items: Some(vec![TechnicalSheetIndirectCostItem {
                id: "ind-1".into(),
                concept: "Energía y acabados".into(),
                cost_per_pair: 12.0,
                notes: None,
            }]),
            total_materials_cost_per_pair: None,
            total_labor_cost_per_pair: None,
            total_indirect_cost_per_pair: None,
            realizo_name: Some("Diseño".into()),
            recibio_name: Some("Planta".into()),
            notes: None,
        },
    )
    .expect("save technical sheet");
    assert_eq!(sheet.folio, "FT-MDL-001");

    let explosion = explode(
        &engine,
        &ExplodeTechnicalSheetParams {
            tenant_id: None,
            sheet_id: Some(sheet.id.clone()),
            model_name: None,
            pairs_count: 10.0,
        },
    )
    .expect("explode sheet BOM");
    assert_eq!(explosion.shortage_items_count, 0);
    assert_eq!(explosion.materials[0].status, "available");

    let mut tallas = HashMap::new();
    tallas.insert("26".into(), 6.0);
    tallas.insert("27".into(), 6.0);
    let prod_order = order_save(
        &engine,
        &SaveProductionOrderInput {
            tenant_id: None,
            id: None,
            order_folio: None,
            customer_id: None,
            customer_name: "Zapatería El Rodeo".into(),
            customer_city: Some("Guadalajara".into()),
            customer_phone: None,
            schedule_id: None,
            priority: Some("alta".into()),
            status: Some("pending".into()),
            promised_date: Some("2026-12-30".into()),
            notes: None,
            generate_cards: Some(false),
            items: vec![ProductionOrderItemInput {
                line_number: Some(1),
                product_id: None,
                marca: "Eskin Boots".into(),
                modelo: "Rodeo Apache 701".into(),
                estilo: "Vaquera".into(),
                color: "Tabaco".into(),
                material_corte: "Crazy Horse".into(),
                material_forro: "Res".into(),
                material_suela: "Cuero".into(),
                horma: Some("HORMA-310".into()),
                corrida: "25-30".into(),
                lotes_count: 1.0,
                tallas,
                unit_price: Some(980.0),
                notes: None,
            }],
        },
    )
    .expect("save production order");
    assert_eq!(prod_order.order.total_pairs, 12);

    let schedule = schedule_save(
        &engine,
        &SaveProductionScheduleInput {
            tenant_id: None,
            id: None,
            week_code: "2026-W51".into(),
            year: 2026,
            week_number: 51,
            label: "Semana 51 - Cierre".into(),
            start_date: "2026-12-14".into(),
            end_date: "2026-12-20".into(),
            capacity_pairs: 200,
            status: Some("open".into()),
            supervisor_name: Some("Jefe Planta".into()),
            notes: None,
        },
    )
    .expect("save schedule");

    schedule_assign_orders(
        &engine,
        &AssignOrdersToScheduleParams {
            tenant_id: None,
            schedule_id: schedule.schedule.id.clone(),
            order_ids: Some(vec![prod_order.order.id.clone()]),
            item_ids: None,
            work_order_title: Some("OT Semana 51".into()),
            notes: None,
            item_notes: None,
            generate_cards: Some(true),
            manual_card_folios: None,
            manual_card_folio: None,
        },
    )
    .expect("assign order to schedule");

    let work_orders = work_orders_list(
        &engine,
        &WorkOrdersListParams {
            tenant_id: None,
            schedule_id: Some(schedule.schedule.id.clone()),
            q: None,
        },
    )
    .expect("list work orders");
    assert!(!work_orders.is_empty());

    let cards = cards_list(
        &engine,
        &CardsListParams {
            tenant_id: None,
            schedule_id: Some(schedule.schedule.id.clone()),
            work_order_id: None,
            order_id: None,
            stage: None,
            order_by: None,
            q: None,
        },
    )
    .expect("list production cards");
    assert!(!cards.is_empty());

    let updated_card = card_update_stage(
        &engine,
        &UpdateCardStageParams {
            tenant_id: None,
            id: cards[0].id.clone(),
            stage: "pespunte".into(),
            notes: Some("Corte terminado".into()),
        },
    )
    .expect("advance card stage");
    assert_eq!(updated_card.current_stage, "pespunte");

    material_dispatch_create(
        &engine,
        &CreateProductionMaterialDispatchInput {
            tenant_id: None,
            destination_area: "corte".into(),
            reason: "Surtido de orden semanal".into(),
            justification: "Despacho lote 1 Rodeo Apache".into(),
            requested_by: Some("Cortador 1".into()),
            dispatched_by: Some("Almacén".into()),
            schedule_id: Some(schedule.schedule.id.clone()),
            work_order_folio: Some(work_orders[0].work_order_folio.clone()),
            notes: None,
            items: vec![CreateDispatchItemInput {
                material_id: synced_mat.id.clone(),
                quantity: 250.0,
                unit_cost: None,
                notes: None,
            }],
        },
    )
    .expect("create material dispatch");

    // 3. Lavandería: máquina, ciclo en tienda, orden LAV-*, ticket lookup & pay
    let machine = machines_save(
        &engine,
        &SaveMachineParams {
            tenant_id: None,
            id: None,
            code: "LAV-01".into(),
            brand: "Speed Queen".into(),
            model: Some("Commercial 20kg".into()),
            serial_number: None,
            capacity_kg: Some(20.0),
            machine_type: Some("lavadora".into()),
            status: Some("available".into()),
            rental_price_cycle: Some(65.0),
            rental_price_hour: None,
            rental_price_day: Some(320.0),
            rental_price_week: None,
            rental_price_month: None,
            deposit_amount: None,
            location_in_store: Some("Pasillo A".into()),
            purchase_date: None,
            last_maintenance_date: None,
            notes: None,
            is_active: Some(true),
        },
    )
    .expect("save laundry machine");

    let cycle = start_in_store_cycle(
        &engine,
        &StartInStoreCycleParams {
            tenant_id: None,
            machine_id: Some(machine.id.clone()),
            customer_name: Some("Cliente Sala".into()),
            customer_phone: None,
            duration_minutes: Some(45.0),
            rental_amount: Some(65.0),
            payment_method: Some("cash".into()),
            payment_status: Some("paid".into()),
            machines: None,
            supplies: None,
        },
    )
    .expect("start in-store cycle");
    assert!(cycle.ok);

    finish_in_store_cycle(
        &engine,
        &FinishInStoreCycleParams {
            tenant_id: None,
            machine_id: machine.id.clone(),
            rental_id: Some(cycle.rental_id.clone()),
        },
    )
    .expect("finish in-store cycle");

    let service = services_save(
        &engine,
        &SaveServiceParams {
            tenant_id: None,
            id: None,
            name: "Lavado y doblado por kilo".into(),
            service_type: Some("lavado".into()),
            unit: "kg".into(),
            price: 32.0,
            estimated_hours: Some(6.0),
            description: None,
            is_active: Some(true),
        },
    )
    .expect("save laundry service");

    let lav_order = orders_create(
        &engine,
        &CreateOrderParams {
            tenant_id: None,
            customer_id: None,
            customer_name: "Ana Pérez".into(),
            customer_phone: Some("4771002030".into()),
            customer_address: None,
            promised_at: None,
            notes: None,
            payment_method: Some("cash".into()),
            paid_amount: Some(0.0),
            discount_amount: Some(0.0),
            items: vec![OrderItemInput {
                service_id: Some(service.id.clone()),
                description: "Lavado edredón".into(),
                quantity: 3.0,
                unit_price: 32.0,
                notes: None,
            }],
        },
    )
    .expect("create laundry order");
    assert!(lav_order.order_number.starts_with("LAV-"));

    let lookup = ticket_lookup(
        &engine,
        &TicketLookupParams {
            tenant_id: None,
            barcode: lav_order.order_number.clone(),
        },
    )
    .expect("lookup laundry ticket")
    .expect("laundry ticket found");
    assert_eq!(lookup.payment_status, "pending");

    let paid_ticket = ticket_pay(
        &engine,
        &TicketPayParams {
            tenant_id: None,
            barcode: lav_order.order_number.clone(),
            payment_method: "card".into(),
            amount_paid: Some(96.0),
            extra_supplies: None,
        },
    )
    .expect("pay laundry ticket");
    assert!(paid_ticket.ok);
    assert_eq!(paid_ticket.ticket.payment_status, "paid");

    // 4. RR.HH. + Biometría HMAC-SHA256 + Etiquetas QDF/Query
    let dept = department_save(
        &engine,
        &SaveHrDepartmentParams {
            tenant_id: None,
            id: None,
            code: Some("PROD-PESP".into()),
            name: "Pespunte Industrial".into(),
            manager_name: Some("Supervisor Pespunte".into()),
            description: None,
            is_active: Some(true),
        },
    )
    .expect("save hr department");

    let emp = employee_save(
        &engine,
        &SaveHrEmployeeParams {
            tenant_id: None,
            id: None,
            employee_code: Some("EMP-1001".into()),
            user_id: None,
            department_id: Some(dept.id.clone()),
            warehouse_id: Some("main".into()),
            first_name: "Carlos".into(),
            last_name: "Méndez".into(),
            curp: None,
            rfc: None,
            nss: None,
            phone: None,
            email: None,
            address: None,
            emergency_contact_name: None,
            emergency_contact_phone: None,
            position_title: Some("Pespuntador".into()),
            contract_type: Some("indeterminado".into()),
            payment_period: Some("semanal".into()),
            base_salary: Some(2800.0),
            daily_salary: Some(400.0),
            piece_rate: Some(0.0),
            piece_unit: None,
            work_schedule: Some("08:00-17:00".into()),
            hire_date: Some("2026-01-10".into()),
            termination_date: None,
            bank_name: None,
            bank_clabe: None,
            status: Some("active".into()),
            notes: None,
            create_system_user: Some(false),
            system_username: None,
            system_password: None,
            system_role: None,
        },
    )
    .expect("save hr employee");

    let payroll = payroll_save(
        &engine,
        &SaveHrPayrollParams {
            tenant_id: None,
            id: None,
            period_label: "Semana 51".into(),
            period_type: "semanal".into(),
            start_date: "2026-12-14".into(),
            end_date: "2026-12-20".into(),
            notes: None,
            items: Some(vec![HrPayrollItemLine {
                employee_id: emp.id.clone(),
                employee_code: emp.employee_code.clone(),
                full_name: emp.full_name.clone(),
                position_title: emp.position_title.clone(),
                department_name: emp.department_name.clone().unwrap_or_default(),
                contract_type: Some(emp.contract_type.clone()),
                payment_period: Some(emp.payment_period.clone()),
                worked_days: 6.0,
                daily_salary: 400.0,
                base_pay: 2400.0,
                pieces_produced: None,
                piece_rate: None,
                piece_unit: None,
                piecework_pay: None,
                bonuses: 200.0,
                overtime_pay: 0.0,
                deductions: 100.0,
                deduction_concept: Some("IMSS".into()),
                deduction_notes: None,
                net_pay: 2500.0,
                notes: None,
            }]),
        },
    )
    .expect("save hr payroll");
    assert!((payroll.total_net - 2500.0).abs() < 0.01);

    let hr_summary = hr_stats(&engine, &HrTenantParams { tenant_id: None }).expect("hr stats");
    assert!(hr_summary.active_employees >= 1);

    profile_enroll(
        &engine,
        &EnrollBiometricProfileParams {
            tenant_id: None,
            user_id: sess.user_id.clone(),
            employee_code: "ADM-001".into(),
            curp: None,
            nss: None,
            position_title: "Administrador".into(),
            work_schedule: "09:00-18:00".into(),
            finger_index: "RIGHT_INDEX".into(),
            can_override_pos: true,
            max_discount_override: Some(50.0),
            usb_sensor_id: None,
        },
    )
    .expect("enroll biometric profile");

    let att_ev = attendance_check(
        &engine,
        &AttendanceCheckParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            user_id: sess.user_id.clone(),
            stage: "CHECK_IN".into(),
            device_type: Some("USB_SCANNER".into()),
            notes: Some("Entrada turno".into()),
        },
    )
    .expect("attendance check");
    assert!(att_ev.digital_signature.starts_with("LFT132-HMAC-"));

    let challenge = request_override(
        &engine,
        &RequestOverrideParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            override_scope: "HIGH_DISCOUNT".into(),
            reason: "Autorización de descuento especial".into(),
            reference_entity_id: Some("POS-TICKET-1".into()),
            requested_amount: Some(15.0),
        },
    )
    .expect("request biometric override");

    let ovr_ev = simulate_scan(
        &engine,
        &SimulateScanParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            user_id: sess.user_id.clone(),
            device_type: "USB_SCANNER".into(),
            action_type: "POS_OVERRIDE".into(),
            attendance_stage: None,
            override_scope: Some("HIGH_DISCOUNT".into()),
            override_reason: Some("Validado".into()),
            reference_entity_id: Some("POS-TICKET-1".into()),
            challenge_id: Some(challenge.challenge_id),
        },
    )
    .expect("simulate biometric override scan");
    assert!(ovr_ev.digital_signature.starts_with("OVR-HMAC-"));

    let templates = templates_list(
        &engine,
        &LabelsTenantParams {
            tenant_id: Some("eskinboots".into()),
        },
    )
    .expect("list label presets");
    assert!(templates.len() >= 4);

    let _query_rows = execute_query(
        &engine,
        &ExecuteLabelQueryParams {
            tenant_id: None,
            config: None,
        },
    )
    .expect("execute dynamic label query");

    let _ = std::fs::remove_file(&db_path);
}
