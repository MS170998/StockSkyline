//! Fetches prices, files and news from the internet for the window, and talks to the bots a person adds.

use crate::secrets;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::time::Duration;
use tauri::ipc::Response;
use tauri::State;

pub struct Net {
    web: reqwest::Client,
    bots: reqwest::Client,
    near: reqwest::Client,
}

pub fn client() -> Net {
    let web = reqwest::Client::builder()
        // BSE sometimes sends a header with a stray space, which strict readers refuse.
        .http1_ignore_invalid_headers_in_responses(true)
        .http1_allow_spaces_after_header_name_in_responses(true)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .expect("secure connections are not available");
    // A bot's key must not follow a redirect to someone else's address, so bots get no redirects at all.
    let bot = || reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none());
    let made = |b: reqwest::ClientBuilder| b.build().expect("secure connections are not available");
    Net { web, bots: made(bot()), near: made(bot().no_proxy()) }
}

/// Everything is read over https, except the Moscow exchange's prices: its certificate is one that other
/// countries' computers don't know. Plain http is also for sending an alert to an address you typed in.
fn allowed(link: &tauri::Url, method: &str) -> bool {
    match link.scheme() {
        "https" => true,
        "http" => method == "POST" || (method == "GET" && link.host_str() == Some("iss.moex.com")),
        _ => false,
    }
}

/// This computer, or another one on the same home or office network.
fn is_near(link: &tauri::Url) -> bool {
    let host = link.host_str().unwrap_or_default().trim_matches(['[', ']']).to_ascii_lowercase();
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private(),
        Ok(IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local(),
        Err(_) => host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local"),
    }
}

/// A question to a bot the person added. `secret` names its saved key, which is put in here, so the window
/// never gets to see it again. Bots can take minutes to answer, so each says how long to wait.
#[derive(Deserialize)]
pub struct Bot {
    secret: Option<String>,
    wait: u64,
}

#[derive(Serialize)]
struct Head {
    status: u16,
    headers: Vec<(String, String)>,
}

/// One request. The answer is a small JSON head (with its length first) followed by the body's bytes.
#[tauri::command]
pub async fn net_fetch(net: State<'_, Net>, url: String, method: String, headers: Vec<(String, String)>, body: Option<String>, bot: Option<Bot>) -> Result<Response, String> {
    let link = tauri::Url::parse(&url).map_err(|_| "Bad web address")?;
    let near = bot.is_some() && is_near(&link);
    let fine = if bot.is_some() { link.scheme() == "https" || (link.scheme() == "http" && near) } else { allowed(&link, &method) };
    if !fine {
        return Err("Only https addresses are allowed".into());
    }
    let method = method.parse::<reqwest::Method>().map_err(|_| "Bad request")?;
    let from = link.origin().ascii_serialization();
    let mut ask = if near { &net.near } else if bot.is_some() { &net.bots } else { &net.web }.request(method, link);
    let mut key = None;
    if let Some(b) = bot {
        ask = ask.timeout(Duration::from_secs(b.wait.clamp(5, 900)));
        if let Some(name) = b.secret {
            key = Some(secrets::key_for(name, from).await?);
        }
    }
    for (k, v) in headers {
        ask = ask.header(k, match &key {
            Some(key) => v.replace("{{key}}", key),
            None => v,
        });
    }
    if let Some(b) = body {
        ask = ask.body(b);
    }
    let res = ask.send().await.map_err(reason)?;
    let keep = ["content-type", "retry-after"];
    let head = Head {
        status: res.status().as_u16(),
        headers: res.headers().iter().filter(|(k, _)| keep.contains(&k.as_str())).filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect(),
    };
    let bytes = res.bytes().await.map_err(reason)?;
    Ok(Response::new(framed(&head, &[&bytes])))
}

/// The innermost cause, without the address (which can hold a private webhook).
fn reason(e: reqwest::Error) -> String {
    let e = e.without_url();
    if e.is_timeout() {
        return "Timed out".into();
    }
    let mut cause: &dyn std::error::Error = &e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    cause.to_string()
}

pub fn framed<T: Serialize>(head: &T, parts: &[&[u8]]) -> Vec<u8> {
    let head = serde_json::to_vec(head).unwrap_or_default();
    let mut out = Vec::with_capacity(4 + head.len() + parts.iter().map(|p| p.len()).sum::<usize>());
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    for p in parts {
        out.extend_from_slice(p);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_which_addresses_are_near() {
        let near = |url: &str| is_near(&tauri::Url::parse(url).unwrap());
        for yes in ["http://localhost:11434/v1", "http://127.0.0.1:1234", "http://[::1]:8080", "http://192.168.1.20:11434", "http://10.0.0.4", "http://my-mac.local:1234"] {
            assert!(near(yes), "{yes}");
        }
        for no in ["http://example.com", "http://8.8.8.8", "http://localhost.example.com", "http://192.168.1.20.example.com", "http://172.32.0.1"] {
            assert!(!near(no), "{no}");
        }
    }

    #[test]
    fn reads_only_over_https() {
        let ok = |url: &str, method: &str| allowed(&tauri::Url::parse(url).unwrap(), method);
        assert!(ok("https://example.com/a", "GET") && ok("http://192.168.1.5/alert", "POST") && ok("http://iss.moex.com/x", "GET"));
        assert!(!ok("http://example.com/a", "GET") && !ok("file:///etc/hosts", "GET") && !ok("file:///etc/hosts", "POST") && !ok("http://iss.moex.com.example.com/", "GET"));
    }
}
