use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;
use tokio_tungstenite::{accept_async, tungstenite::Message};

use crate::models::WsEvent;

/// Localhost WebSocket server broadcasting real-time transfer, compression,
/// and MTProto connection events to `@tauri-apps/plugin-websocket`.
#[derive(Clone)]
pub struct WsHub {
    url: String,
    tx: broadcast::Sender<String>,
}

impl WsHub {
    pub async fn start() -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind WebSocket listener: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read WebSocket port: {e}"))?
            .port();
        let (tx, _) = broadcast::channel::<String>(512);
        let url = format!("ws://127.0.0.1:{port}");

        let hub_tx = tx.clone();
        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let client_rx = hub_tx.subscribe();
                        tokio::spawn(handle_ws_connection(stream, client_rx));
                    }
                    Err(err) => {
                        log::warn!("WebSocket accept error: {err}");
                        break;
                    }
                }
            }
        });

        Ok(Self { url, tx })
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn emit(&self, event: &WsEvent) {
        if let Ok(payload) = serde_json::to_string(event) {
            let _ = self.tx.send(payload);
        }
    }

    pub fn emit_log(&self, level: &str, message: impl Into<String>) {
        self.emit(&WsEvent::Log {
            level: level.to_string(),
            message: message.into(),
            timestamp: Utc::now().to_rfc3339(),
        });
    }
}

async fn handle_ws_connection(stream: TcpStream, mut rx: broadcast::Receiver<String>) {
    let Ok(ws_stream) = accept_async(stream).await else {
        return;
    };
    let (mut sink, mut source) = ws_stream.split();

    loop {
        tokio::select! {
            msg = rx.recv() => {
                match msg {
                    Ok(payload) => {
                        if sink.send(Message::Text(payload.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            incoming = source.next() => {
                match incoming {
                    Some(Ok(Message::Ping(data))) => {
                        if sink.send(Message::Pong(data)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
}
