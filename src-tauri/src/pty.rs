use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PtyOutputPayload {
    pub id: String,
    pub data: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PtyExitPayload {
    pub id: String,
    pub exit_code: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SystemInfo {
    pub os: String,
    pub default_shell: String,
    pub home_dir: Option<String>,
}

struct PtySession {
    writer: mpsc::Sender<Vec<u8>>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

/// Sessions by tab id. A restarted tab reuses its id, so each insertion gets a
/// generation that lets the previous reader thread leave its successor alone.
struct SessionRegistry<T> {
    sessions: HashMap<String, (u64, T)>,
    next_generation: u64,
}

impl<T> Default for SessionRegistry<T> {
    fn default() -> Self {
        Self {
            sessions: HashMap::new(),
            next_generation: 0,
        }
    }
}

impl<T> SessionRegistry<T> {
    /// Returns the new generation and the displaced session, which the caller must kill.
    fn insert(&mut self, id: String, value: T) -> (u64, Option<T>) {
        self.next_generation += 1;
        let generation = self.next_generation;
        let displaced = self.sessions.insert(id, (generation, value));
        (generation, displaced.map(|(_, value)| value))
    }

    fn is_superseded(&self, id: &str, generation: u64) -> bool {
        self.sessions.get(id).is_some_and(|(current, _)| *current != generation)
    }

    fn remove_if_generation(&mut self, id: &str, generation: u64) -> Option<T> {
        if self.sessions.get(id)?.0 != generation {
            return None;
        }
        self.remove(id)
    }

    fn remove(&mut self, id: &str) -> Option<T> {
        self.sessions.remove(id).map(|(_, value)| value)
    }

    fn get(&self, id: &str) -> Option<&T> {
        self.sessions.get(id).map(|(_, value)| value)
    }

    fn ids(&self) -> Vec<String> {
        self.sessions.keys().cloned().collect()
    }
}

/// Writes queued input on a dedicated thread: a program that stops reading blocks
/// only that thread, and input stays in order. The thread ends when the sender drops.
fn spawn_writer(mut writer: Box<dyn Write + Send>) -> mpsc::Sender<Vec<u8>> {
    let (sender, receiver) = mpsc::channel::<Vec<u8>>();
    thread::spawn(move || {
        for data in receiver {
            if let Err(e) = writer.write_all(&data).and_then(|_| writer.flush()) {
                eprintln!("Failed to write to PTY: {}", e);
                break;
            }
        }
    });
    sender
}

#[derive(Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<SessionRegistry<PtySession>>>,
}

impl PtyManager {
    pub fn new() -> Self {
        Self::default()
    }
}

fn get_default_shell_path() -> String {
    #[cfg(target_os = "windows")]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string())
    }
}

#[tauri::command]
pub fn get_system_info() -> Result<SystemInfo, String> {
    let os = std::env::consts::OS.to_string();
    let default_shell = get_default_shell_path();
    let home_dir = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).ok();

    Ok(SystemInfo {
        os,
        default_shell,
        home_dir,
    })
}

#[tauri::command]
pub fn pty_create(
    app: AppHandle,
    state: State<'_, PtyManager>,
    id: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let pty_system = native_pty_system();
    let size = PtySize {
        rows: if rows > 0 { rows } else { 24 },
        cols: if cols > 0 { cols } else { 80 },
        pixel_width: 0,
        pixel_height: 0,
    };

    let pair = pty_system
        .openpty(size)
        .map_err(|e| format!("Failed to open PTY: {}", e))?;

    let shell = get_default_shell_path();
    let mut cmd = CommandBuilder::new(&shell);

    // Start as a login shell so ~/.zprofile etc. restore PATH (npm, brew...)
    #[cfg(not(target_os = "windows"))]
    cmd.arg("-l");

    // Common terminal environment variables
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");

    if let Some(ref dir) = cwd {
        let path = Path::new(dir);
        if !path.is_dir() {
            return Err(format!("Working directory does not exist: {}", dir));
        }
        cmd.cwd(path);
    }

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn command '{}': {}", shell, e))?;

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Failed to clone PTY reader: {}", e))?;

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to take PTY writer: {}", e))?;

    let master = pair.master;

    let session = PtySession {
        writer: spawn_writer(writer),
        master,
        child,
    };

    let (generation, displaced) = state.sessions.lock().unwrap().insert(id.clone(), session);
    if let Some(mut old) = displaced {
        let _ = old.child.kill();
    }

    // Spawn reader thread
    let app_handle = app.clone();
    let session_id = id.clone();
    let sessions_map = Arc::clone(&state.sessions);

    thread::spawn(move || {
        let mut buf = [0u8; 4096];
        // Bytes of a multibyte char split across two reads (e.g. '─' = E2 94 80).
        let mut pending: Vec<u8> = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) => {
                    // EOF reached
                    break;
                }
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let text = take_utf8_prefix(&mut pending);
                    if text.is_empty() {
                        continue;
                    }
                    let payload = PtyOutputPayload {
                        id: session_id.clone(),
                        data: text,
                    };
                    let _ = app_handle.emit("pty-output", payload);
                }
                Err(_) => {
                    // Read error / process exit
                    break;
                }
            }
        }

        // Clean up session if still present. A replaced session stays silent so its
        // exit is not attributed to the tab's new process.
        {
            let mut sessions = sessions_map.lock().unwrap();
            if sessions.is_superseded(&session_id, generation) {
                return;
            }
            sessions.remove_if_generation(&session_id, generation);
        }

        let exit_payload = PtyExitPayload {
            id: session_id,
            exit_code: None,
        };
        let _ = app_handle.emit("pty-exit", exit_payload);
    });

    Ok(())
}

