use std::collections::HashMap;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
use futures_util::stream::{FuturesUnordered, StreamExt};
use grammers_client::client::{LoginToken, PasswordToken};
use grammers_client::media::Uploaded;
use grammers_client::message::InputMessage;
use grammers_client::{Client, SignInError};
use grammers_mtsender::{InvocationError, SenderPool, SenderPoolFatHandle};
use grammers_session::Session;
use grammers_session::types::{PeerId, PeerRef};
use grammers_tl_types as tl;
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, BufWriter};
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::compression::{compress_and_split_file, decompress_and_join_chunks};
use crate::db::{AppDatabase, AppSession};
use crate::models::{
    AppSettings, AuthPhase, BootstrapState, DialogSummary, MANIFEST_PREFIX,
    TelegramManifestCaption, TransferChunkRecord, TransferRecord, UserSummary, WsEvent,
};
use crate::ws::WsHub;

const MTPROTO_PART_BYTES: usize = 512 * 1024; // 512 KiB
const BIG_FILE_THRESHOLD: u64 = 10 * 1024 * 1024; // 10 MiB
const UPLOAD_WORKERS: usize = 4;

struct ActiveConnection {
    client: Client,
    handle: SenderPoolFatHandle,
    runner_task: JoinHandle<()>,
    session: Arc<AppSession>,
}

struct PendingAuth {
    phone: String,
    login_token: Option<LoginToken>,
    password_token: Option<PasswordToken>,
}

pub type UploadProgressHook = Arc<dyn Fn(f64, f64, &str) + Send + Sync>;

pub struct TelegramManager {
    db: AppDatabase,
    ws: WsHub,
    conn: RwLock<Option<ActiveConnection>>,
    auth_phase: RwLock<AuthPhase>,
    current_user: RwLock<Option<UserSummary>>,
    two_fa_hint: RwLock<Option<String>>,
    pending_auth: Mutex<Option<PendingAuth>>,
    cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    dialog_titles: RwLock<HashMap<i64, String>>,
}

impl TelegramManager {
    pub fn new(db: AppDatabase, ws: WsHub) -> Arc<Self> {
        let mut initial_titles = HashMap::new();
        initial_titles.insert(0, "Saved Messages".to_string());
        if let Ok(settings) = db.get_settings()
            && settings.target_peer_id != 0
            && !settings.target_peer_title.trim().is_empty()
        {
            initial_titles.insert(settings.target_peer_id, settings.target_peer_title);
        }

        Arc::new(Self {
            db,
            ws,
            conn: RwLock::new(None),
            auth_phase: RwLock::new(AuthPhase::NeedsApi),
            current_user: RwLock::new(None),
            two_fa_hint: RwLock::new(None),
            pending_auth: Mutex::new(None),
            cancel_flags: Mutex::new(HashMap::new()),
            dialog_titles: RwLock::new(initial_titles),
        })
    }

    pub async fn try_restore_session(&self) {
        let Ok(Some(creds)) = self.db.get_credentials() else {
            *self.auth_phase.write().await = AuthPhase::NeedsApi;
            return;
        };

        if !creds.authorized {
            *self.auth_phase.write().await = AuthPhase::NeedsApi;
            return;
        }

        *self.auth_phase.write().await = AuthPhase::Connecting;
        self.emit_auth_update(None).await;

        match self.connect_client(creds.api_id).await {
            Ok(client) => match client.is_authorized().await {
                Ok(true) => {
                    let user = match client.get_me().await {
                        Ok(me) => {
                            let u = UserSummary {
                                id: me.id().bot_api_dialog_id().unwrap_or_default(),
                                first_name: me.first_name().unwrap_or("Telegram User").to_string(),
                                username: me.username().map(|s| s.to_string()),
                                phone: creds.phone.clone(),
                            };
                            let _ = self.db.set_authorized_user(
                                u.id,
                                &u.first_name,
                                u.username.as_deref(),
                            );
                            u
                        }
                        Err(_) => UserSummary {
                            id: creds.user_id.unwrap_or_default(),
                            first_name: creds
                                .first_name
                                .unwrap_or_else(|| "Telegram User".to_string()),
                            username: creds.username,
                            phone: creds.phone,
                        },
                    };
                    *self.current_user.write().await = Some(user);
                    *self.auth_phase.write().await = AuthPhase::Authorized;
                    self.ws
                        .emit_log("info", "Restored Telegram MTProto session from SQLite.");
                    self.emit_auth_update(None).await;
                }
                Ok(false) => {
                    *self.auth_phase.write().await = AuthPhase::NeedsApi;
                    self.emit_auth_update(Some(
                        "Saved session expired. Please request a fresh login code.".to_string(),
                    ))
                    .await;
                }
                Err(err) => {
                    // Keep cached authorized user details if network is temporarily offline.
                    *self.auth_phase.write().await = AuthPhase::NeedsApi;
                    self.ws
                        .emit_log("warn", format!("Session check failed: {err}"));
                    self.emit_auth_update(Some(format!(
                        "Could not verify Telegram session: {err}"
                    )))
                    .await;
                }
            },
            Err(err) => {
                *self.auth_phase.write().await = AuthPhase::NeedsApi;
                self.emit_auth_update(Some(err)).await;
            }
        }
    }

    async fn disconnect_existing(&self) {
        let existing = self.conn.write().await.take();
        if let Some(conn) = existing {
            conn.handle.quit();
            let _ = conn.runner_task.await;
        }
    }

    async fn connect_client(&self, api_id: i32) -> Result<Client, String> {
        self.disconnect_existing().await;
        let session = Arc::new(AppSession::open(self.db.clone())?);
        let SenderPool { runner, handle, .. } = SenderPool::new(Arc::clone(&session), api_id);
        let client = Client::new(handle.clone());
        let runner_task = tokio::spawn(async move {
            runner.run().await;
        });

        *self.conn.write().await = Some(ActiveConnection {
            client: client.clone(),
            handle,
            runner_task,
            session,
        });
        Ok(client)
    }

    async fn active_client(&self) -> Result<(Client, Arc<AppSession>), String> {
        let guard = self.conn.read().await;
        let conn = guard
            .as_ref()
            .ok_or_else(|| "Telegram MTProto client is not connected".to_string())?;
        Ok((conn.client.clone(), Arc::clone(&conn.session)))
    }

