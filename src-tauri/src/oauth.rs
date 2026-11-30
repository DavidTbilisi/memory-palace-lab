//! The desktop half of "Sign in with Google": a one-shot listener on 127.0.0.1 that catches
//! the browser's redirect after the user approves. Google's desktop OAuth clients accept any
//! loopback port, so the OS picks one. PKCE, the token exchange and token storage all live in
//! src/infrastructure/sync/googleAuth.ts; this only turns a browser redirect into a string.

use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Long enough to type a password and approve on a second screen, short enough that an
/// abandoned attempt does not hold a port for the rest of the session.
const WAIT: Duration = Duration::from_secs(300);

#[derive(Default)]
pub struct OAuthListener(pub Mutex<Option<TcpListener>>);

/// Binds the listener and returns its port, so the webview can build the redirect URI before
/// it opens the browser. A second call replaces an attempt that was never finished.
#[tauri::command]
pub fn oauth_listen(state: tauri::State<'_, OAuthListener>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    *state.0.lock().map_err(|e| e.to_string())? = Some(listener);
    Ok(port)
}

/// Waits for the redirect and returns its query string: `code=…&state=…`, or `error=…` when
/// the user declined. Validating `state` is the caller's job.
#[tauri::command]
pub async fn oauth_accept(state: tauri::State<'_, OAuthListener>) -> Result<String, String> {
    let listener = state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or("No sign-in is waiting.")?;
    tauri::async_runtime::spawn_blocking(move || accept_redirect(&listener, WAIT))
        .await
        .map_err(|e| e.to_string())?
}

fn accept_redirect(listener: &TcpListener, wait: Duration) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + wait;
    loop {
        match listener.accept() {
            // Browsers also ask for /favicon.ico; answer it and keep waiting for the redirect.
            Ok((stream, _)) => {
                if let Some(query) = answer(stream) {
                    return Ok(query);
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    return Err("Timed out waiting for Google. Try signing in again.".into());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

#[cfg(not(target_os = "android"))]
const SIGNED_IN_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Memory Palace Lab</title>\
    <body style=\"font-family:sans-serif;padding:2rem\">\
    <h1>Signed in</h1><p>You can close this tab and go back to Memory Palace Lab.</p>";

/// On a phone the browser covers the app, and the app finishes signing in only once it is back
/// on screen. An intent link brings its running task to the front in one tap.
#[cfg(target_os = "android")]
const SIGNED_IN_PAGE: &str = "<!doctype html><meta charset=utf-8>\
    <meta name=viewport content=\"width=device-width,initial-scale=1\"><title>Memory Palace Lab</title>\
    <body style=\"font-family:sans-serif;padding:2rem\">\
    <h1>Signed in</h1>\
    <p><a href=\"intent://signed-in#Intent;scheme=com.memorypalace.lab;package=com.memorypalace.lab;end\" \
    style=\"display:inline-block;padding:1rem 1.5rem;background:#7c3aed;color:#fff;border-radius:.5rem;text-decoration:none\">\
    Back to Memory Palace Lab</a></p>";

/// Reads one request line. Returns the query when it is the OAuth redirect.
fn answer(mut stream: TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).ok()?;
    // "GET /?code=…&state=… HTTP/1.1"
    let target = line.split_whitespace().nth(1).unwrap_or("");
    let query = target
        .strip_prefix("/?")
        .filter(|q| q.split('&').any(|p| p.starts_with("code=") || p.starts_with("error=")));
    let (status, body) = match query {
        Some(_) => ("200 OK", SIGNED_IN_PAGE),
        None => ("404 Not Found", ""),
    };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    query.map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn request(port: u16, path: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn returns_the_redirect_query_after_ignoring_a_favicon_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = std::thread::spawn(move || {
            let favicon = request(port, "/favicon.ico");
            let redirect = request(port, "/?state=s1&code=4%2Fabc&scope=x");
            (favicon, redirect)
        });
        let query = accept_redirect(&listener, Duration::from_secs(5)).unwrap();
        let (favicon, redirect) = client.join().unwrap();
        assert_eq!(query, "state=s1&code=4%2Fabc&scope=x");
        assert!(favicon.starts_with("HTTP/1.1 404"));
        assert!(redirect.contains("Signed in"));
    }

    #[test]
    fn a_declined_consent_is_returned_too() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = std::thread::spawn(move || request(port, "/?error=access_denied&state=s1"));
        let query = accept_redirect(&listener, Duration::from_secs(5)).unwrap();
        client.join().unwrap();
        assert_eq!(query, "error=access_denied&state=s1");
    }

    #[test]
    fn gives_up_after_the_wait() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let error = accept_redirect(&listener, Duration::from_millis(200)).unwrap_err();
        assert!(error.contains("Timed out"));
    }
}
