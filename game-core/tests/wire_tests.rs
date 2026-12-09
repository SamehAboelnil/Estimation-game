//! Wire-shape tests (AD13): the JSON the server and frontend rely on.
use game_core::{Action, Call, Event, GameError, Phase, Seat, Trump};
use serde_json::json;

fn s(i: u8) -> Seat {
    Seat::new(i).expect("valid seat")
}

#[test]
fn action_pass_is_type_only() {
    let v = serde_json::to_value(Action::Pass).expect("serialize");
    assert_eq!(v, json!({"type": "Pass"}));
}

#[test]
fn action_call_has_payload() {
    let a = Action::Call { call: Call { num: 4, trump: Trump::Spades } };
    let v = serde_json::to_value(a).expect("serialize");
    assert_eq!(v, json!({"type": "Call", "payload": {"call": {"num": 4, "trump": "Spades"}}}));
    let back: Action = serde_json::from_value(v).expect("deserialize");
    assert_eq!(back, a);
}

#[test]
fn phase_dash_serializes_seat_as_number() {
    let v = serde_json::to_value(Phase::Dash { turn: s(1) }).expect("serialize");
    assert_eq!(v, json!({"type": "Dash", "payload": {"turn": 1}}));
}

#[test]
fn event_passed_shape() {
    let v = serde_json::to_value(Event::Passed { seat: s(0) }).expect("serialize");
    assert_eq!(v, json!({"type": "Passed", "payload": {"seat": 0}}));
}

#[test]
fn game_error_unit_variant_is_a_string() {
    let v = serde_json::to_value(GameError::NotYourTurn).expect("serialize");
    assert_eq!(v, json!("NotYourTurn"));
}
