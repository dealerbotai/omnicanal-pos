use thiserror::Error;

#[derive(Debug, Error)]
pub enum DesktopError {
    #[error("{0}")]
    Business(String),
    #[error("No autenticado: inicia sesión para continuar")]
    Unauthorized,
    #[error("Permiso denegado: requiere {0}")]
    Forbidden(String),
    #[error("Error SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Error I/O: {0}")]
    Io(#[from] std::io::Error),
    #[error("Error JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Error de red: {0}")]
    Network(String),
    #[error("Error de impresión directa: {0}")]
    Print(#[from] omnicanal_print::PrintError),
    #[error("Bloqueo interno envenenado")]
    Poisoned,
}