    pub async fn get_bootstrap_state(&self) -> Result<BootstrapState, String> {
        let auth_phase = self.auth_phase.read().await.clone();
        let mtproto_connected = self.conn.read().await.is_some();
        let user = self.current_user.read().await.clone();
        let two_fa_hint = self.two_fa_hint.read().await.clone();
        let credentials = self.db.get_credentials_summary()?;
        let settings = self.db.get_settings()?;
        let transfers = self.db.list_transfers(None)?;
        let cloud_files: Vec<TransferRecord> = transfers
            .iter()
            .filter(|t| t.kind == "upload" && t.status == "completed")
            .cloned()
            .collect();

        let mut dialogs = if auth_phase == AuthPhase::Authorized {
            self.list_dialogs().await.unwrap_or_else(|_| {
                vec![DialogSummary {
                    peer_id: 0,
                    title: "Saved Messages".to_string(),
                    kind: "saved".to_string(),
                    username: None,
                }]
            })
        } else {
            Vec::new()
        };

        if auth_phase == AuthPhase::Authorized
            && settings.target_peer_id != 0
            && !dialogs.iter().any(|d| d.peer_id == settings.target_peer_id)
        {
            dialogs.push(DialogSummary {
                peer_id: settings.target_peer_id,
                title: settings.target_peer_title.clone(),
                kind: "saved_default".to_string(),
                username: None,
            });
        }

        Ok(BootstrapState {
            auth_phase,
            credentials,
            user,
            two_fa_hint,
            mtproto_connected,
            ws_url: self.ws.url().to_string(),
            settings,
            transfers,
            cloud_files,
            dialogs,
        })
    }

    pub async fn save_api_and_request_code(
        &self,
        api_id: i32,
        api_hash: String,
        phone: String,
    ) -> Result<AuthPhase, String> {
        let api_hash = api_hash.trim().to_string();
        let phone = phone.trim().to_string();
        if api_id <= 0 {
            return Err("Telegram API ID must be a positive integer.".to_string());
        }
        if api_hash.len() < 16 {
            return Err("Telegram API Hash appears invalid.".to_string());
        }
        if !phone.starts_with('+') || phone.len() < 7 {
            return Err("Enter phone number in international format (e.g. +14155550132).".to_string());
        }

        self.db.save_credentials(api_id, &api_hash, &phone)?;
        *self.auth_phase.write().await = AuthPhase::Connecting;
        self.emit_auth_update(None).await;

        let client = self.connect_client(api_id).await?;
        let token = client
            .request_login_code(&phone, &api_hash)
            .await
            .map_err(|e| {
                format!("Failed to request Telegram login code: {e}")
            })?;

        *self.pending_auth.lock().await = Some(PendingAuth {
            phone,
            login_token: Some(token),
            password_token: None,
        });

        *self.two_fa_hint.write().await = None;
        *self.auth_phase.write().await = AuthPhase::AwaitingCode;
        self.ws
            .emit_log("info", "Telegram login code sent. Waiting for verification code.");
        self.emit_auth_update(None).await;
        Ok(AuthPhase::AwaitingCode)
    }

    pub async fn submit_login_code(&self, code: String) -> Result<AuthPhase, String> {
        let code = code.trim().to_string();
        if code.is_empty() {
            return Err("Verification code cannot be empty.".to_string());
        }

        let (client, _) = self.active_client().await?;
        let mut pending_guard = self.pending_auth.lock().await;
        let pending = pending_guard
            .as_mut()
            .ok_or_else(|| "No active login request. Request a login code first.".to_string())?;
        let token = pending
            .login_token
            .take()
            .ok_or_else(|| "Login code token expired. Request a new code.".to_string())?;
        let phone = pending.phone.clone();

        match client.sign_in(&token, &code).await {
            Ok(user) => {
                let summary = UserSummary {
                    id: user.id().bot_api_dialog_id().unwrap_or_default(),
                    first_name: user.first_name().unwrap_or("Telegram User").to_string(),
                    username: user.username().map(|s| s.to_string()),
                    phone,
                };
                self.db.set_authorized_user(
                    summary.id,
                    &summary.first_name,
                    summary.username.as_deref(),
                )?;
                *pending_guard = None;
                *self.two_fa_hint.write().await = None;
                *self.current_user.write().await = Some(summary);
                *self.auth_phase.write().await = AuthPhase::Authorized;
                self.ws
                    .emit_log("info", "Signed in to Telegram MTProto successfully.");
                self.emit_auth_update(None).await;
                Ok(AuthPhase::Authorized)
            }
            Err(SignInError::PasswordRequired(pw_token)) => {
                let hint = pw_token.hint().map(|s| s.to_string());
                pending.password_token = Some(pw_token);
                *self.two_fa_hint.write().await = hint;
                *self.auth_phase.write().await = AuthPhase::AwaitingPassword;
                self.emit_auth_update(None).await;
                Ok(AuthPhase::AwaitingPassword)
            }
            Err(SignInError::InvalidCode) => {
                pending.login_token = Some(token);
                Err("Invalid verification code. Please check Telegram and try again.".to_string())
            }
            Err(SignInError::SignUpRequired) => {
                Err("This phone number is not registered on Telegram yet. Register in the official Telegram app first.".to_string())
            }
            Err(err) => {
                pending.login_token = Some(token);
                Err(format!("Sign-in failed: {err}"))
            }
        }
    }

    pub async fn submit_2fa_password(&self, password: String) -> Result<AuthPhase, String> {
        let (client, _) = self.active_client().await?;
        let mut pending_guard = self.pending_auth.lock().await;
        let pending = pending_guard
            .as_mut()
            .ok_or_else(|| "No pending 2FA session found.".to_string())?;
        let pw_token = pending
            .password_token
            .take()
            .ok_or_else(|| "2FA token missing. Please restart login.".to_string())?;
        let phone = pending.phone.clone();

        match client.check_password(pw_token, password.as_bytes()).await {
            Ok(user) => {
                let summary = UserSummary {
                    id: user.id().bot_api_dialog_id().unwrap_or_default(),
                    first_name: user.first_name().unwrap_or("Telegram User").to_string(),
                    username: user.username().map(|s| s.to_string()),
                    phone,
                };
                self.db.set_authorized_user(
                    summary.id,
                    &summary.first_name,
                    summary.username.as_deref(),
                )?;
                *pending_guard = None;
                *self.two_fa_hint.write().await = None;
                *self.current_user.write().await = Some(summary);
                *self.auth_phase.write().await = AuthPhase::Authorized;
                self.ws
                    .emit_log("info", "2FA verified. Cloud Drive ready.");
                self.emit_auth_update(None).await;
                Ok(AuthPhase::Authorized)
            }
            Err(SignInError::InvalidPassword(retry_token)) => {
                pending.password_token = Some(retry_token);
                Err("Incorrect 2FA password.".to_string())
            }
            Err(err) => Err(format!("2FA verification failed: {err}")),
        }
    }

