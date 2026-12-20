use serde::{Deserialize, Serialize};
use std::io::Write;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;
use thiserror::Error;

fn default_timeout_ms() -> u64 {
    4000
}

fn default_tcp_port() -> u16 {
    9100
}

#[derive(Debug, Error)]
pub enum PrintError {
    #[error("Impresora o destino inválido: {0}")]
    InvalidTarget(String),
    #[error("Error de transporte I/O: {0}")]
    Io(#[from] std::io::Error),
    #[error("Error Win32 Spooler: {0}")]
    WinSpool(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PrintTarget {
    Winspool {
        #[serde(alias = "printerName")]
        printer_name: String,
    },
    Tcp {
        host: String,
        #[serde(default = "default_tcp_port")]
        port: u16,
        #[serde(default = "default_timeout_ms", alias = "timeoutMs")]
        timeout_ms: u64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPrinterInfo {
    pub name: String,
    pub port_name: String,
    pub driver_name: String,
    pub is_default: bool,
    pub is_network: bool,
}

pub fn list_system_printers() -> Result<Vec<SystemPrinterInfo>, PrintError> {
    #[cfg(windows)]
    {
        win32_impl::list_printers()
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

pub fn send_raw_bytes(
    target: &PrintTarget,
    job_title: &str,
    data: &[u8],
) -> Result<usize, PrintError> {
    if data.is_empty() {
        return Ok(0);
    }
    match target {
        PrintTarget::Tcp {
            host,
            port,
            timeout_ms,
        } => {
            let trimmed = host.trim();
            if trimmed.is_empty() {
                return Err(PrintError::InvalidTarget("Host TCP vacío".into()));
            }
            let addr: SocketAddr = format!("{trimmed}:{port}")
                .to_socket_addrs()?
                .next()
                .ok_or_else(|| {
                    PrintError::InvalidTarget(format!("No se pudo resolver {trimmed}:{port}"))
                })?;
            let timeout = Duration::from_millis((*timeout_ms).max(500));
            let mut stream = TcpStream::connect_timeout(&addr, timeout)?;
            stream.set_write_timeout(Some(timeout))?;
            stream.write_all(data)?;
            stream.flush()?;
            Ok(data.len())
        }
        PrintTarget::Winspool { printer_name } => {
            let trimmed = printer_name.trim();
            if trimmed.is_empty() {
                return Err(PrintError::InvalidTarget("Nombre de impresora vacío".into()));
            }
            #[cfg(windows)]
            {
                win32_impl::write_raw(trimmed, job_title, data)
            }
            #[cfg(not(windows))]
            {
                let _ = job_title;
                Err(PrintError::WinSpool(
                    "Win32 Spooler solo está disponible en Windows".into(),
                ))
            }
        }
    }
}

#[cfg(windows)]
mod win32_impl {
    use super::{PrintError, SystemPrinterInfo};
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::ptr;

    type HANDLE = *mut core::ffi::c_void;
    const PRINTER_ENUM_LOCAL: u32 = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x0000_0004;
    const PRINTER_ATTRIBUTE_NETWORK: u32 = 0x0000_0010;

    #[repr(C)]
    struct DOC_INFO_1W {
        p_doc_name: *mut u16,
        p_output_file: *mut u16,
        p_datatype: *mut u16,
    }

    #[repr(C)]
    struct PRINTER_INFO_2W {
        p_server_name: *mut u16,
        p_printer_name: *mut u16,
        p_share_name: *mut u16,
        p_port_name: *mut u16,
        p_driver_name: *mut u16,
        p_comment: *mut u16,
        p_location: *mut u16,
        p_dev_mode: *mut core::ffi::c_void,
        p_sep_file: *mut u16,
        p_print_processor: *mut u16,
        p_datatype: *mut u16,
        p_parameters: *mut u16,
        p_security_descriptor: *mut core::ffi::c_void,
        attributes: u32,
        priority: u32,
        default_priority: u32,
        start_time: u32,
        until_time: u32,
        status: u32,
        c_jobs: u32,
        average_ppm: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(
            pPrinterName: *mut u16,
            phPrinter: *mut HANDLE,
            pDefault: *mut core::ffi::c_void,
        ) -> i32;
        fn ClosePrinter(hPrinter: HANDLE) -> i32;
        fn StartDocPrinterW(hPrinter: HANDLE, Level: u32, pDocInfo: *const DOC_INFO_1W) -> u32;
        fn EndDocPrinter(hPrinter: HANDLE) -> i32;
        fn StartPagePrinter(hPrinter: HANDLE) -> i32;
        fn EndPagePrinter(hPrinter: HANDLE) -> i32;
        fn WritePrinter(
            hPrinter: HANDLE,
            pBuf: *const core::ffi::c_void,
            cbBuf: u32,
            pcWritten: *mut u32,
        ) -> i32;
        fn EnumPrintersW(
            Flags: u32,
            Name: *mut u16,
            Level: u32,
            pPrinterEnum: *mut u8,
            cbBuf: u32,
            pcbNeeded: *mut u32,
            pcReturned: *mut u32,
        ) -> i32;
        fn GetDefaultPrinterW(pszBuffer: *mut u16, pcchBuffer: *mut u32) -> i32;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsString::from(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    unsafe fn wide_ptr_to_string(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        let mut len = 0usize;
        while *p.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(p, len);
        OsString::from_wide(slice).to_string_lossy().into_owned()
    }

    fn get_default_printer_name() -> Option<String> {
        unsafe {
            let mut needed: u32 = 0;
            GetDefaultPrinterW(ptr::null_mut(), &mut needed);
            if needed == 0 {
                return None;
            }
            let mut buf = vec![0u16; needed as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut needed) != 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let name = OsString::from_wide(&buf[..end])
                    .to_string_lossy()
                    .into_owned();
                if !name.trim().is_empty() {
                    return Some(name);
                }
            }
            None
        }
    }

    pub fn list_printers() -> Result<Vec<SystemPrinterInfo>, PrintError> {
        let default_name = get_default_printer_name();
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        unsafe {
            let mut needed: u32 = 0;
            let mut returned: u32 = 0;
            EnumPrintersW(flags, ptr::null_mut(), 2, ptr::null_mut(), 0, &mut needed, &mut returned);
            if needed == 0 {
                return Ok(Vec::new());
            }
            let mut buffer = vec![0u8; needed as usize];
            let ok = EnumPrintersW(
                flags,
                ptr::null_mut(),
                2,
                buffer.as_mut_ptr(),
                needed,
                &mut needed,
                &mut returned,
            );
            if ok == 0 {
                return Err(PrintError::WinSpool(format!(
                    "EnumPrintersW falló (código {})",
                    GetLastError()
                )));
            }

            let infos = std::slice::from_raw_parts(
                buffer.as_ptr() as *const PRINTER_INFO_2W,
                returned as usize,
            );
            let mut out = Vec::with_capacity(infos.len());
            for info in infos {
                let name = wide_ptr_to_string(info.p_printer_name);
                if name.is_empty() {
                    continue;
                }
                let port_name = wide_ptr_to_string(info.p_port_name);
                let driver_name = wide_ptr_to_string(info.p_driver_name);
                let is_default = default_name
                    .as_ref()
                    .map(|d| d.eq_ignore_ascii_case(&name))
                    .unwrap_or(false);
                let is_network = (info.attributes & PRINTER_ATTRIBUTE_NETWORK) != 0;
                out.push(SystemPrinterInfo {
                    name,
                    port_name,
                    driver_name,
                    is_default,
                    is_network,
                });
            }
            out.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
            Ok(out)
        }
    }

    struct PrinterGuard(HANDLE);
    impl Drop for PrinterGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    ClosePrinter(self.0);
                }
            }
        }
    }

    pub fn write_raw(printer_name: &str, job_title: &str, data: &[u8]) -> Result<usize, PrintError> {
        let mut wide_name = to_wide_null(printer_name);
        let mut wide_doc = to_wide_null(job_title);
        let mut wide_raw = to_wide_null("RAW");

        unsafe {
            let mut handle: HANDLE = ptr::null_mut();
            if OpenPrinterW(wide_name.as_mut_ptr(), &mut handle, ptr::null_mut()) == 0
                || handle.is_null()
            {
                return Err(PrintError::WinSpool(format!(
                    "No se pudo abrir impresora '{}' (código {})",
                    printer_name,
                    GetLastError()
                )));
            }
            let _guard = PrinterGuard(handle);

            let doc_info = DOC_INFO_1W {
                p_doc_name: wide_doc.as_mut_ptr(),
                p_output_file: ptr::null_mut(),
                p_datatype: wide_raw.as_mut_ptr(),
            };

            let job_id = StartDocPrinterW(handle, 1, &doc_info as *const DOC_INFO_1W);
            if job_id == 0 {
                return Err(PrintError::WinSpool(format!(
                    "StartDocPrinterW falló (código {})",
                    GetLastError()
                )));
            }

            if StartPagePrinter(handle) == 0 {
                let err = GetLastError();
                EndDocPrinter(handle);
                return Err(PrintError::WinSpool(format!(
                    "StartPagePrinter falló (código {err})"
                )));
            }

            let mut total_written = 0usize;
            while total_written < data.len() {
                let remaining = &data[total_written..];
                let chunk_len = remaining.len().min(u32::MAX as usize) as u32;
                let mut written: u32 = 0;
                if WritePrinter(
                    handle,
                    remaining.as_ptr() as *const core::ffi::c_void,
                    chunk_len,
                    &mut written,
                ) == 0
                {
                    let err = GetLastError();
                    EndPagePrinter(handle);
                    EndDocPrinter(handle);
                    return Err(PrintError::WinSpool(format!(
                        "WritePrinter falló (código {err})"
                    )));
                }
                if written == 0 {
                    EndPagePrinter(handle);
                    EndDocPrinter(handle);
                    return Err(PrintError::WinSpool(
                        "WritePrinter escribió 0 bytes antes de completar el trabajo".into(),
                    ));
                }
                total_written += written as usize;
            }

            EndPagePrinter(handle);
            EndDocPrinter(handle);
            Ok(total_written)
        }
    }
}
