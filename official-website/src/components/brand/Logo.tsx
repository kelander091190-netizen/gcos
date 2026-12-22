import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({
  size = 32,
  showWord = true,
  className,
  inverse = false,
}: {
  size?: number;
  showWord?: boolean;
  className?: string;
  inverse?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-lg"
        style={{ width: size, height: size }}
      >
        <Image
          src="/gcos-logo.svg"
          alt="GCOS"
          width={size}
          height={size}
          unoptimized
        />
      </span>
      {showWord && (
        <span
          className={cn(
            "text-[17px] font-bold tracking-tight",
            inverse ? "text-white" : "text-ink"
          )}
        >
          GCOS
        </span>
      )}
    </span>
  );
}
