fn main() {
    // The phone's updater (ApkUpdaterPlugin.kt); `capabilities/android.json` allows its command.
    let apk_updater = tauri_build::InlinedPlugin::new().commands(&["install"]);
    tauri_build::try_build(tauri_build::Attributes::new().plugin("apk-updater", apk_updater))
        .expect("tauri build script failed");
}