/// Drains `pending`, returning the decodable text and keeping only a trailing incomplete
/// UTF-8 sequence for the next read. Invalid bytes become U+FFFD.
fn take_utf8_prefix(pending: &mut Vec<u8>) -> String {
    let keep = match std::str::from_utf8(pending) {
        Ok(_) => 0,
        Err(e) if e.error_len().is_none() => pending.len() - e.valid_up_to(),
        Err(_) => 0,
    };
    let split = pending.len() - keep;
    let text = String::from_utf8_lossy(&pending[..split]).into_owned();
    pending.drain(..split);
    text
}

#[tauri::command]
pub fn pty_write(
    state: State<'_, PtyManager>,
    id: String,
    data: String,
) -> Result<(), String> {
    let sessions = state.sessions.lock().unwrap();
    let session = sessions
        .get(&id)
        .ok_or_else(|| format!("PTY session '{}' not found", id))?;
    session
        .writer
        .send(data.into_bytes())
        .map_err(|_| format!("Failed to write to PTY '{}': writer stopped", id))
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, PtyManager>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = state.sessions.lock().unwrap();
    if let Some(session) = sessions.get(&id) {
        let size = PtySize {
            rows: if rows > 0 { rows } else { 24 },
            cols: if cols > 0 { cols } else { 80 },
            pixel_width: 0,
            pixel_height: 0,
        };
        session
            .master
            .resize(size)
            .map_err(|e| format!("Failed to resize PTY: {}", e))?;
        Ok(())
    } else {
        Err(format!("PTY session '{}' not found", id))
    }
}

