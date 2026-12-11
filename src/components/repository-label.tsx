import type { CSSProperties } from "react";
import { Badge } from "@/components/ui/badge";

function labelStyle(rawColor: unknown): CSSProperties | undefined {
  const color = typeof rawColor === "string" ? rawColor.replace(/^#/, "") : "";
  if (!/^[\da-f]{6}$/i.test(color)) return undefined;
  const rgb = Number.parseInt(color, 16);
  const channel = (shift: number) => {
    const value = ((rgb >> shift) & 0xff) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  return {
    backgroundColor: `#${color}`,
    borderColor: `#${color}`,
    color: luminance > 0.179 ? "#000000" : "#ffffff",
  };
}

/** Compact provider label used on both My Works and Review. */
export function RepositoryLabel({
  name,
  color,
}: {
  name: string;
  color?: string | null;
}) {
  return (
    <Badge
      variant="outline"
      className="h-4 min-w-0 max-w-full rounded-[4px] bg-muted/40 font-normal text-foreground"
      style={labelStyle(color)}
    >
      <span className="truncate" title={name}>
        {name}
      </span>
    </Badge>
  );
}
