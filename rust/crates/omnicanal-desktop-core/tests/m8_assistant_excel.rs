use omnicanal_desktop_core::assistant::{
    self, AskAudioParams, AskTextParams, AssistantIntent, GetAssistantConfigParams,
    SaveAssistantConfigParams,
};
use omnicanal_desktop_core::auth::{login_local, LoginParams};
use omnicanal_desktop_core::excel;
use omnicanal_desktop_core::native_dialogs;
use omnicanal_desktop_core::updater;
use omnicanal_desktop_core::DesktopEngine;
use serde_json::Value;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

fn temp_file(ext: &str) -> PathBuf {
    std::env::temp_dir().join(format!("omni-m8-test-{}.{}", Uuid::new_v4(), ext))
}

fn login_admin(engine: &DesktopEngine) {
    login_local(
        engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");
}

fn write_minimal_two_sheet_xlsx(path: &Path) {
    let file = File::create(path).expect("create xlsx");
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default();

    zip.start_file("xl/sharedStrings.xml", opts).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
  <si><t>SKU</t></si>
  <si><t>Modelo</t></si>
  <si><t>BOT-001</t></si>
  <si><t>Bota Rodeo</t></si>
</sst>"#,
    )
    .unwrap();

    zip.start_file("xl/workbook.xml", opts).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Catalogo" sheetId="1" r:id="rId1"/>
    <sheet name="Precios" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>"#,
    )
    .unwrap();

    zip.start_file("xl/_rels/workbook.xml.rels", opts).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>"#,
    )
    .unwrap();

    zip.start_file("xl/worksheets/sheet1.xml", opts).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
    <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>
  </sheetData>
</worksheet>"#,
    )
    .unwrap();

    zip.start_file("xl/worksheets/sheet2.xml", opts).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>SKU</t></is></c><c r="B1" t="inlineStr"><is><t>Precio</t></is></c></row>
    <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="n"><v>1850</v></c></row>
  </sheetData>
</worksheet>"#,
    )
    .unwrap();

    zip.finish().unwrap();
}

#[tokio::test]
async fn assistant_config_and_offline_local_fallback() {
    let db_path = temp_file("db");
    let engine = DesktopEngine::open_at_path(&db_path).expect("open temp db");
    login_admin(&engine);

    // 1. Sin claves guardadas en DB
    let cfg_empty = assistant::get_config(
        &engine,
        &GetAssistantConfigParams {
            tenant_id: Some("eskinboots".into()),
        },
    )
    .expect("get_config initial");
    assert!(!cfg_empty.configured);
    assert_eq!(cfg_empty.source, "none");

    // 2. Offline_local sin claves para stock y ventas
    let stock_resp = assistant::ask_text(
        &engine,
        &AskTextParams {
            tenant_id: Some("eskinboots".into()),
            warehouse_id: Some("main".into()),
            text: "cuanto stock hay de botas".into(),
        },
    )
    .await
    .expect("ask_text stock offline");
    assert!(stock_resp.ok);
    assert_eq!(stock_resp.mode, "offline_local");
    assert_eq!(stock_resp.intent, AssistantIntent::StockQuery);

    let sales_resp = assistant::ask_text(
        &engine,
        &AskTextParams {
            tenant_id: Some("eskinboots".into()),
            warehouse_id: Some("main".into()),
            text: "dame el resumen de ventas".into(),
        },
    )
    .await
    .expect("ask_text sales offline");
    assert!(sales_resp.ok);
    assert_eq!(sales_resp.mode, "offline_local");
    assert_eq!(sales_resp.intent, AssistantIntent::SalesReport);

    // También ask_audio sin claves cae en offline_local
    let audio_resp = assistant::ask_audio(
        &engine,
        &AskAudioParams {
            tenant_id: Some("eskinboots".into()),
            warehouse_id: Some("main".into()),
            audio_base64: String::new(),
            mime_type: None,
            prompt_text: None,
        },
    )
    .await
    .expect("ask_audio offline");
    assert!(audio_resp.ok);
    assert_eq!(audio_resp.mode, "offline_local");

    // 3. Guardar clave gsk_* selecciona automáticamente Groq
    let saved = assistant::save_config(
        &engine,
        &SaveAssistantConfigParams {
            tenant_id: Some("eskinboots".into()),
            provider: None,
            api_key: Some(Some("gsk_test_1234567890".into())),
            groq_api_key: None,
            model: None,
        },
    )
    .expect("save_config groq");
    assert_eq!(saved.provider, "groq");
    assert!(saved.configured);
    assert!(saved.has_groq_key);
    assert_eq!(saved.source, "tenant_db");

    let _ = std::fs::remove_file(&db_path);
}

