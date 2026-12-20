pub mod admin_dashboard;
pub mod assistant;
pub mod audit;
pub mod auth;
pub mod biometric;
pub mod channels;
pub mod codi;
pub mod customers;
pub mod db;
pub mod direct_print;
pub mod error;
pub mod excel;
pub mod export;
pub mod hr;
pub mod import;
pub mod inventory;
pub mod labels;
pub mod laundry;
pub mod licenses;
pub mod native_dialogs;
pub mod passwords;
pub mod permissions;
pub mod production;
pub mod products;
pub mod purchases;
pub mod reports;
pub mod sales;
pub mod sessions;
pub mod suppliers;
pub mod sync_client;
pub mod system;
pub mod tannery;
pub mod technical_sheets;
pub mod tickets;
pub mod transfers;
pub mod updater;
pub mod warehouses;

use crate::auth::AuthSession;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub use error::DesktopError;

/// Estado raíz del motor nativo de escritorio (Tauri v2 Olas 1–4 — Hitos M5–M8).
pub struct DesktopEngine {
    pub db_path: PathBuf,
    pub conn: Mutex<Connection>,
    pub session: Mutex<Option<AuthSession>>,
    pub http_client: reqwest::Client,
    pub codi_mock: Mutex<codi::MockPeyState>,
    pub biometric_state: Mutex<biometric::BiometricRuntimeState>,
    pub updater_state: Mutex<updater::UpdaterRuntimeState>,
}

impl DesktopEngine {
    pub fn open_default() -> Result<Arc<Self>, DesktopError> {
        let path = db::resolve_default_pos_db_path();
        Self::open_at_path(path)
    }

    pub fn open_at_path(db_path: impl AsRef<Path>) -> Result<Arc<Self>, DesktopError> {
        let db_path = db_path.as_ref().to_path_buf();
        let conn = db::open_and_migrate_pos_db(&db_path)?;
        let http_client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .build()
            .map_err(|e| DesktopError::Network(e.to_string()))?;
        Ok(Arc::new(Self {
            db_path,
            conn: Mutex::new(conn),
            session: Mutex::new(None),
            http_client,
            codi_mock: Mutex::new(codi::MockPeyState::default()),
            biometric_state: Mutex::new(biometric::BiometricRuntimeState::default()),
            updater_state: Mutex::new(updater::UpdaterRuntimeState::default()),
        }))
    }
}
