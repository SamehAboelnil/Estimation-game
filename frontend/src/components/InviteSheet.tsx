import { useCopy } from "../lib/clipboard";
import { Share2, Copy, Check } from "lucide-react";
import { BRAND_NAME } from "../config/brand";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface InviteSheetProps {
  inviteCode: string;
  roomId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function InviteSheet({ inviteCode, roomId, isOpen, onClose }: InviteSheetProps) {
  const { status: copyStatus, copy } = useCopy();
  const copied = copyStatus === "copied";

  const inviteUrl = `${window.location.origin}/join/${roomId}`;

  async function handleNativeShare() {
    const shareData = {
      title: `Join my ${BRAND_NAME} game`,
      text: `Join my game! Use code ${inviteCode} or tap the link:`,
      url: inviteUrl,
    };
    try {
      await navigator.share(shareData);
    } catch {
      // User cancelled or share not supported — do nothing.
    }
  }

  async function handleCopyLink() {
    await copy(inviteUrl);
  }

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent
        side="bottom"
        className="bg-gray-900 border-gray-700 rounded-t-2xl pb-8"
      >
        <SheetHeader>
          <SheetTitle className="text-white text-center">
            Invite Players
          </SheetTitle>
        </SheetHeader>

        {/* Invite code display */}
        <div className="flex items-center justify-center gap-3 my-4">
          <span className="text-gray-400 text-sm">Code:</span>
          <span className="font-mono text-yellow-400 text-xl tracking-[0.3em] bg-gray-800 px-4 py-2 rounded-lg border border-gray-600">
            {inviteCode || "—"}
          </span>
        </div>

        {/* Share buttons */}
        <div className="flex flex-col gap-3">
          {typeof navigator !== "undefined" &&
            typeof navigator.share === "function" && (
              <button
                onClick={handleNativeShare}
                className="w-full flex items-center justify-center gap-3 bg-green-600 hover:bg-green-500 text-white py-3.5 rounded-xl text-base font-semibold transition-all"
              >
                <Share2 className="w-5 h-5" />
                Share via WhatsApp, Telegram &amp; more
              </button>
            )}

          <button
            onClick={handleCopyLink}
            className="w-full flex items-center justify-center gap-3 bg-gray-700 hover:bg-gray-600 text-white py-3.5 rounded-xl text-base font-semibold border border-gray-600 transition-all"
          >
            {copied ? (
              <>
                <Check className="w-5 h-5 text-green-400" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="w-5 h-5" />
                {copyStatus === "manual" ? "Select the code" : "Copy invite link"}
              </>
            )}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