    pub async fn logout(&self, clear_credentials: bool) -> Result<(), String> {
        if let Ok((client, _)) = self.active_client().await {
            let _ = client.sign_out().await;
        }
        self.disconnect_existing().await;
        self.db.clear_authorization(clear_credentials)?;
        *self.pending_auth.lock().await = None;
        *self.current_user.write().await = None;
        *self.two_fa_hint.write().await = None;
        *self.auth_phase.write().await = AuthPhase::NeedsApi;
        self.ws.emit_log("info", "Signed out from Telegram.");
        self.emit_auth_update(None).await;
        Ok(())
    }

    pub async fn list_dialogs(&self) -> Result<Vec<DialogSummary>, String> {
        let (client, _) = self.active_client().await?;
        let mut results = vec![DialogSummary {
            peer_id: 0,
            title: "Saved Messages".to_string(),
            kind: "saved".to_string(),
            username: None,
        }];

        let mut iter = client.iter_dialogs();
        while let Some(dialog) = iter
            .next()
            .await
            .map_err(|e| format!("Failed listing Telegram chats: {e}"))?
        {
            let peer = dialog.peer();
            let Some(peer_id) = peer.id().bot_api_dialog_id() else {
                continue;
            };
            let title = peer.name().unwrap_or("Untitled Chat").to_string();
            let kind = match peer {
                grammers_client::peer::Peer::User(_) => "user",
                grammers_client::peer::Peer::Group(_) => "group",
                grammers_client::peer::Peer::Channel(_) => "channel",
                grammers_client::peer::Peer::Community(_) => "community",
            }
            .to_string();

            results.push(DialogSummary {
                peer_id,
                title,
                kind,
                username: peer.username().map(|s| s.to_string()),
            });
            if results.len() >= 40 {
                break;
            }
        }

        {
            let mut cache = self.dialog_titles.write().await;
            for dialog in &results {
                cache.insert(dialog.peer_id, dialog.title.clone());
            }
        }

        Ok(results)
    }

    async fn resolve_peer_title(
        &self,
        peer_id: i64,
        passed_title: Option<&str>,
        settings: &AppSettings,
    ) -> String {
        if peer_id == 0 {
            return "Saved Messages".to_string();
        }
        if let Some(title) = passed_title.map(str::trim).filter(|s| !s.is_empty()) {
            self.dialog_titles
                .write()
                .await
                .insert(peer_id, title.to_string());
            return title.to_string();
        }
        if let Some(cached) = self.dialog_titles.read().await.get(&peer_id).cloned()
            && !cached.trim().is_empty()
        {
            return cached;
        }
        if self.list_dialogs().await.is_ok()
            && let Some(cached) = self.dialog_titles.read().await.get(&peer_id).cloned()
            && !cached.trim().is_empty()
        {
            return cached;
        }
        if peer_id == settings.target_peer_id && !settings.target_peer_title.trim().is_empty() {
            return settings.target_peer_title.clone();
        }
        format!("Chat {peer_id}")
    }

    async fn resolve_peer_ref(&self, target_peer_id: i64) -> Result<PeerRef, String> {
        if target_peer_id == 0 {
            return Ok(PeerId::self_user().to_ambient_ref());
        }
        let (_, session) = self.active_client().await?;
        let peer_id = PeerId::from_bot_api_dialog_id(target_peer_id)
            .ok_or_else(|| format!("Invalid Telegram peer id: {target_peer_id}"))?;
        let peer_ref = session
            .peer_ref(peer_id)
            .await
            .map_err(|e| format!("Failed reading peer cache: {e}"))?
            .unwrap_or_else(|| peer_id.to_ambient_ref());
        Ok(peer_ref)
    }

    pub async fn start_upload(
        self: &Arc<Self>,
        source_path: String,
        target_peer_id: Option<i64>,
        target_peer_title: Option<String>,
    ) -> Result<TransferRecord, String> {
        let (client, peer_ref, source, staging_dir, max_chunk_bytes, mut transfer, cancel) =
            self.prepare_upload(source_path, target_peer_id, target_peer_title, None)
                .await?;
        let initial_record = transfer.clone();

        let mgr = Arc::clone(self);
        tokio::spawn(async move {
            let outcome = mgr
                .execute_upload(
                    client,
                    peer_ref,
                    &mut transfer,
                    source,
                    staging_dir.clone(),
                    max_chunk_bytes,
                    Arc::clone(&cancel),
                    None,
                )
                .await;
            mgr.finalize_upload(&mut transfer, &staging_dir, &cancel, outcome)
                .await;
        });

        Ok(initial_record)
    }

    pub async fn upload_file_and_wait(
        self: &Arc<Self>,
        source_path: String,
        target_peer_id: Option<i64>,
        target_peer_title: Option<String>,
        display_name: Option<String>,
        external_cancel: Arc<AtomicBool>,
        progress_hook: Option<UploadProgressHook>,
    ) -> Result<TransferRecord, String> {
        let (client, peer_ref, source, staging_dir, max_chunk_bytes, mut transfer, cancel) =
            self.prepare_upload(
                source_path,
                target_peer_id,
                target_peer_title,
                display_name,
            )
            .await?;

        // Bridge job cancellation to the transfer cancel flag while upload executes.
        let bridge_stop = Arc::new(AtomicBool::new(false));
        let bridge_handle = {
            let ext = Arc::clone(&external_cancel);
            let inner = Arc::clone(&cancel);
            let stop = Arc::clone(&bridge_stop);
            tokio::spawn(async move {
                while !stop.load(Ordering::Relaxed) {
                    if ext.load(Ordering::Relaxed) {
                        inner.store(true, Ordering::Relaxed);
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
            })
        };

        let outcome = self
            .execute_upload(
                client,
                peer_ref,
                &mut transfer,
                source,
                staging_dir.clone(),
                max_chunk_bytes,
                Arc::clone(&cancel),
                progress_hook,
            )
            .await;

        bridge_stop.store(true, Ordering::Relaxed);
        bridge_handle.abort();

        self.finalize_upload(&mut transfer, &staging_dir, &cancel, outcome.clone())
            .await;

        match outcome {
            Ok(()) => Ok(transfer),
            Err(err) => Err(err),
        }
    }

    async fn prepare_upload(
        &self,
        source_path: String,
        target_peer_id: Option<i64>,
        target_peer_title: Option<String>,
        display_name: Option<String>,
    ) -> Result<
        (
            Client,
            PeerRef,
            PathBuf,
            PathBuf,
            u64,
            TransferRecord,
            Arc<AtomicBool>,
        ),
        String,
    > {
        let (client, _) = self.active_client().await?;
        let settings = self.db.get_settings()?;
        let peer_id = target_peer_id.unwrap_or(settings.target_peer_id);
        let peer_title = self
            .resolve_peer_title(peer_id, target_peer_title.as_deref(), &settings)
            .await;
        let peer_ref = self.resolve_peer_ref(peer_id).await?;

        let source = PathBuf::from(&source_path);
        let metadata = tokio::fs::metadata(&source)
            .await
            .map_err(|e| format!("Unable to access file {}: {e}", source.display()))?;
        if !metadata.is_file() {
            return Err("Selected path is not a regular file.".to_string());
        }

        let raw_name = display_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                source
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("archive.bin")
                    .to_string()
            });
        let file_name = raw_name.replace(['/', '\\'], "__");
        let original_size = metadata.len();
        let transfer_id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();

        let transfer = TransferRecord {
            id: transfer_id.clone(),
            kind: "upload".to_string(),
            file_name,
            source_path: Some(source_path),
            dest_path: None,
            original_size,
            compressed_size: 0,
            compression_level: settings.compression_level,
            chunk_count: 1,
            completed_chunks: 0,
            status: "compressing".to_string(),
            progress: 0.0,
            bytes_transferred: 0,
            speed_bps: 0.0,
            stage_label: "Compressing & splitting to 1.9 GB volumes...".to_string(),
            sha256: None,
            peer_id,
            peer_title,
            error: None,
            created_at: now.clone(),
            updated_at: now,
            chunks: Vec::new(),
        };

        self.db.upsert_transfer(&transfer)?;
        self.ws.emit(&WsEvent::TransferUpdated {
            transfer: transfer.clone(),
        });

        let cancel = Arc::new(AtomicBool::new(false));
        self.cancel_flags
            .lock()
            .await
            .insert(transfer_id.clone(), Arc::clone(&cancel));

        let staging_dir = PathBuf::from(&settings.staging_dir).join(&transfer_id);
        let max_chunk_bytes = settings.chunk_size_mib.saturating_mul(1024 * 1024);

        Ok((
            client,
            peer_ref,
            source,
            staging_dir,
            max_chunk_bytes,
            transfer,
            cancel,
        ))
    }

