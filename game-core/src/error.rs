use thiserror::Error;

#[derive(Debug, Error)]
pub enum GameError {
    #[error("invalid bid: {0}")]
    InvalidBid(String),
    #[error("invalid card play: {0}")]
    InvalidCardPlay(String),
    #[error("not this player's turn")]
    NotPlayerTurn,
    #[error("game is already finished")]
    GameFinished,
    #[error("card not in hand")]
    CardNotInHand,
    #[error("must follow led suit")]
    MustFollowSuit,
    #[error("bid total cannot equal 13")]
    BidTotalEqualThirteen,
    #[error("maximum 2 players may declare Dash per round")]
    DashLimitReached,
}
