#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs, io::{self, BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    thread, time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
#[cfg(windows)]
mod notifications;

struct Backend(Child);

impl Drop for Backend {
    fn drop(&mut self) {
        // EOF asks Node to close SQLite, event streams, previews and Codex runs.
        drop(self.0.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(8);
        while let Ok(None) = self.0.try_wait() {
            if Instant::now() >= deadline {
                let _ = self.0.kill();
                let _ = self.0.wait();
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
}

fn start(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let runtime = app.path().resource_dir()?.join("runtime");
    let data = app.path().app_local_data_dir()?;
    let development = app.config().identifier == "dev.unidea.devpilot.dev";
    if cfg!(debug_assertions) && !development {
        return Err(io::Error::other("Missing dev profile. Run start-desktop-dev.bat.").into());
    }
    let port = if development { 14244 } else { 14243 };
    fs::create_dir_all(&data)?;
    let mut command = Command::new(runtime.join(if cfg!(windows) { "node.exe" } else { "node" }));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let watching = cfg!(debug_assertions) && development;
    command.arg(if watching {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/desktop-dev.mjs")
    } else {
        runtime.join("desktop.mjs")
    });
    if development {
        command.arg("--dev");
    }
    let mut backend = Backend(command
        .current_dir(data)
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?);
    let output = backend.0.stdout.take().unwrap();
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        let mut reader = BufReader::new(output);
        for line in (&mut reader).lines().map_while(Result::ok) {
            if send.send(line).is_err() { break; }
        }
        let _ = io::copy(&mut reader, &mut io::sink());
    });
    let line = receive.recv_timeout(Duration::from_secs(30))?;
    let prefix = format!("http://127.0.0.1:{port}/launch/");
    let ticket = line.trim().strip_prefix(&prefix).unwrap_or("");
    if ticket.len() != 64 || !ticket.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(io::Error::other(format!("Local service failed to start. Check port {port} and workspace access.")).into());
    }
    let launch = Url::parse(line.trim())?;
    let origin = launch.origin();
    #[cfg(windows)]
    app.add_capability(tauri::ipc::CapabilityBuilder::new("activity-notifications")
        .window("main").local(false).remote(format!("http://127.0.0.1:{port}/*"))
        .permission("allow-desktop-notification"))?;
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(launch))
        .initialization_script(format!("if (window === window.top && location.origin === 'http://127.0.0.1:{port}' && {}) window.__devpilotNotify = args => window.__TAURI_INTERNALS__.invoke('desktop_notification', args);", cfg!(windows)))
        .title(if development { "DevPilot Dev" } else { "DevPilot" })
        .inner_size(1400.0, 900.0)
        .min_inner_size(800.0, 540.0)
        .disable_drag_drop_handler()
        .on_navigation(move |url| url.origin() == origin)
        .build()?;
    if watching {
        thread::spawn(move || {
            for message in receive {
                if message == "reload" {
                    let _ = window.reload();
                } else if let Some(ticket) = message.strip_prefix(&prefix) {
                    if ticket.len() == 64 && ticket.bytes().all(|c| c.is_ascii_hexdigit()) {
                        if let Ok(url) = Url::parse(&message) {
                            let _ = window.navigate(url);
                        }
                    }
                }
            }
        });
    }
    app.manage(Mutex::new(Some(backend)));
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.invoke_handler(tauri::generate_handler![notifications::desktop_notification]);
    let app = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            if let Err(error) = start(app) {
                rfd::MessageDialog::new()
                    .set_title("DevPilot could not start")
                    .set_description(error.to_string())
                    .set_level(rfd::MessageLevel::Error)
                    .show();
                return Err(error);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Could not initialize DevPilot");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<Mutex<Option<Backend>>>() {
                drop(state.lock().unwrap().take());
            }
        }
    });
}
