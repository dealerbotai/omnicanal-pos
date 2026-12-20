use clap::Parser;
use omnicanal_sync_server::import_pb::import_from_pocketbase_db;
use omnicanal_sync_server::server::{build_router, AppState};
use omnicanal_sync_server::storage::ShardedSyncStore;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tracing::{info, warn};

#[derive(Debug, Parser)]
#[command(
    name = "omnicanal-sync-server",
    about = "Servidor nativo sharded de sincronización delta para Omnicanal ERP & POS"
)]
struct CliArgs {
    /// Dirección y puerto de escucha HTTP (ej. 0.0.0.0:4580)
    #[arg(long, env = "OMNICANAL_SYNC_BIND", default_value = "0.0.0.0:4580")]
    bind: String,

    /// Token compartido (cabecera x-bridge-token / Authorization Bearer)
    #[arg(long, env = "OMNICANAL_SYNC_TOKEN", default_value = "")]
    token: String,

    /// Directorio donde residen catalog.db y shards/*.db
    #[arg(long, env = "OMNICANAL_SYNC_DATA_DIR", default_value = "./sync_data")]
    data_dir: PathBuf,

    /// Directorio público para servir /app-updates y /botas sin token
    #[arg(long, env = "OMNICANAL_PUBLIC_DIR", default_value = "./pb_public")]
    public_dir: PathBuf,

    /// Ruta opcional a pb_data/data.db de PocketBase para migrar historial a shards
    #[arg(long)]
    import_pb_data: Option<PathBuf>,

    /// Si se activa junto con --import-pb-data, migra y termina sin iniciar el servidor HTTP
    #[arg(long, default_value_t = false)]
    import_only: bool,
}

fn resolve_hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "omnicanal-rust-sync".to_string())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "omnicanal_sync_server=info,tower_http=warn".into()),
        )
        .init();

    let args = CliArgs::parse();
    let store = Arc::new(ShardedSyncStore::open(&args.data_dir)?);

    if let Some(ref pb_path) = args.import_pb_data {
        if pb_path.exists() {
            info!("Importando historial desde PocketBase: {}", pb_path.display());
            let summary = import_from_pocketbase_db(&store, pb_path)?;
            info!(
                "Importación completada: {} licencias, {} registros.",
                summary.licenses_imported, summary.records_imported
            );
        } else {
            warn!(
                "No se encontró archivo PocketBase en {}; omitiendo importación.",
                pb_path.display()
            );
        }
        if args.import_only {
            return Ok(());
        }
    }

    let hostname = resolve_hostname();
    let state = AppState::new(Arc::clone(&store), args.token, hostname);
    let app = build_router(state, Some(args.public_dir));

    let addr: SocketAddr = args.bind.parse()?;
    info!("Omnicanal Rust Sync Engine escuchando en http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    Ok(())
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    info!("Señal de apagado recibida; cerrando servidor limpiamente.");
}
