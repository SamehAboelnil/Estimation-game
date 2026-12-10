//! Soak harness for the Estimation server (AD40): a black-box HTTP/WebSocket client that
//! plays whole games against a server started with `ROOM_TIMINGS=fast` and checks stalls,
//! hidden information, commit-reveal fairness, score arithmetic and persistence.
pub mod checks;
pub mod client;
pub mod human;
pub mod report;
pub mod sim;