#[test]
fn updater_parse_latest_yml_and_semver() {
    let yml = r#"
version: 0.3.7
files:
  - url: Omnicanal-POS-Setup-0.3.7.exe
    sha512: abc123==
    size: 10485760
path: Omnicanal-POS-Setup-0.3.7.exe
sha512: abc123==
releaseDate: '2026-12-18T12:00:00.000Z'
"#;
    let parsed = updater::parse_latest_yml(yml, "https://example.ts.net/app-updates/latest.yml")
        .expect("parse_latest_yml");
    assert_eq!(parsed.version, "0.3.7");
    assert_eq!(parsed.path, "Omnicanal-POS-Setup-0.3.7.exe");
    assert_eq!(parsed.sha512.as_deref(), Some("abc123=="));
    assert_eq!(
        parsed.release_date.as_deref(),
        Some("2026-12-18T12:00:00.000Z")
    );

    let nested_only = "version: \"1.2.0\"\nfiles:\n  - url: app-1.2.0.exe\n    sha512: xyz==\n";
    let parsed2 = updater::parse_latest_yml(nested_only, "https://example.ts.net/latest.yml")
        .expect("parse nested url");
    assert_eq!(parsed2.version, "1.2.0");
    assert_eq!(parsed2.path, "app-1.2.0.exe");
    assert_eq!(parsed2.sha512.as_deref(), Some("xyz=="));

    assert!(updater::parse_latest_yml("version: 0.3.7\n", "https://x/latest.yml").is_none());

    assert!(updater::is_newer_semver("0.3.7", "0.3.6"));
    assert!(updater::is_newer_semver("v0.4.0", "0.3.9"));
    assert!(updater::is_newer_semver("0.3.7", "0.3.7-rc.1"));
    assert!(!updater::is_newer_semver("0.3.6", "0.3.6"));
    assert!(!updater::is_newer_semver("0.3.5", "0.3.6"));
    assert!(!updater::is_newer_semver("0.3.7-rc.1", "0.3.7"));
}

#[test]
fn excel_parses_two_sheet_xlsx_and_quoted_csv() {
    let xlsx_path = temp_file("xlsx");
    write_minimal_two_sheet_xlsx(&xlsx_path);

    let wb = excel::parse_excel_file(xlsx_path.to_str().unwrap(), None);
    assert!(wb.ok, "parse xlsx error: {:?}", wb.error);
    assert_eq!(wb.sheet_names, vec!["Catalogo", "Precios"]);
    let s1 = wb.active_sheet_data.expect("sheet1 data");
    assert_eq!(s1.sheet_name, "Catalogo");
    assert_eq!(s1.headers, vec!["SKU", "Modelo"]);
    assert_eq!(s1.rows.len(), 1);
    assert_eq!(s1.rows[0][0], Value::String("BOT-001".into()));
    assert_eq!(s1.rows[0][1], Value::String("Bota Rodeo".into()));

    let wb2 = excel::parse_excel_file(xlsx_path.to_str().unwrap(), Some("Precios"));
    assert!(wb2.ok);
    assert!(wb2.sheet_names.is_empty());
    let s2 = wb2.active_sheet_data.expect("sheet2 data");
    assert_eq!(s2.sheet_name, "Precios");
    assert_eq!(s2.headers, vec!["SKU", "Precio"]);
    assert_eq!(s2.rows[0][0], Value::String("BOT-001".into()));
    assert_eq!(s2.rows[0][1], serde_json::json!(1850));

    let csv_path = temp_file("csv");
    std::fs::write(
        &csv_path,
        "SKU,Nombre,Precio\n\"BOOT-01\",\"Bota \"\"Vaquera\"\", Café\",1450.5\n",
    )
    .unwrap();
    let csv_wb = excel::parse_excel_file(csv_path.to_str().unwrap(), None);
    assert!(csv_wb.ok);
    let csv_sheet = csv_wb.active_sheet_data.expect("csv sheet");
    assert_eq!(csv_sheet.headers, vec!["SKU", "Nombre", "Precio"]);
    assert_eq!(csv_sheet.rows.len(), 1);
    assert_eq!(csv_sheet.rows[0][0], Value::String("BOOT-01".into()));
    assert_eq!(
        csv_sheet.rows[0][1],
        Value::String("Bota \"Vaquera\", Café".into())
    );
    assert_eq!(csv_sheet.rows[0][2], Value::String("1450.5".into()));

    let _ = std::fs::remove_file(&xlsx_path);
    let _ = std::fs::remove_file(&csv_path);
}

#[test]
fn native_dialogs_save_script_and_filter() {
    let filter = native_dialogs::build_filter("Archivos CSV", &["csv"], true);
    assert_eq!(filter, "Archivos CSV|*.csv|Todos los Archivos|*.*");
    assert_eq!(
        native_dialogs::build_filter("Imágenes", &["png", "jpg"], false),
        "Imágenes|*.png;*.jpg"
    );

    let script = native_dialogs::build_save_file_script(
        "Exportar 'Catálogo'",
        "catalogo-meta.csv",
        &filter,
    );
    assert!(script.contains("System.Windows.Forms.SaveFileDialog"));
    assert!(script.contains("$d.OverwritePrompt = $true"));
    assert!(script.contains("'Exportar ''Catálogo'''"));
    assert!(script.contains("'catalogo-meta.csv'"));
    assert!(script.contains("'Archivos CSV|*.csv|Todos los Archivos|*.*'"));
}