#[tauri::command]
pub fn pty_kill(
    state: State<'_, PtyManager>,
    id: String,
) -> Result<(), String> {
    let mut sessions = state.sessions.lock().unwrap();
    if let Some(mut session) = sessions.remove(&id) {
        let _ = session.child.kill();
        drop(session);
        Ok(())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub fn pty_list(state: State<'_, PtyManager>) -> Result<Vec<String>, String> {
    let sessions = state.sessions.lock().unwrap();
    Ok(sessions.ids())
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};
    use super::*;
    use std::fs;

    /// Reads until `marker` shows up, EOF or a time limit. A shell prompt can arrive
    /// in any number of chunks, so counting reads is not enough.
    fn read_until(mut reader: Box<dyn Read + Send>, marker: &str) -> String {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || {
            let mut buf = [0u8; 1024];
            while let Ok(n @ 1..) = reader.read(&mut buf) {
                if sender.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
        });
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut output = Vec::new();
        while !String::from_utf8_lossy(&output).contains(marker) {
            match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(chunk) => output.extend(chunk),
                Err(_) => break,
            }
        }
        String::from_utf8_lossy(&output).into_owned()
    }

    #[test]
    fn utf8_char_split_across_reads_is_not_corrupted() {
        let bytes = "a─b".as_bytes(); // '─' = E2 94 80
        let mut pending: Vec<u8> = Vec::new();
        let mut out = String::new();
        for chunk in [&bytes[..2], &bytes[2..3], &bytes[3..]] {
            pending.extend_from_slice(chunk);
            out.push_str(&take_utf8_prefix(&mut pending));
        }
        assert_eq!(out, "a─b");
        assert!(pending.is_empty());
    }

    #[test]
    fn invalid_utf8_is_replaced_not_held_back() {
        let mut pending = vec![b'a', 0xFF, b'b'];
        assert_eq!(take_utf8_prefix(&mut pending), "a\u{FFFD}b");
        assert!(pending.is_empty());
    }

    #[test]
    fn stale_generation_does_not_remove_new_session() {
        let mut registry = SessionRegistry::default();
        let (first, _) = registry.insert("a".into(), "one");
        registry.remove("a");
        registry.insert("a".into(), "two");
        assert_eq!(registry.remove_if_generation("a", first), None);
        assert_eq!(registry.get("a"), Some(&"two"));
        assert!(registry.is_superseded("a", first));
    }

    #[test]
    fn current_generation_removes() {
        let mut registry = SessionRegistry::default();
        let (generation, _) = registry.insert("a".into(), "one");
        assert!(!registry.is_superseded("a", generation));
        assert_eq!(registry.remove_if_generation("a", generation), Some("one"));
        assert_eq!(registry.get("a"), None);
        // A killed session with no replacement still has to report its exit.
        assert!(!registry.is_superseded("a", generation));
    }

    #[test]
    fn insert_returns_displaced_value() {
        let mut registry = SessionRegistry::default();
        assert_eq!(registry.insert("a".into(), "one").1, None);
        assert_eq!(registry.insert("a".into(), "two").1, Some("one"));
        assert_eq!(registry.ids(), vec!["a".to_string()]);
    }

    #[test]
    fn generations_increase() {
        let mut registry = SessionRegistry::default();
        let (first, _) = registry.insert("a".into(), "one");
        let (second, _) = registry.insert("b".into(), "two");
        assert!(second > first);
    }

    /// Blocks every write until the gate is opened, then records it.
    struct GatedWriter {
        gate: mpsc::Receiver<()>,
        out: mpsc::Sender<Vec<u8>>,
    }

    impl Write for GatedWriter {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            let _ = self.gate.recv();
            let _ = self.out.send(buf.to_vec());
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn writer_queue_accepts_input_while_stalled_and_keeps_order() {
        let (gate_tx, gate) = mpsc::channel();
        let (out, written) = mpsc::channel();
        let queue = spawn_writer(Box::new(GatedWriter { gate, out }));
        for chunk in [b"1", b"2", b"3"] {
            queue.send(chunk.to_vec()).expect("queueing must not fail");
        }
        assert!(written.try_recv().is_err());
        drop(gate_tx);
        drop(queue);
        let chunks: Vec<Vec<u8>> = written.iter().collect();
        assert_eq!(chunks.concat(), b"123");
    }

    #[test]
    fn test_system_info() {
        let info = get_system_info().expect("system info should succeed");
        assert!(!info.os.is_empty());
        assert!(!info.default_shell.is_empty());
    }

    #[test]
    fn test_pty_lifecycle_direct() {
        let pty_system = native_pty_system();
        let size = PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        };

        let pair = pty_system.openpty(size).expect("openpty must succeed");
        let shell = get_default_shell_path();
        let cmd = CommandBuilder::new(&shell);

        let mut child = pair.slave.spawn_command(cmd).expect("spawn command must succeed");
        assert!(child.process_id().is_some());

        let mut writer = pair.master.take_writer().expect("take_writer must succeed");
        let reader = pair.master.try_clone_reader().expect("clone_reader must succeed");

        // Write command and newline
        writer.write_all(b"echo 'PTY_TEST_OK'\n").expect("write must succeed");
        writer.flush().expect("flush must succeed");

        // Resize
        let new_size = PtySize {
            rows: 40,
            cols: 120,
            pixel_width: 0,
            pixel_height: 0,
        };
        pair.master.resize(new_size).expect("resize must succeed");

        // Read output until expected marker or timeout
        let output = read_until(reader, "PTY_TEST_OK");

        assert!(
            output.contains("PTY_TEST_OK"),
            "Expected output to contain 'PTY_TEST_OK', got: {}",
            output
        );

        let _ = child.kill();
    }

    #[test]
    fn test_pty_cwd_with_spaces_and_unicode() {
        let temp_dir = std::env::temp_dir().join("trunks_spike_test_espacio y acento ñ");
        let _ = fs::create_dir_all(&temp_dir);

        let pty_system = native_pty_system();
        let size = PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        };

        let pair = pty_system.openpty(size).expect("openpty must succeed");
        let shell = get_default_shell_path();
        let mut cmd = CommandBuilder::new(&shell);
        cmd.cwd(&temp_dir);

        let mut child = pair.slave.spawn_command(cmd).expect("spawn with unicode cwd must succeed");
        let mut writer = pair.master.take_writer().expect("take_writer must succeed");
        let reader = pair.master.try_clone_reader().expect("clone_reader must succeed");

        writer.write_all(b"pwd\n").expect("write must succeed");
        writer.flush().expect("flush must succeed");

        let output = read_until(reader, "trunks_spike_test_espacio y acento ñ");

        let _ = child.kill();
        let _ = fs::remove_dir_all(&temp_dir);

        assert!(
            output.contains("trunks_spike_test_espacio y acento ñ"),
            "Expected output to contain unicode cwd, got: {}",
            output
        );
    }
}