    async fn finalize_upload(
        &self,
        transfer: &mut TransferRecord,
        staging_dir: &PathBuf,
        cancel: &Arc<AtomicBool>,
        outcome: Result<(), String>,
    ) {
        let _ = tokio::fs::remove_dir_all(staging_dir).await;
        self.cancel_flags.lock().await.remove(&transfer.id);

        match outcome {
            Ok(()) => {
                transfer.status = "completed".to_string();
                transfer.progress = 100.0;
                transfer.speed_bps = 0.0;
                transfer.stage_label = format!(
                    "Uploaded {} chunk(s) to {}",
                    transfer.chunk_count, transfer.peer_title
                );
                transfer.updated_at = Utc::now().to_rfc3339();
                let _ = self.db.upsert_transfer(transfer);
                self.ws.emit(&WsEvent::TransferUpdated {
                    transfer: transfer.clone(),
                });
                self.ws.emit_log(
                    "info",
                    format!(
                        "Uploaded {} ({} chunk(s)).",
                        transfer.file_name, transfer.chunk_count
                    ),
                );
            }
            Err(err) => {
                transfer.status = if cancel.load(Ordering::Relaxed) {
                    "cancelled".to_string()
                } else {
                    "failed".to_string()
                };
                transfer.speed_bps = 0.0;
                transfer.stage_label = transfer.status.clone();
                transfer.error = Some(err.clone());
                transfer.updated_at = Utc::now().to_rfc3339();
                let _ = self.db.upsert_transfer(transfer);
                self.ws.emit(&WsEvent::TransferUpdated {
                    transfer: transfer.clone(),
                });
                self.ws.emit_log(
                    "error",
                    format!("Upload failed for {}: {err}", transfer.file_name),
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn execute_upload(
        &self,
        client: Client,
        peer_ref: PeerRef,
        transfer: &mut TransferRecord,
        source: PathBuf,
        staging_dir: PathBuf,
        max_chunk_bytes: u64,
        cancel: Arc<AtomicBool>,
        progress_hook: Option<UploadProgressHook>,
    ) -> Result<(), String> {
        let ws = self.ws.clone();
        let transfer_id = transfer.id.clone();
        let last_emit = Arc::new(Mutex::new(Instant::now()));
        let compress_start = Instant::now();

        let split = compress_and_split_file(
            source,
            staging_dir,
            transfer.file_name.clone(),
            max_chunk_bytes,
            transfer.compression_level,
            Arc::clone(&cancel),
            {
                let ws = ws.clone();
                let transfer_id = transfer_id.clone();
                let last_emit = Arc::clone(&last_emit);
                let progress_hook = progress_hook.clone();
                move |processed, total, compressed_so_far| {
                    if let Ok(mut guard) = last_emit.try_lock()
                        && guard.elapsed() >= Duration::from_millis(120)
                    {
                        *guard = Instant::now();
                        let elapsed = compress_start.elapsed().as_secs_f64().max(0.05);
                        let pct = if total == 0 {
                            100.0
                        } else {
                            (processed as f64 / total as f64) * 35.0
                        };
                        let speed_bps = processed as f64 / elapsed;
                        let stage = "Compressing & splitting into <=1.9 GB parts...";
                        ws.emit(&WsEvent::TransferProgress {
                            transfer_id: transfer_id.clone(),
                            kind: "upload".to_string(),
                            status: "compressing".to_string(),
                            stage_label: stage.to_string(),
                            progress: pct,
                            bytes_transferred: processed,
                            total_bytes: total,
                            compressed_size: compressed_so_far,
                            speed_bps,
                            chunk_index: 0,
                            chunk_count: 1,
                        });
                        if let Some(hook) = &progress_hook {
                            hook(pct, speed_bps, stage);
                        }
                    }
                }
            },
        )
        .await?;

        transfer.original_size = split.original_size;
        transfer.compressed_size = split.total_compressed_size;
        transfer.chunk_count = split.chunks.len();
        transfer.sha256 = Some(split.source_sha256.clone());
        transfer.status = "uploading".to_string();
        transfer.progress = 35.0;
        transfer.stage_label = format!("Uploading {} chunk(s) via MTProto...", split.chunks.len());
        transfer.chunks = split
            .chunks
            .iter()
            .map(|c| TransferChunkRecord {
                id: format!("{}-{}", transfer.id, c.index),
                transfer_id: transfer.id.clone(),
                chunk_index: c.index,
                chunk_name: c.file_name.clone(),
                chunk_size: c.compressed_size,
                sha256: c.sha256.clone(),
                telegram_message_id: None,
                peer_id: transfer.peer_id,
                status: "pending".to_string(),
            })
            .collect();
        transfer.updated_at = Utc::now().to_rfc3339();
        self.db.upsert_transfer(transfer)?;
        self.ws.emit(&WsEvent::TransferUpdated {
            transfer: transfer.clone(),
        });

        let total_upload_bytes = split.total_compressed_size.max(1);
        let uploaded_across_chunks = Arc::new(AtomicU64::new(0));
        let upload_start = Instant::now();

        for (idx, chunk) in split.chunks.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("Transfer cancelled".to_string());
            }

            transfer.chunks[idx].status = "uploading".to_string();
            transfer.stage_label = format!(
                "Uploading part {}/{} ({})...",
                idx + 1,
                transfer.chunk_count,
                chunk.file_name
            );
            transfer.updated_at = Utc::now().to_rfc3339();
            let _ = self.db.upsert_transfer(transfer);

            let uploaded_file = upload_disk_file_with_progress(
                &client,
                &chunk.path,
                &chunk.file_name,
                Arc::clone(&cancel),
                {
                    let ws = self.ws.clone();
                    let transfer_id = transfer.id.clone();
                    let uploaded_across_chunks = Arc::clone(&uploaded_across_chunks);
                    let total_compressed = split.total_compressed_size;
                    let chunk_count = split.chunks.len();
                    let last_emit = Arc::clone(&last_emit);
                    let progress_hook = progress_hook.clone();
                    move |delta_bytes| {
                        let cumulative = uploaded_across_chunks
                            .fetch_add(delta_bytes, Ordering::Relaxed)
                            + delta_bytes;
                        if let Ok(mut guard) = last_emit.try_lock()
                            && guard.elapsed() >= Duration::from_millis(120)
                        {
                            *guard = Instant::now();
                            let elapsed = upload_start.elapsed().as_secs_f64().max(0.05);
                            let upload_ratio =
                                (cumulative as f64 / total_upload_bytes as f64).min(1.0);
                            let overall_pct = 35.0 + upload_ratio * 65.0;
                            let speed_bps = cumulative as f64 / elapsed;
                            let stage = format!(
                                "Uploading part {}/{} via MTProto",
                                idx + 1,
                                chunk_count
                            );
                            ws.emit(&WsEvent::TransferProgress {
                                transfer_id: transfer_id.clone(),
                                kind: "upload".to_string(),
                                status: "uploading".to_string(),
                                stage_label: stage.clone(),
                                progress: overall_pct,
                                bytes_transferred: cumulative,
                                total_bytes: total_compressed,
                                compressed_size: total_compressed,
                                speed_bps,
                                chunk_index: idx,
                                chunk_count,
                            });
                            if let Some(hook) = &progress_hook {
                                hook(overall_pct, speed_bps, &stage);
                            }
                        }
                    }
                },
            )
            .await?;

            let manifest = TelegramManifestCaption {
                app: "telegram-mega".to_string(),
                version: 1,
                transfer_id: transfer.id.clone(),
                file_name: transfer.file_name.clone(),
                original_size: transfer.original_size,
                total_compressed_size: split.total_compressed_size,
                compression_level: transfer.compression_level,
                source_sha256: split.source_sha256.clone(),
                chunk_index: chunk.index,
                chunk_count: split.chunks.len(),
                chunk_name: chunk.file_name.clone(),
                chunk_size: chunk.compressed_size,
                chunk_sha256: chunk.sha256.clone(),
            };
            let caption = format!(
                "{}{}",
                MANIFEST_PREFIX,
                serde_json::to_string(&manifest).map_err(|e| e.to_string())?
            );

            let sent = send_media_with_retry(
                &client,
                peer_ref,
                InputMessage::new().text(caption).file(uploaded_file),
            )
            .await?;

            transfer.chunks[idx].telegram_message_id = Some(sent.id());
            transfer.chunks[idx].status = "completed".to_string();
            transfer.completed_chunks = idx + 1;
            transfer.bytes_transferred = uploaded_across_chunks.load(Ordering::Relaxed);
            transfer.progress =
                35.0 + ((idx + 1) as f64 / transfer.chunk_count as f64) * 65.0;
            transfer.updated_at = Utc::now().to_rfc3339();
            self.db.upsert_transfer(transfer)?;
            self.ws.emit(&WsEvent::TransferUpdated {
                transfer: transfer.clone(),
            });

            // Remove uploaded chunk from staging immediately to free disk space.
            let _ = tokio::fs::remove_file(&chunk.path).await;
        }

        Ok(())
    }

    pub async fn start_download(
        self: &Arc<Self>,
        source_transfer_id: String,
        dest_path: String,
    ) -> Result<TransferRecord, String> {
        let (client, _) = self.active_client().await?;
        let source_record = self
            .db
            .get_transfer(&source_transfer_id)?
            .ok_or_else(|| "Cloud file metadata not found in SQLite.".to_string())?;
        if source_record.chunks.is_empty() {
            return Err("No Telegram chunks recorded for this file.".to_string());
        }

        let peer_ref = self.resolve_peer_ref(source_record.peer_id).await?;
        let settings = self.db.get_settings()?;
        let transfer_id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();

        let mut download_record = TransferRecord {
            id: transfer_id.clone(),
            kind: "download".to_string(),
            file_name: source_record.file_name.clone(),
            source_path: Some(source_record.id.clone()),
            dest_path: Some(dest_path.clone()),
            original_size: source_record.original_size,
            compressed_size: source_record.compressed_size,
            compression_level: source_record.compression_level,
            chunk_count: source_record.chunk_count,
            completed_chunks: 0,
            status: "downloading".to_string(),
            progress: 0.0,
            bytes_transferred: 0,
            speed_bps: 0.0,
            stage_label: "Fetching Telegram file chunks...".to_string(),
            sha256: source_record.sha256.clone(),
            peer_id: source_record.peer_id,
            peer_title: source_record.peer_title.clone(),
            error: None,
            created_at: now.clone(),
            updated_at: now,
            chunks: source_record
                .chunks
                .iter()
                .map(|c| TransferChunkRecord {
                    id: format!("{}-{}", transfer_id, c.chunk_index),
                    transfer_id: transfer_id.clone(),
                    chunk_index: c.chunk_index,
                    chunk_name: c.chunk_name.clone(),
                    chunk_size: c.chunk_size,
                    sha256: c.sha256.clone(),
                    telegram_message_id: c.telegram_message_id,
                    peer_id: c.peer_id,
                    status: "pending".to_string(),
                })
                .collect(),
        };

        self.db.upsert_transfer(&download_record)?;
        self.ws.emit(&WsEvent::TransferUpdated {
            transfer: download_record.clone(),
        });

        let cancel = Arc::new(AtomicBool::new(false));
        self.cancel_flags
            .lock()
            .await
            .insert(transfer_id.clone(), Arc::clone(&cancel));

        let mgr = Arc::clone(self);
        let staging_dir = PathBuf::from(&settings.staging_dir).join(&transfer_id);

        tokio::spawn(async move {
            let outcome = mgr
                .execute_download(
                    client,
                    peer_ref,
                    &mut download_record,
                    staging_dir.clone(),
                    PathBuf::from(dest_path),
                    Arc::clone(&cancel),
                )
                .await;

            let _ = tokio::fs::remove_dir_all(&staging_dir).await;
            mgr.cancel_flags.lock().await.remove(&download_record.id);

            match outcome {
                Ok(()) => {
                    download_record.status = "completed".to_string();
                    download_record.progress = 100.0;
                    download_record.speed_bps = 0.0;
                    download_record.stage_label = "Downloaded & decompressed".to_string();
                    download_record.updated_at = Utc::now().to_rfc3339();
                    let _ = mgr.db.upsert_transfer(&download_record);
                    mgr.ws.emit(&WsEvent::TransferUpdated {
                        transfer: download_record.clone(),
                    });
                    mgr.ws.emit_log(
                        "info",
                        format!("Downloaded and restored {}.", download_record.file_name),
                    );
                }
                Err(err) => {
                    download_record.status = if cancel.load(Ordering::Relaxed) {
                        "cancelled".to_string()
                    } else {
                        "failed".to_string()
                    };
                    download_record.speed_bps = 0.0;
                    download_record.stage_label = download_record.status.clone();
                    download_record.error = Some(err.clone());
                    download_record.updated_at = Utc::now().to_rfc3339();
                    let _ = mgr.db.upsert_transfer(&download_record);
                    mgr.ws.emit(&WsEvent::TransferUpdated {
                        transfer: download_record.clone(),
                    });
                    mgr.ws.emit_log(
                        "error",
                        format!("Download failed for {}: {err}", download_record.file_name),
                    );
                }
            }
        });

        Ok(self
            .db
            .get_transfer(&transfer_id)?
            .expect("download transfer just inserted"))
    }

    async fn execute_download(
        &self,
        client: Client,
        peer_ref: PeerRef,
        transfer: &mut TransferRecord,
        staging_dir: PathBuf,
        dest_path: PathBuf,
        cancel: Arc<AtomicBool>,
    ) -> Result<(), String> {
        tokio::fs::create_dir_all(&staging_dir)
            .await
            .map_err(|e| format!("Failed creating staging dir: {e}"))?;

        let msg_ids: Vec<i32> = transfer
            .chunks
            .iter()
            .filter_map(|c| c.telegram_message_id)
            .collect();
        if msg_ids.len() != transfer.chunks.len() {
            return Err("Some chunk message IDs are missing.".to_string());
        }

        let messages = client
            .get_messages_by_id(peer_ref, &msg_ids)
            .await
            .map_err(|e| format!("Failed fetching Telegram messages: {e}"))?;

        let total_download_bytes = transfer.compressed_size.max(1);
        let mut cumulative: u64 = 0;
        let dl_start = Instant::now();
        let last_emit = Arc::new(Mutex::new(Instant::now()));
        let mut local_chunks: Vec<(PathBuf, String)> = Vec::with_capacity(transfer.chunks.len());

        for (idx, maybe_msg) in messages.into_iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("Transfer cancelled".to_string());
            }

            let msg = maybe_msg.ok_or_else(|| {
                format!(
                    "Telegram message {} for chunk {} no longer exists.",
                    msg_ids[idx],
                    idx + 1
                )
            })?;
            let media = msg
                .media()
                .ok_or_else(|| format!("Message {} has no file media.", msg.id()))?;

            let chunk_path = staging_dir.join(&transfer.chunks[idx].chunk_name);
            transfer.chunks[idx].status = "downloading".to_string();
            transfer.stage_label = format!(
                "Downloading part {}/{}...",
                idx + 1,
                transfer.chunk_count
            );
            let _ = self.db.upsert_transfer(transfer);

            let out_file = fs::File::create(&chunk_path)
                .await
                .map_err(|e| format!("Failed creating temp chunk file: {e}"))?;
            let mut writer = BufWriter::with_capacity(MTPROTO_PART_BYTES, out_file);
            let mut download_iter = client.iter_download(&media);

            while let Some(bytes) = download_iter
                .next()
                .await
                .map_err(|e| format!("Error downloading part {}: {e}", idx + 1))?
            {
                if cancel.load(Ordering::Relaxed) {
                    return Err("Transfer cancelled".to_string());
                }
                writer
                    .write_all(&bytes)
                    .await
                    .map_err(|e| format!("Failed writing temp chunk to disk: {e}"))?;

                cumulative += bytes.len() as u64;
                let mut guard = last_emit.lock().await;
                if guard.elapsed() >= Duration::from_millis(120) {
                    *guard = Instant::now();
                    let elapsed = dl_start.elapsed().as_secs_f64().max(0.05);
                    let pct = ((cumulative as f64 / total_download_bytes as f64).min(1.0)) * 75.0;
                    self.ws.emit(&WsEvent::TransferProgress {
                        transfer_id: transfer.id.clone(),
                        kind: "download".to_string(),
                        status: "downloading".to_string(),
                        stage_label: format!(
                            "Downloading part {}/{} to disk",
                            idx + 1,
                            transfer.chunk_count
                        ),
                        progress: pct,
                        bytes_transferred: cumulative,
                        total_bytes: total_download_bytes,
                        compressed_size: transfer.compressed_size,
                        speed_bps: cumulative as f64 / elapsed,
                        chunk_index: idx,
                        chunk_count: transfer.chunk_count,
                    });
                }
            }

            writer
                .flush()
                .await
                .map_err(|e| format!("Failed flushing temp chunk: {e}"))?;

            transfer.chunks[idx].status = "completed".to_string();
            transfer.completed_chunks = idx + 1;
            transfer.bytes_transferred = cumulative;
            transfer.updated_at = Utc::now().to_rfc3339();
            self.db.upsert_transfer(transfer)?;
            local_chunks.push((chunk_path, transfer.chunks[idx].sha256.clone()));
        }

        transfer.status = "decompressing".to_string();
        transfer.progress = 75.0;
        transfer.stage_label = "Verifying checksums & decompressing on disk...".to_string();
        transfer.updated_at = Utc::now().to_rfc3339();
        self.db.upsert_transfer(transfer)?;
        self.ws.emit(&WsEvent::TransferUpdated {
            transfer: transfer.clone(),
        });

        let decomp_start = Instant::now();
        let transfer_id = transfer.id.clone();
        let compressed_size = transfer.compressed_size;
        let chunk_count = transfer.chunk_count;
        let ws = self.ws.clone();
        let last_emit_decomp = Arc::clone(&last_emit);

        decompress_and_join_chunks(
            local_chunks,
            dest_path,
            transfer.original_size,
            transfer.sha256.clone(),
            cancel,
            move |written, expected| {
                if let Ok(mut guard) = last_emit_decomp.try_lock()
                    && guard.elapsed() >= Duration::from_millis(120)
                {
                    *guard = Instant::now();
                    let elapsed = decomp_start.elapsed().as_secs_f64().max(0.05);
                    let ratio = if expected == 0 {
                        1.0
                    } else {
                        (written as f64 / expected as f64).min(1.0)
                    };
                    ws.emit(&WsEvent::TransferProgress {
                        transfer_id: transfer_id.clone(),
                        kind: "download".to_string(),
                        status: "decompressing".to_string(),
                        stage_label: "Streaming Zstd decompression to filesystem...".to_string(),
                        progress: 75.0 + ratio * 25.0,
                        bytes_transferred: written,
                        total_bytes: expected,
                        compressed_size,
                        speed_bps: written as f64 / elapsed,
                        chunk_index: chunk_count.saturating_sub(1),
                        chunk_count,
                    });
                }
            },
        )
        .await?;

        Ok(())
    }

