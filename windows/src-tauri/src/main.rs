// Neon Sandbox Pro pour Windows : une fenêtre (WebView2, le moteur d'Edge) qui
// ouvre le site, comme l'appli Android. Aucun accès au PC n'est donné au site
// (pas de commandes Tauri exposées) ; seules les pages du site s'ouvrent dans
// l'appli, tout autre lien part dans le navigateur par défaut.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const HOME: &str = "https://workspaceneon.netlify.app/";
const HOST: &str = "workspaceneon.netlify.app";

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(HOME.parse().expect("adresse du site")))
                .title("Neon Sandbox Pro")
                .inner_size(1440.0, 900.0)
                .min_inner_size(900.0, 600.0)
                .on_navigation(move |url| {
                    let own = url.scheme() == "https" && url.host_str() == Some(HOST);
                    if !own && matches!(url.scheme(), "https" | "http" | "mailto") {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    own || url.scheme() == "about"
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Neon Sandbox Pro n'a pas pu démarrer");
}
