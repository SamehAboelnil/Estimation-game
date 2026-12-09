//! Fails when the checked-in generated TypeScript differs from what the Rust wire types
//! produce. Run with `UPDATE_TS=1` to regenerate `frontend/src/types/generated/`.
use game_core::fairness::DealAudit;
use server::ws::protocol::{ClientMsg, ServerMsg};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use ts_rs::TS;

fn generated_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../frontend/src/types/generated")
}

fn read_dir_map(dir: &Path) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    let Ok(rd) = fs::read_dir(dir) else {
        return map;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if path.is_file() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let text = fs::read_to_string(&path).unwrap_or_default().replace("\r\n", "\n");
            map.insert(name, text);
        }
    }
    map
}

#[test]
fn generated_types_match_checked_in() {
    let tmp = std::env::temp_dir().join(format!("ts_drift_{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).expect("tmp dir");
    ClientMsg::export_all_to(&tmp).expect("export ClientMsg");
    ServerMsg::export_all_to(&tmp).expect("export ServerMsg");
    DealAudit::export_all_to(&tmp).expect("export DealAudit");
    let fresh = read_dir_map(&tmp);
    let _ = fs::remove_dir_all(&tmp);
    assert!(!fresh.is_empty(), "no TypeScript generated");

    let dest = generated_dir();
    if std::env::var("UPDATE_TS").is_ok() {
        let _ = fs::remove_dir_all(&dest);
        fs::create_dir_all(&dest).expect("dest dir");
        for (name, text) in &fresh {
            fs::write(dest.join(name), text).expect("write generated file");
        }
        return;
    }

    let checked_in = read_dir_map(&dest);
    let fresh_names: Vec<_> = fresh.keys().cloned().collect();
    let have_names: Vec<_> = checked_in.keys().cloned().collect();
    assert_eq!(
        fresh_names, have_names,
        "file set differs; run `UPDATE_TS=1 cargo test -p server --test ts_drift`"
    );
    for (name, text) in &fresh {
        assert_eq!(
            Some(text),
            checked_in.get(name),
            "{name} drifted; run `UPDATE_TS=1 cargo test -p server --test ts_drift`"
        );
    }
}