    pub async fn sync_cloud_files(
        &self,
        target_peer_id: Option<i64>,
        target_peer_title: Option<String>,
    ) -> Result<Vec<TransferRecord>, String> {
        let (client, _) = self.active_client().await?;
        let settings = self.db.get_settings()?;
        let peer_id = target_peer_id.unwrap_or(settings.target_peer_id);
        let peer_title = self
            .resolve_peer_title(peer_id, target_peer_title.as_deref(), &settings)
            .await;
        let peer_ref = self.resolve_peer_ref(peer_id).await?;

        let mut grouped: HashMap<String, (Vec<(TelegramManifestCaption, i32, String)>, String)> =
            HashMap::new();
        let mut iter = client.iter_messages(peer_ref).limit(200);
        while let Some(msg) = iter
            .next()
            .await
            .map_err(|e| format!("Failed scanning Telegram messages: {e}"))?
        {
            let text = msg.text();
            if let Some(json_part) = text.strip_prefix(MANIFEST_PREFIX)
                && let Ok(manifest) = serde_json::from_str::<TelegramManifestCaption>(json_part)
                && msg.media().is_some()
            {
                let created_at = msg.date().to_string();
                let entry = grouped
                    .entry(manifest.transfer_id.clone())
                    .or_insert_with(|| (Vec::new(), created_at.clone()));
                entry.0.push((manifest, msg.id(), created_at));
            }
        }

        for (transfer_id, (mut parts, created_at)) in grouped {
            parts.sort_by_key(|(m, _, _)| m.chunk_index);
            let Some((first, _, _)) = parts.first() else {
                continue;
            };
            if parts.len() != first.chunk_count {
                continue;
            }
            if self.db.get_transfer(&transfer_id)?.is_some() {
                continue;
            }

            let chunks = parts
                .iter()
                .map(|(m, msg_id, _)| TransferChunkRecord {
                    id: format!("{transfer_id}-{}", m.chunk_index),
                    transfer_id: transfer_id.clone(),
                    chunk_index: m.chunk_index,
                    chunk_name: m.chunk_name.clone(),
                    chunk_size: m.chunk_size,
                    sha256: m.chunk_sha256.clone(),
                    telegram_message_id: Some(*msg_id),
                    peer_id,
                    status: "completed".to_string(),
                })
                .collect();

            let record = TransferRecord {
                id: transfer_id,
                kind: "upload".to_string(),
                file_name: first.file_name.clone(),
                source_path: None,
                dest_path: None,
                original_size: first.original_size,
                compressed_size: first.total_compressed_size,
                compression_level: first.compression_level,
                chunk_count: first.chunk_count,
                completed_chunks: first.chunk_count,
                status: "completed".to_string(),
                progress: 100.0,
                bytes_transferred: first.total_compressed_size,
                speed_bps: 0.0,
                stage_label: format!("Synced from {peer_title}"),
                sha256: Some(first.source_sha256.clone()),
                peer_id,
                peer_title: peer_title.clone(),
                error: None,
                created_at: created_at.clone(),
                updated_at: Utc::now().to_rfc3339(),
                chunks,
            };
            self.db.upsert_transfer(&record)?;
        }

        let all = self.db.list_transfers(Some("upload"))?;
        Ok(all
            .into_iter()
            .filter(|t| t.status == "completed")
            .collect())
    }

