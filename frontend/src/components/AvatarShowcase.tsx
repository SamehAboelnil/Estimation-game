import { PlayerAvatar } from "./game/PlayerAvatar";

export function AvatarShowcase() {
  const avatarUrl = "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200";
  const avatarUrl2 = "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200";
  const avatarUrl3 = "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200";
  const avatarUrl4 = "https://images.unsplash.com/photo-1494790108377-be9c29b29330?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=200";

  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center gap-8 p-8 overflow-y-auto"
      style={{
        background: "radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)"
      }}
    >
      <h1
        className="text-2xl sm:text-3xl md:text-4xl mb-2"
        style={{
          color: "#d4af37",
          fontFamily: 'var(--font-display)',
          letterSpacing: 4
        }}
      >
        PLAYER AVATAR STATES
      </h1>

      {/* STATE 1: No Bid (Waiting) */}
      <div>
        <h2
          className="text-lg sm:text-xl md:text-2xl mb-6 text-center"
          style={{
            color: "#e4e4e7",
            fontFamily: 'var(--font-display)',
            letterSpacing: 2
          }}
        >
          STATE 1: No Bid Yet (Waiting)
        </h2>
        <div className="flex flex-wrap gap-8 justify-center">
          <PlayerAvatar
            name="Sarah"
            score={42}
            avatarUrl={avatarUrl}
            bidState="waiting"
          />
          <PlayerAvatar
            name="Mike"
            score={38}
            avatarUrl={avatarUrl2}
            bidState="waiting"
          />
          <PlayerAvatar
            name="Alex"
            score={35}
            avatarUrl={avatarUrl3}
            bidState="waiting"
          />
        </div>
      </div>

      {/* STATE 2: Passed */}
      <div>
        <h2
          className="text-lg sm:text-xl md:text-2xl mb-6 text-center"
          style={{
            color: "#888",
            fontFamily: 'var(--font-display)',
            letterSpacing: 2
          }}
        >
          STATE 2: Player Passed
        </h2>
        <div className="flex flex-wrap gap-8 justify-center">
          <PlayerAvatar
            name="Sarah"
            score={42}
            avatarUrl={avatarUrl}
            bidState="passed"
          />
          <PlayerAvatar
            name="Mike"
            score={38}
            avatarUrl={avatarUrl2}
            bidState="passed"
          />
          <PlayerAvatar
            name="Alex"
            score={35}
            avatarUrl={avatarUrl3}
            bidState="passed"
          />
        </div>
      </div>

      {/* STATE 3: Active Bid (Non-Winner) */}
      <div>
        <h2
          className="text-lg sm:text-xl md:text-2xl mb-6 text-center"
          style={{
            color: "#e4e4e7",
            fontFamily: 'var(--font-display)',
            letterSpacing: 2
          }}
        >
          STATE 3: Player Has Bid (Active Bidder)
        </h2>
        <div className="flex flex-wrap gap-8 justify-center">
          <PlayerAvatar
            name="Sarah"
            score={42}
            bidAmount={7}
            bidSuit="hearts"
            tricks={3}
            avatarUrl={avatarUrl}
            bidState="bid"
          />
          <PlayerAvatar
            name="Mike"
            score={38}
            bidAmount={9}
            bidSuit="diamonds"
            tricks={5}
            avatarUrl={avatarUrl2}
            bidState="bid"
          />
          <PlayerAvatar
            name="Alex"
            score={35}
            bidAmount={6}
            bidSuit="spades"
            tricks={2}
            avatarUrl={avatarUrl3}
            bidState="bid"
          />
          <PlayerAvatar
            name="Emma"
            score={40}
            bidAmount={8}
            bidSuit="clubs"
            tricks={4}
            avatarUrl={avatarUrl4}
            bidState="bid"
          />
          <PlayerAvatar
            name="John"
            score={45}
            bidAmount={10}
            bidSuit="notrump"
            tricks={6}
            avatarUrl={avatarUrl}
            bidState="bid"
          />
        </div>
      </div>

      {/* STATE 4: Winner */}
      <div>
        <h2
          className="text-lg sm:text-xl md:text-2xl mb-6 text-center"
          style={{
            color: "#d4af37",
            fontFamily: 'var(--font-display)',
            letterSpacing: 2
          }}
        >
          STATE 4: Contract Winner (Auction Winner)
        </h2>
        <div className="flex flex-wrap gap-8 justify-center">
          <PlayerAvatar
            name="Sarah"
            score={42}
            bidAmount={7}
            bidSuit="hearts"
            tricks={3}
            avatarUrl={avatarUrl}
            bidState="winner"
          />
          <PlayerAvatar
            name="Mike"
            score={38}
            bidAmount={9}
            bidSuit="diamonds"
            tricks={5}
            avatarUrl={avatarUrl2}
            bidState="winner"
          />
          <PlayerAvatar
            name="Alex"
            score={35}
            bidAmount={6}
            bidSuit="spades"
            tricks={2}
            avatarUrl={avatarUrl3}
            bidState="winner"
          />
          <PlayerAvatar
            name="Emma"
            score={40}
            bidAmount={8}
            bidSuit="clubs"
            tricks={4}
            avatarUrl={avatarUrl4}
            bidState="winner"
          />
          <PlayerAvatar
            name="John"
            score={45}
            bidAmount={10}
            bidSuit="notrump"
            tricks={6}
            avatarUrl={avatarUrl}
            bidState="winner"
          />
        </div>
      </div>

      {/* Other States */}
      <div>
        <h2
          className="text-lg sm:text-xl md:text-2xl mb-6 text-center"
          style={{
            color: "#e4e4e7",
            fontFamily: 'var(--font-display)',
            letterSpacing: 2
          }}
        >
          Other States (Current Player, Dash, Empty Seat)
        </h2>
        <div className="flex flex-wrap gap-8 justify-center">
          <PlayerAvatar
            name="Player1"
            score={50}
            bidAmount={8}
            bidSuit="hearts"
            tricks={4}
            avatarUrl={avatarUrl}
            bidState="bid"
            isCurrentPlayer={true}
          />
          <PlayerAvatar
            name="Player2"
            score={55}
            bidAmount={9}
            bidSuit="spades"
            tricks={5}
            avatarUrl={avatarUrl2}
            bidState="winner"
            hasDash={true}
          />
          <PlayerAvatar
            name="Waiting..."
            score={0}
            avatarUrl={avatarUrl3}
            isWaiting={true}
          />
        </div>
      </div>
    </div>
  );
}
