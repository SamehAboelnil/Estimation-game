//! Fails when the checked-in generated TypeScript differs from what the Rust wire types
//! produce. Run with `UPDATE_TS=1` to regenerate `frontend/src/types/generated/`.
use game_core::fairness::DealAudit;
use game_core::ai::sameh_record::GameRecord;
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
    // SAMEH1 G2: SamehTheBot's game record.
    GameRecord::export_all_to(&tmp).expect("export GameRecord");
    // CLUBS1 C1: club API types.
    server::api::clubs::ClubSettings::export_all_to(&tmp).expect("export ClubSettings");
    server::api::clubs::ClubPatch::export_all_to(&tmp).expect("export ClubPatch");
    server::api::clubs::ClubList::export_all_to(&tmp).expect("export ClubList");
    server::api::clubs::ClubPage::export_all_to(&tmp).expect("export ClubPage");
    server::api::clubs::ClubId::export_all_to(&tmp).expect("export ClubId");
    server::api::clubs::JoinReply::export_all_to(&tmp).expect("export JoinReply");
    server::api::clubs::DeletedReply::export_all_to(&tmp).expect("export DeletedReply");
    server::api::clubs::WithdrawReply::export_all_to(&tmp).expect("export WithdrawReply");
    server::api::clubs::TableBody::export_all_to(&tmp).expect("export TableBody");
    server::api::clubs::TableCreated::export_all_to(&tmp).expect("export TableCreated");
    server::api::weekly::WeeklyPage::export_all_to(&tmp).expect("export WeeklyPage");
    server::api::weekly::WeeklyPlay::export_all_to(&tmp).expect("export WeeklyPlay");
    server::api::clubs::MemberActionBody::export_all_to(&tmp).expect("export MemberActionBody");
    // FRIENDS1 S1: friends API types.
    server::api::friends::FriendsPage::export_all_to(&tmp).expect("export FriendsPage");
    server::api::friends::FriendRequest::export_all_to(&tmp).expect("export FriendRequest");
    server::api::friends::FriendActionBody::export_all_to(&tmp).expect("export FriendActionBody");
    server::api::friends::FriendSettings::export_all_to(&tmp).expect("export FriendSettings");
    server::api::friends::Sent::export_all_to(&tmp).expect("export Sent");
    server::api::friends::FriendsPulse::export_all_to(&tmp).expect("export FriendsPulse");
    server::api::friends::InviteBody::export_all_to(&tmp).expect("export InviteBody");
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