    pub async fn cancel_transfer(&self, transfer_id: &str) -> Result<(), String> {
        if let Some(flag) = self.cancel_flags.lock().await.get(transfer_id) {
            flag.store(true, Ordering::Relaxed);
            self.ws
                .emit_log("info", format!("Cancellation requested for transfer {transfer_id}"));
        }
        Ok(())
    }

    pub fn backup_database(&self, dest_path: String) -> Result<u64, String> {
        let bytes = self.db.backup_to_path(Path::new(&dest_path))?;
        self.ws.emit_log(
            "info",
            format!("Created SQLite backup ({bytes} bytes) at {dest_path}."),
        );
        Ok(bytes)
    }

    pub async fn restore_database(&self, source_path: String) -> Result<BootstrapState, String> {
        if !self.cancel_flags.lock().await.is_empty() {
            return Err(
                "Active uploads or downloads are running. Cancel or wait for them before restoring the database."
                    .to_string(),
            );
        }

        self.disconnect_existing().await;
        self.db.restore_from_path(Path::new(&source_path))?;

        *self.pending_auth.lock().await = None;
        *self.current_user.write().await = None;
        *self.two_fa_hint.write().await = None;

        {
            let mut titles = self.dialog_titles.write().await;
            titles.clear();
            titles.insert(0, "Saved Messages".to_string());
            if let Ok(settings) = self.db.get_settings()
                && settings.target_peer_id != 0
                && !settings.target_peer_title.trim().is_empty()
            {
                titles.insert(settings.target_peer_id, settings.target_peer_title);
            }
        }

        self.ws.emit_log(
            "info",
            format!("Restored SQLite database from {source_path}. Reconnecting session..."),
        );

        self.try_restore_session().await;
        self.get_bootstrap_state().await
    }

