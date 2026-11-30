import { BadgeCheck } from "lucide-react";

type VerifiedCheckBadgeProps = {
  verified: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
};

/**
 * Renders the green verified check badge directly beside a member's display name
 * strictly when Firebase Authentication confirms `emailVerified === true`.
 */
export function VerifiedCheckBadge({
  verified,
  size = "md",
  className = "",
}: VerifiedCheckBadgeProps) {
  if (!verified) return null;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-500/15 p-0.5 text-emerald-400 ring-1 ring-emerald-500/40 ${className}`}
      title="Email verified by Firebase Authentication"
      aria-label="Verified email badge"
      data-testid="verified-check-badge"
    >
      <BadgeCheck className={`${SIZE_CLASSES[size]} text-[#22c55e]`} aria-hidden />
    </span>
  );
}
