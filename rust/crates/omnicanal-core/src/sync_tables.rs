/// Lista ordenada topológicamente de tablas sincronizadas en `src/main/db/sync-tables.ts`.
/// Cualquier cambio en `sync-tables.ts` debe reflejarse aquí para mantener el orden padre -> hijo.
pub const SYNC_TABLES_ORDERED: &[&str] = &[
    "warehouses",
    "users",
    "products",
    "product_variants",
    "inventory",
    "customers",
    "suppliers",
    "purchase_orders",
    "purchase_order_items",
    "pos_sessions",
    "sales",
    "sale_items",
    "sale_payments",
    "stock_transfers",
    "transfer_items",
    "sales_channels",
    "label_templates",
    "laundry_machines",
    "laundry_services_catalog",
    "laundry_supplies",
    "laundry_rentals",
    "laundry_orders",
    "laundry_order_items",
    "laundry_supply_sales",
    "laundry_supply_sale_items",
    "production_schedules",
    "production_orders",
    "production_order_items",
    "production_work_orders",
    "production_cards",
    "production_material_suppliers",
    "production_materials",
    "production_material_purchases",
    "production_material_purchase_items",
    "production_material_dispatches",
    "production_material_dispatch_items",
    "biometric_devices",
    "biometric_profiles",
    "biometric_logs",
    "hr_departments",
    "hr_employees",
    "hr_incidents",
    "hr_payrolls",
    "tannery_chemicals",
    "tannery_recipes",
    "tannery_recipe_items",
    "tannery_batches",
    "tannery_batch_consumptions",
    "tannery_outputs",
    "product_technical_sheets",
    "production_supplier_invoices",
    "production_piecework_rates",
    "production_piecework_logs",
    "production_department_progress",
    "production_piochas",
    "support_tickets",
    "support_ticket_comments",
    "system_audit_logs",
];

pub fn table_order_index(name: &str) -> Option<usize> {
    SYNC_TABLES_ORDERED.iter().position(|&t| t == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_parent_before_child_order() {
        assert_eq!(SYNC_TABLES_ORDERED.len(), 58);
        assert!(table_order_index("warehouses").unwrap() < table_order_index("inventory").unwrap());
        assert!(table_order_index("products").unwrap() < table_order_index("product_variants").unwrap());
        assert!(table_order_index("sales").unwrap() < table_order_index("sale_items").unwrap());
        assert!(
            table_order_index("support_tickets").unwrap()
                < table_order_index("support_ticket_comments").unwrap()
        );
        assert_eq!(table_order_index("unknown_table"), None);
    }
}