    async fn emit_auth_update(&self, message: Option<String>) {
        let auth_phase = self.auth_phase.read().await.clone();
        let mtproto_connected = self.conn.read().await.is_some();
        let user = self.current_user.read().await.clone();
        let two_fa_hint = self.two_fa_hint.read().await.clone();
        self.ws.emit(&WsEvent::AuthUpdated {
            auth_phase,
            mtproto_connected,
            user,
            two_fa_hint,
            message,
        });
    }
}

async fn invoke_with_flood_retry<R>(
    client: &Client,
    request: &R,
    cancel: &AtomicBool,
) -> Result<R::Return, String>
where
    R: tl::RemoteCall,
{
    let mut attempts = 0;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err("Transfer cancelled".to_string());
        }
        match client.invoke(request).await {
            Ok(res) => return Ok(res),
            Err(InvocationError::Rpc(err)) if err.code == 420 || err.name == "FLOOD_WAIT" => {
                let wait_secs = err.value.unwrap_or(5).min(60) as u64 + 1;
                tokio::time::sleep(Duration::from_secs(wait_secs)).await;
            }
            Err(err) if attempts < 3 => {
                attempts += 1;
                tokio::time::sleep(Duration::from_millis(500 * attempts as u64)).await;
                if attempts == 3 {
                    return Err(format!("Telegram RPC failed: {err}"));
                }
            }
            Err(err) => return Err(format!("Telegram RPC failed: {err}")),
        }
    }
}

