use crate::storage::{normalize_license_key, ShardedSyncStore, StorageError};
use chrono::Utc;
use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct PbImportSummary {
    pub licenses_imported: usize,
    pub records_imported: i64,
}

fn table_exists(conn: &Connection, name: &str) -> Result<bool, StorageError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |r| r.get(0),
    )?;
    Ok(count > 0)
}

/// Migra licencias y registros desde un archivo SQLite `pb_data/data.db` de PocketBase
/// hacia shards independientes por `license_key` sin alterar los números de secuencia `seq`.
pub fn import_from_pocketbase_db(
    store: &ShardedSyncStore,
    pb_db_path: impl AsRef<Path>,
) -> Result<PbImportSummary, StorageError> {
    let pb_conn = Connection::open_with_flags(
        pb_db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;

    let mut licenses_map: HashMap<String, (String, String, String, i64, String)> = HashMap::new();
    if table_exists(&pb_conn, "omnicanal_licenses")? {
        let mut stmt = pb_conn.prepare(
            "SELECT license_key, canonical_tenant_id, slug, tenant_json, COALESCE(last_seq, 0), COALESCE(updated_at_iso, '')
             FROM omnicanal_licenses WHERE COALESCE(license_key, '') != ''",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                normalize_license_key(&r.get::<_, String>(0)?),
                r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                r.get::<_, i64>(4)?,
                r.get::<_, Option<String>>(5)?.unwrap_or_default(),
            ))
        })?;
        for row in rows {
            let (lk, cid, slug, tjson, lseq, upd) = row?;
            if !lk.is_empty() {
                licenses_map.insert(lk, (cid, slug, tjson, lseq, upd));
            }
        }
    }

    let mut records_by_license: HashMap<
        String,
        Vec<(String, String, String, String, bool, i64, String)>,
    > = HashMap::new();

    if table_exists(&pb_conn, "omnicanal_records")? {
        let mut stmt = pb_conn.prepare(
            "SELECT sync_key, license_key, table_name, record_id, COALESCE(row_json, ''), COALESCE(is_deleted, 0), COALESCE(seq, 0), COALESCE(updated_at_iso, '')
             FROM omnicanal_records WHERE COALESCE(license_key, '') != '' ORDER BY seq ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                normalize_license_key(&r.get::<_, String>(1)?),
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)? != 0,
                r.get::<_, i64>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;
        for row in rows {
            let (sync_key, lk, tbl, rid, rjson, is_del, seq, upd) = row?;
            if lk.is_empty() {
                continue;
            }
            records_by_license
                .entry(lk.clone())
                .or_default()
                .push((sync_key, tbl, rid, rjson, is_del, seq, upd));
            licenses_map
                .entry(lk)
                .or_insert_with(|| (String::new(), String::new(), String::new(), 0, Utc::now().to_rfc3339()));
        }
    }

    let mut total_records = 0i64;
    let licenses_imported = licenses_map.len();
    for (lk, (cid, slug, tjson, lseq, upd)) in licenses_map {
        let recs = records_by_license.remove(&lk).unwrap_or_default();
        let eff_upd = if upd.is_empty() {
            Utc::now().to_rfc3339()
        } else {
            upd
        };
        total_records += store.upsert_imported_license_and_records(
            &lk, &cid, &slug, &tjson, lseq, &eff_upd, &recs,
        )?;
    }

    Ok(PbImportSummary {
        licenses_imported,
        records_imported: total_records,
    })
}
