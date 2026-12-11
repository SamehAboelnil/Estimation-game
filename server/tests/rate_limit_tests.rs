/// Register and login rate limits (A1). Each test picks a unique client address through the
/// trusted header, so counters in Redis never collide across runs.
mod helpers;

use serde_json::json;
use server::room::RoomTimings;
use uuid::Uuid;

async fn app(register: u32, per_email: u32, per_ip: u32) -> helpers::TestApp {
    helpers::TestApp::spawn_tuned(RoomTimings::instant(), None, None, move |c| {
        c.trusted_ip_header = Some("x-test-ip".into());
        c.register_limit_per_hour = register;
        c.login_limit_per_email = per_email;
        c.login_limit_per_ip = per_ip;
    })
    .await
}

async fn register(app: &helpers::TestApp, ip: &str) -> u16 {
    let n = &Uuid::new_v4().to_string()[..8];
    app.http
        .post(format!("{}/auth/register", app.address))
        .header("x-test-ip", ip)
        .json(&json!({"username": format!("rl_{n}"), "email": format!("rl_{n}@test.example"), "password": "Password123!"}))
        .send().await.unwrap().status().as_u16()
}

async fn login(app: &helpers::TestApp, ip: &str, email: &str) -> u16 {
    app.http
        .post(format!("{}/auth/login", app.address))
        .header("x-test-ip", ip)
        .json(&json!({"email": email, "password": "wrong-password"}))
        .send().await.unwrap().status().as_u16()
}

#[tokio::test]
async fn register_is_limited_per_ip() {
    let app = app(3, 100, 100).await;
    let ip = Uuid::new_v4().to_string();
    for _ in 0..3 {
        assert_eq!(register(&app, &ip).await, 200);
    }
    assert_eq!(register(&app, &ip).await, 429);
    // Another address is unaffected.
    assert_eq!(register(&app, &Uuid::new_v4().to_string()).await, 200);
}

#[tokio::test]
async fn login_is_limited_per_email_and_email_is_case_insensitive() {
    let app = app(100, 3, 100).await;
    let ip = Uuid::new_v4().to_string();
    let email = format!("{}@test.example", Uuid::new_v4());
    for _ in 0..3 {
        assert_eq!(login(&app, &ip, &email).await, 401);
    }
    assert_eq!(login(&app, &ip, &email.to_uppercase()).await, 429);
    // A different email from the same address still gets answered.
    assert_eq!(login(&app, &ip, &format!("{}@test.example", Uuid::new_v4())).await, 401);
}

#[tokio::test]
async fn login_is_limited_per_ip() {
    let app = app(100, 100, 3).await;
    let ip = Uuid::new_v4().to_string();
    for _ in 0..3 {
        assert_eq!(login(&app, &ip, &format!("{}@test.example", Uuid::new_v4())).await, 401);
    }
    assert_eq!(login(&app, &ip, &format!("{}@test.example", Uuid::new_v4())).await, 429);
}

#[tokio::test]
async fn header_is_ignored_unless_named_in_config() {
    // No TRUSTED_IP_HEADER: the socket address is the key, so a spoofed header changes nothing.
    let app = helpers::TestApp::spawn_tuned(RoomTimings::instant(), None, None, |c| c.login_limit_per_email = 2).await;
    let email = format!("{}@test.example", Uuid::new_v4());
    for i in 0..3 {
        let s = login(&app, &format!("spoof-{i}"), &email).await;
        assert_eq!(s, if i < 2 { 401 } else { 429 });
    }
}

async fn login_with(app: &helpers::TestApp, ip: &str, email: &str, password: &str) -> u16 {
    app.http
        .post(format!("{}/auth/login", app.address))
        .header("x-test-ip", ip)
        .json(&json!({"email": email, "password": password}))
        .send().await.unwrap().status().as_u16()
}

#[tokio::test]
async fn bad_passwords_from_one_address_do_not_lock_out_another_address() {
    let app = app(100, 10, 100).await;
    let n = &Uuid::new_v4().to_string()[..8];
    let email = format!("rl_{n}@test.example");
    let reg = app.http.post(format!("{}/auth/register", app.address)).header("x-test-ip", Uuid::new_v4().to_string())
        .json(&json!({"username": format!("rl_{n}"), "email": email, "password": "Password123!"})).send().await.unwrap();
    assert_eq!(reg.status().as_u16(), 200);
    let attacker = Uuid::new_v4().to_string();
    for i in 0..11 {
        let s = login_with(&app, &attacker, &email, "wrong").await;
        assert_eq!(s, if i < 10 { 401 } else { 429 });
    }
    // The owner, from another address, still gets in.
    assert_eq!(login_with(&app, &Uuid::new_v4().to_string(), &email, "Password123!").await, 200);
}

#[tokio::test]
async fn good_logins_are_never_counted_against_the_email_limit() {
    let app = app(100, 10, 100).await;
    let n = &Uuid::new_v4().to_string()[..8];
    let email = format!("rg_{n}@test.example");
    let ip = Uuid::new_v4().to_string();
    app.http.post(format!("{}/auth/register", app.address)).header("x-test-ip", &ip)
        .json(&json!({"username": format!("rg_{n}"), "email": email, "password": "Password123!"})).send().await.unwrap();
    for _ in 0..12 {
        assert_eq!(login_with(&app, &ip, &email, "Password123!").await, 200);
    }
}
