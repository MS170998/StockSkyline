//! Bot keys. They are kept in this computer's own password store (Keychain on a Mac, Credential Manager on
//! Windows, the desktop's keyring on Linux), never in the app's files. Each key is tied to the web address it
//! was typed in for and is only ever sent there. Nothing here hands a key back to the window.

use keyring::{Entry, Error};
use serde::{Deserialize, Serialize};

#[cfg(not(any(test, feature = "selftest")))]
const STORE: &str = "StockSkyline bot key";
#[cfg(any(test, feature = "selftest"))]
const STORE: &str = "StockSkyline bot key (test)";

#[derive(Serialize, Deserialize)]
struct Saved {
    origin: String,
    key: String,
}

fn entry(name: &str) -> Result<Entry, String> {
    Entry::new(STORE, name).map_err(why)
}
fn why(e: Error) -> String {
    match e {
        Error::NoEntry => "The key for this bot is missing. Open Your bots and type it again".into(),
        Error::TooLong(..) => "That key is too long for this computer's password store".into(),
        e => format!("This computer's password store didn't allow it: {e}"),
    }
}

fn save(name: &str, origin: String, key: String) -> Result<(), String> {
    let text = serde_json::to_vec(&Saved { origin, key }).map_err(|e| e.to_string())?;
    entry(name)?.set_secret(&text).map_err(why)
}
fn remove(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Err(Error::NoEntry) => Ok(()),
        other => other.map_err(why),
    }
}
fn read(name: &str, origin: &str) -> Result<String, String> {
    let saved: Saved = serde_json::from_slice(&entry(name)?.get_secret().map_err(why)?).map_err(|_| why(Error::NoEntry))?;
    if saved.origin != origin {
        return Err("This key was saved for another address. Open Your bots and type it again".into());
    }
    Ok(saved.key)
}

/// The password store can stop to ask the person something, so it never runs on the window's own thread.
async fn apart<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(|e| e.to_string())?
}

pub async fn key_for(name: String, origin: String) -> Result<String, String> {
    apart(move || read(&name, &origin)).await
}

#[tauri::command]
pub async fn secret_save(name: String, origin: String, key: String) -> Result<(), String> {
    apart(move || save(&name, origin, key)).await
}

#[tauri::command]
pub async fn secret_remove(name: String) -> Result<(), String> {
    apart(move || remove(&name)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Uses the real password store, so it only runs when asked: cargo test -- --ignored
    #[test]
    #[ignore]
    fn a_key_is_only_given_to_its_own_address() {
        let name = format!("test-{}", std::process::id());
        save(&name, "https://bot.example".into(), "k-₹-1".into()).unwrap();
        let (own, other) = (read(&name, "https://bot.example"), read(&name, "https://bot.example.evil"));
        remove(&name).unwrap();
        assert_eq!(own.unwrap(), "k-₹-1");
        assert!(other.is_err());
        assert!(read(&name, "https://bot.example").is_err(), "removed");
        remove(&name).unwrap();
    }
}
