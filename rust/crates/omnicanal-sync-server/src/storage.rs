use chrono::Utc;
use omnicanal_core::stable_json;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("Error SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Error I/O: {0}")]
    Io(#[from] std::io::Error),
    #[error("Error JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Bloqueo interno envenenado")]
    Poisoned,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseMeta {
    pub license_key: String,
    pub canonical_tenant_id: String,
    pub slug: String,
    pub last_seq: i64,
    pub updated_at: String,
    pub tenant: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PingStats {
    pub docs_count: i64,
    pub licenses_count: i64,
    pub last_updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeltaItem {
    pub table_name: String,
    pub record_id: String,
    pub is_deleted: bool,
    pub seq: i64,
    pub updated_at: String,
    pub row: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeltaResponse {
    pub ok: bool,
    pub license_meta: Option<LicenseMeta>,
    pub remote_last_seq: i64,
    pub next_seq: i64,
    pub has_more: bool,
    pub items: Vec<DeltaItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchPushItemInput {
    pub table_name: String,
    pub record_id: String,
    #[serde(default)]
    pub is_deleted: bool,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub row: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct BatchPushOutcome {
    pub license_key: String,
    pub saved_count: i64,
    pub last_seq: i64,
    pub license_meta: LicenseMeta,
    pub should_notify_realtime: bool,
}

#[derive(Debug, Clone)]
pub struct ResetOutcome {
    pub deleted_count: i64,
    pub license_meta: Option<LicenseMeta>,
}

pub fn normalize_license_key(raw: &str) -> String {
    raw.trim().to_ascii_uppercase()
}

pub fn shard_file_name(license_key: &str) -> String {
    let mut safe = String::with_capacity(license_key.len() + 12);
    for ch in license_key.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            safe.push(ch);
        } else {
            safe.push('_');
        }
    }
    if safe.is_empty() {
        safe.push_str("DEFAULT");
    }
    format!("{safe}.db")
}

fn configure_wal(conn: &Connection) -> Result<(), StorageError> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;
         PRAGMA busy_timeout = 5000;
         PRAGMA cache_size = -16000;",
    )?;
    Ok(())
}

pub struct ShardedSyncStore {
    data_dir: PathBuf,
    shards_dir: PathBuf,
    catalog: Mutex<Connection>,
    shards: RwLock<HashMap<String, Arc<Mutex<Connection>>>>,
}

impl ShardedSyncStore {
    pub fn open(data_dir: impl AsRef<Path>) -> Result<Self, StorageError> {
        let data_dir = data_dir.as_ref().to_path_buf();
        let shards_dir = data_dir.join("shards");
        std::fs::create_dir_all(&shards_dir)?;

        let catalog_path = data_dir.join("catalog.db");
        let catalog = Connection::open(catalog_path)?;
        configure_wal(&catalog)?;
        catalog.execute_batch(
            "CREATE TABLE IF NOT EXISTS omnicanal_licenses (
                license_key TEXT PRIMARY KEY,
                canonical_tenant_id TEXT NOT NULL DEFAULT '',
                slug TEXT NOT NULL DEFAULT '',
                tenant_json TEXT NOT NULL DEFAULT '',
                last_seq INTEGER NOT NULL DEFAULT 0,
                records_count INTEGER NOT NULL DEFAULT 0,
                updated_at_iso TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_omni_lic_slug ON omnicanal_licenses(slug);
            CREATE INDEX IF NOT EXISTS idx_omni_lic_upd ON omnicanal_licenses(updated_at_iso);",
        )?;

        Ok(Self {
            data_dir,
            shards_dir,
            catalog: Mutex::new(catalog),
            shards: RwLock::new(HashMap::new()),
        })
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    fn shard_path(&self, license_key: &str) -> PathBuf {
        self.shards_dir.join(shard_file_name(license_key))
    }

    fn get_or_open_shard(
        &self,
        license_key: &str,
        create_if_missing: bool,
    ) -> Result<Option<Arc<Mutex<Connection>>>, StorageError> {
        {
            let guard = self.shards.read().map_err(|_| StorageError::Poisoned)?;
            if let Some(existing) = guard.get(license_key) {
                return Ok(Some(Arc::clone(existing)));
            }
        }

        let path = self.shard_path(license_key);
        if !create_if_missing && !path.exists() {
            return Ok(None);
        }

        let mut guard = self.shards.write().map_err(|_| StorageError::Poisoned)?;
        if let Some(existing) = guard.get(license_key) {
            return Ok(Some(Arc::clone(existing)));
        }

        let conn = Connection::open(&path)?;
        configure_wal(&conn)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS omnicanal_records (
                sync_key TEXT PRIMARY KEY,
                table_name TEXT NOT NULL,
                record_id TEXT NOT NULL,
                row_json TEXT NOT NULL DEFAULT '',
                is_deleted INTEGER NOT NULL DEFAULT 0,
                seq INTEGER NOT NULL,
                updated_at_iso TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_omni_rec_seq ON omnicanal_records(seq);
            CREATE INDEX IF NOT EXISTS idx_omni_rec_tbl ON omnicanal_records(table_name);",
        )?;

        let arc = Arc::new(Mutex::new(conn));
        guard.insert(license_key.to_string(), Arc::clone(&arc));
        Ok(Some(arc))
    }

    pub fn ping_stats(&self) -> Result<PingStats, StorageError> {
        let cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        let (licenses_count, docs_count): (i64, i64) = cat.query_row(
            "SELECT COUNT(*), COALESCE(SUM(records_count), 0) FROM omnicanal_licenses WHERE license_key != ''",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let last_updated_at: Option<String> = cat
            .query_row(
                "SELECT updated_at_iso FROM omnicanal_licenses WHERE license_key != '' AND updated_at_iso != '' ORDER BY updated_at_iso DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;

        Ok(PingStats {
            docs_count,
            licenses_count,
            last_updated_at,
        })
    }

    pub fn list_licenses(
        &self,
        license_key_filter: Option<&str>,
        slug_filter: Option<&str>,
    ) -> Result<Vec<LicenseMeta>, StorageError> {
        let key_filter = license_key_filter
            .map(normalize_license_key)
            .unwrap_or_default();
        let slug_filter_norm = slug_filter
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| key_filter.to_ascii_lowercase());

        let cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        let mut out = Vec::new();
        let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<LicenseMeta> {
            let tenant_json: String = r.get(3)?;
            let tenant = if tenant_json.trim().is_empty() {
                None
            } else {
                serde_json::from_str::<Value>(&tenant_json).ok()
            };
            Ok(LicenseMeta {
                license_key: r.get(0)?,
                canonical_tenant_id: r.get(1)?,
                slug: r.get(2)?,
                tenant,
                last_seq: r.get(4)?,
                updated_at: r.get(5)?,
            })
        };

        if !key_filter.is_empty() {
            let mut stmt = cat.prepare(
                "SELECT license_key, canonical_tenant_id, slug, tenant_json, last_seq, updated_at_iso
                 FROM omnicanal_licenses
                 WHERE license_key = ?1 OR slug = ?2
                 ORDER BY updated_at_iso DESC
                 LIMIT 50",
            )?;
            let rows = stmt.query_map(params![key_filter, slug_filter_norm], map_row)?;
            for item in rows {
                out.push(item?);
            }
        } else {
            let mut stmt = cat.prepare(
                "SELECT license_key, canonical_tenant_id, slug, tenant_json, last_seq, updated_at_iso
                 FROM omnicanal_licenses
                 WHERE license_key != ''
                 ORDER BY updated_at_iso DESC
                 LIMIT 200",
            )?;
            let rows = stmt.query_map([], map_row)?;
            for item in rows {
                out.push(item?);
            }
        }
        Ok(out)
    }

    pub fn get_license_meta(&self, license_key: &str) -> Result<Option<LicenseMeta>, StorageError> {
        let key = normalize_license_key(license_key);
        let cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        let res = cat
            .query_row(
                "SELECT license_key, canonical_tenant_id, slug, tenant_json, last_seq, updated_at_iso
                 FROM omnicanal_licenses WHERE license_key = ?1 LIMIT 1",
                params![key],
                |r| {
                    let tenant_json: String = r.get(3)?;
                    let tenant = if tenant_json.trim().is_empty() {
                        None
                    } else {
                        serde_json::from_str::<Value>(&tenant_json).ok()
                    };
                    Ok(LicenseMeta {
                        license_key: r.get(0)?,
                        canonical_tenant_id: r.get(1)?,
                        slug: r.get(2)?,
                        tenant,
                        last_seq: r.get(4)?,
                        updated_at: r.get(5)?,
                    })
                },
            )
            .optional()?;
        Ok(res)
    }

    pub fn get_delta(
        &self,
        license_key: &str,
        after_seq: i64,
        limit: usize,
    ) -> Result<DeltaResponse, StorageError> {
        let key = normalize_license_key(license_key);
        let clamped_after = after_seq.max(0);
        let clamped_limit = limit.clamp(1, 1000);
        let license_meta = self.get_license_meta(&key)?;
        let remote_last_seq = license_meta.as_ref().map(|m| m.last_seq).unwrap_or(0);

        let Some(shard_lock) = self.get_or_open_shard(&key, false)? else {
            return Ok(DeltaResponse {
                ok: true,
                license_meta,
                remote_last_seq,
                next_seq: clamped_after,
                has_more: false,
                items: Vec::new(),
            });
        };

        let conn = shard_lock.lock().map_err(|_| StorageError::Poisoned)?;
        let mut stmt = conn.prepare_cached(
            "SELECT table_name, record_id, row_json, is_deleted, seq, updated_at_iso
             FROM omnicanal_records
             WHERE seq > ?1
             ORDER BY seq ASC
             LIMIT ?2",
        )?;

        let fetch_limit = (clamped_limit + 1) as i64;
        let mut collected: Vec<DeltaItem> = Vec::with_capacity(clamped_limit + 1);
        let mut rows = stmt.query(params![clamped_after, fetch_limit])?;
        while let Some(r) = rows.next()? {
            let is_deleted = r.get::<_, i64>(3)? != 0;
            let row_json: String = r.get(2)?;
            let row = if is_deleted || row_json.trim().is_empty() {
                None
            } else {
                serde_json::from_str::<Value>(&row_json).ok()
            };
            collected.push(DeltaItem {
                table_name: r.get(0)?,
                record_id: r.get(1)?,
                is_deleted,
                seq: r.get(4)?,
                updated_at: r.get(5)?,
                row,
            });
        }

        let has_more = collected.len() > clamped_limit;
        if has_more {
            collected.truncate(clamped_limit);
        }
        let next_seq = collected
            .iter()
            .map(|i| i.seq)
            .max()
            .unwrap_or(clamped_after)
            .max(clamped_after);

        Ok(DeltaResponse {
            ok: true,
            license_meta,
            remote_last_seq,
            next_seq,
            has_more,
            items: collected,
        })
    }

    pub fn batch_push(
        &self,
        license_key: &str,
        canonical_tenant_id: Option<&str>,
        tenant_meta: Option<Value>,
        items: &[BatchPushItemInput],
    ) -> Result<BatchPushOutcome, StorageError> {
        let key = normalize_license_key(license_key);
        let now_iso = Utc::now().to_rfc3339();
        let slug = tenant_meta
            .as_ref()
            .and_then(|t| t.get("slug"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let canonical_id = canonical_tenant_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                tenant_meta
                    .as_ref()
                    .and_then(|t| t.get("id"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
            })
            .unwrap_or_default();

        // Leer estado actual de catalog.db para obtener `last_seq` antes de abrir el shard
        let existing_meta = self.get_license_meta(&key)?;
        let shard_lock = self
            .get_or_open_shard(&key, true)?
            .expect("shard created when missing");

        let (saved_count, final_seq, total_records_in_shard) = {
            let mut shard = shard_lock.lock().map_err(|_| StorageError::Poisoned)?;
            let tx = shard.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let shard_max_seq: i64 = tx.query_row(
                "SELECT COALESCE(MAX(seq), 0) FROM omnicanal_records",
                [],
                |r| r.get(0),
            )?;
            let mut current_seq = existing_meta
                .as_ref()
                .map(|m| m.last_seq)
                .unwrap_or(0)
                .max(shard_max_seq);
            let mut saved_count: i64 = 0;

            {
                let mut check_stmt = tx.prepare_cached(
                    "SELECT is_deleted, row_json FROM omnicanal_records WHERE sync_key = ?1 LIMIT 1",
                )?;
                let mut upsert_stmt = tx.prepare_cached(
                    "INSERT INTO omnicanal_records (sync_key, table_name, record_id, row_json, is_deleted, seq, updated_at_iso)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(sync_key) DO UPDATE SET
                       table_name = excluded.table_name,
                       record_id = excluded.record_id,
                       row_json = excluded.row_json,
                       is_deleted = excluded.is_deleted,
                       seq = excluded.seq,
                       updated_at_iso = excluded.updated_at_iso",
                )?;

                for item in items {
                    let table_name = item.table_name.trim();
                    let record_id = item.record_id.trim();
                    if table_name.is_empty() || record_id.is_empty() {
                        continue;
                    }
                    let sync_key = format!("{key}::{table_name}::{record_id}");
                    let is_deleted = item.is_deleted;
                    let row_json = if is_deleted {
                        String::new()
                    } else {
                        let val = item.row.as_ref().cloned().unwrap_or(Value::Object(Default::default()));
                        stable_json(&val)
                    };

                    let existing_row: Option<(i64, String)> = check_stmt
                        .query_row(params![sync_key], |r| Ok((r.get(0)?, r.get(1)?)))
                        .optional()?;

                    if let Some((prev_del, prev_json)) = existing_row {
                        if (prev_del != 0) == is_deleted && (is_deleted || prev_json == row_json) {
                            continue;
                        }
                    }

                    current_seq += 1;
                    let item_updated_at = item
                        .updated_at
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&now_iso);
                    upsert_stmt.execute(params![
                        sync_key,
                        table_name,
                        record_id,
                        row_json,
                        if is_deleted { 1i64 } else { 0i64 },
                        current_seq,
                        item_updated_at
                    ])?;
                    saved_count += 1;
                }
            }

            let count_in_shard: i64 =
                tx.query_row("SELECT COUNT(*) FROM omnicanal_records", [], |r| r.get(0))?;
            tx.commit()?;
            (saved_count, current_seq, count_in_shard)
        };

        // Actualizar catalog.db con el nuevo cursor y metadatos
        let mut cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        let tx_cat = cat.transaction_with_behavior(TransactionBehavior::Immediate)?;

        let prev_row: Option<(String, String, String, String)> = tx_cat
            .query_row(
                "SELECT canonical_tenant_id, slug, tenant_json, updated_at_iso FROM omnicanal_licenses WHERE license_key = ?1",
                params![key],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;

        let (prev_cid, prev_slug, prev_tjson, prev_upd) = prev_row.unwrap_or_default();
        let next_cid = if !canonical_id.is_empty() {
            canonical_id
        } else {
            prev_cid
        };
        let next_slug = if !slug.is_empty() { slug } else { prev_slug };
        let has_tenant_meta = tenant_meta.is_some();
        let next_tjson = if let Some(ref tm) = tenant_meta {
            serde_json::to_string(tm)?
        } else {
            prev_tjson
        };
        let next_upd = if saved_count > 0 || has_tenant_meta || prev_upd.is_empty() {
            now_iso.clone()
        } else {
            prev_upd
        };

        tx_cat.execute(
            "INSERT INTO omnicanal_licenses (license_key, canonical_tenant_id, slug, tenant_json, last_seq, records_count, updated_at_iso)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(license_key) DO UPDATE SET
               canonical_tenant_id = excluded.canonical_tenant_id,
               slug = excluded.slug,
               tenant_json = excluded.tenant_json,
               last_seq = MAX(omnicanal_licenses.last_seq, excluded.last_seq),
               records_count = excluded.records_count,
               updated_at_iso = excluded.updated_at_iso",
            params![
                key,
                next_cid,
                next_slug,
                next_tjson,
                final_seq,
                total_records_in_shard,
                next_upd
            ],
        )?;
        tx_cat.commit()?;

        let license_meta = LicenseMeta {
            license_key: key.clone(),
            canonical_tenant_id: next_cid,
            slug: next_slug,
            last_seq: final_seq,
            updated_at: next_upd,
            tenant: if next_tjson.trim().is_empty() {
                None
            } else {
                serde_json::from_str(&next_tjson).ok()
            },
        };

        Ok(BatchPushOutcome {
            license_key: key,
            saved_count,
            last_seq: final_seq,
            license_meta,
            should_notify_realtime: saved_count > 0 || has_tenant_meta,
        })
    }

    pub fn reset_license(
        &self,
        license_key: &str,
        delete_license_meta: bool,
    ) -> Result<ResetOutcome, StorageError> {
        let key = normalize_license_key(license_key);
        let now_iso = Utc::now().to_rfc3339();
        let mut deleted_count: i64 = 0;

        if let Some(shard_lock) = self.get_or_open_shard(&key, false)? {
            let shard = shard_lock.lock().map_err(|_| StorageError::Poisoned)?;
            deleted_count = shard.execute("DELETE FROM omnicanal_records", [])? as i64;
        }

        let cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        let license_meta = if delete_license_meta {
            cat.execute(
                "DELETE FROM omnicanal_licenses WHERE license_key = ?1",
                params![key],
            )?;
            None
        } else {
            cat.execute(
                "UPDATE omnicanal_licenses SET last_seq = 0, records_count = 0, updated_at_iso = ?2 WHERE license_key = ?1",
                params![key, now_iso],
            )?;
            drop(cat);
            self.get_license_meta(&key)?
        };

        Ok(ResetOutcome {
            deleted_count,
            license_meta,
        })
    }

    /// Inserta registros directamente durante la importación desde `pb_data/data.db`,
    /// preservando `seq` y `last_seq`.
    pub fn upsert_imported_license_and_records(
        &self,
        license_key: &str,
        canonical_tenant_id: &str,
        slug: &str,
        tenant_json: &str,
        last_seq: i64,
        updated_at_iso: &str,
        records: &[(String, String, String, String, bool, i64, String)],
    ) -> Result<i64, StorageError> {
        let key = normalize_license_key(license_key);
        let shard_lock = self
            .get_or_open_shard(&key, true)?
            .expect("shard created when missing");

        let (inserted_count, max_seq, total_count) = {
            let mut shard = shard_lock.lock().map_err(|_| StorageError::Poisoned)?;
            let tx = shard.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let mut count = 0i64;
            let mut max_seq = last_seq;
            {
                let mut stmt = tx.prepare_cached(
                    "INSERT INTO omnicanal_records (sync_key, table_name, record_id, row_json, is_deleted, seq, updated_at_iso)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(sync_key) DO UPDATE SET
                       table_name = excluded.table_name,
                       record_id = excluded.record_id,
                       row_json = excluded.row_json,
                       is_deleted = excluded.is_deleted,
                       seq = MAX(omnicanal_records.seq, excluded.seq),
                       updated_at_iso = excluded.updated_at_iso",
                )?;
                for (sync_key, table_name, record_id, row_json, is_deleted, seq, upd) in records {
                    stmt.execute(params![
                        sync_key,
                        table_name,
                        record_id,
                        row_json,
                        if *is_deleted { 1i64 } else { 0i64 },
                        seq,
                        upd
                    ])?;
                    if *seq > max_seq {
                        max_seq = *seq;
                    }
                    count += 1;
                }
            }
            let total_count: i64 =
                tx.query_row("SELECT COUNT(*) FROM omnicanal_records", [], |r| r.get(0))?;
            tx.commit()?;
            (count, max_seq, total_count)
        };

        let cat = self.catalog.lock().map_err(|_| StorageError::Poisoned)?;
        cat.execute(
            "INSERT INTO omnicanal_licenses (license_key, canonical_tenant_id, slug, tenant_json, last_seq, records_count, updated_at_iso)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(license_key) DO UPDATE SET
               canonical_tenant_id = COALESCE(NULLIF(excluded.canonical_tenant_id, ''), omnicanal_licenses.canonical_tenant_id),
               slug = COALESCE(NULLIF(excluded.slug, ''), omnicanal_licenses.slug),
               tenant_json = COALESCE(NULLIF(excluded.tenant_json, ''), omnicanal_licenses.tenant_json),
               last_seq = MAX(omnicanal_licenses.last_seq, excluded.last_seq),
               records_count = excluded.records_count,
               updated_at_iso = excluded.updated_at_iso",
            params![
                key,
                canonical_tenant_id,
                slug,
                tenant_json,
                max_seq,
                total_count,
                updated_at_iso
            ],
        )?;

        Ok(inserted_count)
    }
}