async fn send_media_with_retry(
    client: &Client,
    peer_ref: PeerRef,
    msg: InputMessage,
) -> Result<grammers_client::message::Message, String> {
    let mut attempts = 0;
    loop {
        match client.send_message(peer_ref, msg.clone()).await {
            Ok(sent) => return Ok(sent),
            Err(InvocationError::Rpc(err)) if err.code == 420 || err.name == "FLOOD_WAIT" => {
                let wait_secs = err.value.unwrap_or(5).min(60) as u64 + 1;
                tokio::time::sleep(Duration::from_secs(wait_secs)).await;
            }
            Err(_err) if attempts < 3 => {
                attempts += 1;
                tokio::time::sleep(Duration::from_millis(500 * attempts as u64)).await;
            }
            Err(err) => return Err(format!("Failed sending chunk message to Telegram: {err}")),
        }
    }
}

async fn upload_disk_file_with_progress<F>(
    client: &Client,
    path: &Path,
    name: &str,
    cancel: Arc<AtomicBool>,
    on_bytes: F,
) -> Result<Uploaded, String>
where
    F: Fn(u64) + Send + Sync + 'static,
{
    let mut file = fs::File::open(path)
        .await
        .map_err(|e| format!("Failed opening chunk file {}: {e}", path.display()))?;
    let size = file
        .seek(SeekFrom::End(0))
        .await
        .map_err(|e| format!("Failed reading chunk file size: {e}"))?;
    file.seek(SeekFrom::Start(0))
        .await
        .map_err(|e| format!("Failed rewinding chunk file: {e}"))?;

    let mut rand_bytes = [0u8; 8];
    getrandom::fill(&mut rand_bytes).map_err(|e| format!("RNG error: {e}"))?;
    let mut file_id = i64::from_le_bytes(rand_bytes);
    if file_id == 0 {
        file_id = 1;
    }

    let total_parts = (size as usize).div_ceil(MTPROTO_PART_BYTES).max(1) as i32;
    let is_big = size > BIG_FILE_THRESHOLD;
    let on_bytes = Arc::new(on_bytes);

    if is_big {
        struct StreamCursor {
            file: fs::File,
            next_part: i32,
        }
        let cursor = Arc::new(Mutex::new(StreamCursor { file, next_part: 0 }));
        let mut tasks = FuturesUnordered::new();

        for _ in 0..UPLOAD_WORKERS {
            let client = client.clone();
            let cursor = Arc::clone(&cursor);
            let cancel = Arc::clone(&cancel);
            let on_bytes = Arc::clone(&on_bytes);
            tasks.push(async move {
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err("Transfer cancelled".to_string());
                    }

                    let (part_idx, bytes) = {
                        let mut guard = cursor.lock().await;
                        if guard.next_part >= total_parts {
                            return Ok::<(), String>(());
                        }
                        let part_idx = guard.next_part;
                        guard.next_part += 1;

                        let mut buf = vec![0u8; MTPROTO_PART_BYTES];
                        let mut read = 0;
                        while read < buf.len() {
                            let n = guard
                                .file
                                .read(&mut buf[read..])
                                .await
                                .map_err(|e| format!("Failed reading chunk part: {e}"))?;
                            if n == 0 {
                                break;
                            }
                            read += n;
                        }
                        buf.truncate(read);
                        (part_idx, buf)
                    };

                    let len = bytes.len() as u64;
                    let ok = invoke_with_flood_retry(
                        &client,
                        &tl::functions::upload::SaveBigFilePart {
                            file_id,
                            file_part: part_idx,
                            file_total_parts: total_parts,
                            bytes,
                        },
                        &cancel,
                    )
                    .await?;

                    if !ok {
                        return Err(format!("Telegram rejected uploaded part {part_idx}"));
                    }
                    on_bytes(len);
                }
            });
        }

        while let Some(res) = tasks.next().await {
            res?;
        }

        Ok(Uploaded::from_raw(
            tl::types::InputFileBig {
                id: file_id,
                parts: total_parts,
                name: name.to_string(),
            }
            .into(),
        ))
    } else {
        let mut hasher = md5::Context::new();
        for part_idx in 0..total_parts {
            if cancel.load(Ordering::Relaxed) {
                return Err("Transfer cancelled".to_string());
            }

            let mut buf = vec![0u8; MTPROTO_PART_BYTES];
            let mut read = 0;
            while read < buf.len() {
                let n = file
                    .read(&mut buf[read..])
                    .await
                    .map_err(|e| format!("Failed reading small chunk part: {e}"))?;
                if n == 0 {
                    break;
                }
                read += n;
            }
            buf.truncate(read);
            hasher.consume(&buf);

            let len = buf.len() as u64;
            let ok = invoke_with_flood_retry(
                &client,
                &tl::functions::upload::SaveFilePart {
                    file_id,
                    file_part: part_idx,
                    bytes: buf,
                },
                &cancel,
            )
            .await?;

            if !ok {
                return Err(format!("Telegram rejected uploaded part {part_idx}"));
            }
            on_bytes(len);
        }

        Ok(Uploaded::from_raw(
            tl::types::InputFile {
                id: file_id,
                parts: total_parts,
                name: name.to_string(),
                md5_checksum: format!("{:x}", hasher.finalize()),
            }
            .into(),
        ))
    }
}
