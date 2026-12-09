import { CommandIcon, FileIcon, SparkleIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import type { ComposerChoice, MrChatCompletion } from "./completion";

const labels = {
  command: "Slash commands",
  skill: "Harness skills",
  file: "Tracked repository files",
} as const;
const icons = { command: CommandIcon, skill: SparkleIcon, file: FileIcon };

export function ComposerSuggestions({
  menu,
  onPick,
}: {
  menu: MrChatCompletion;
  onPick: (choice: ComposerChoice) => void;
}) {
  const t = useT();
  const activeOption = useRef<HTMLButtonElement>(null);
  const active = menu.active;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reveal the newly highlighted row
  useEffect(() => {
    activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  if (!menu.token) return null;
  const { kind } = menu.token;
  const Icon = icons[kind];
  const label = t(labels[kind]);
  return (
    <div className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-56 overflow-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
      <div className="px-2 pt-1 pb-1.5 text-[11px] font-medium text-muted-foreground">
        {label}
      </div>
      <div id={menu.id} role="listbox" aria-label={label}>
        {menu.choices.map((choice, i) => (
          <button
            key={choice.value}
            ref={i === active ? activeOption : undefined}
            id={`${menu.id}-${i}`}
            type="button"
            tabIndex={-1}
            role="option"
            aria-selected={i === active}
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={() => menu.highlight(i)}
            onClick={() => onPick(choice)}
            className={cn(
              "flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs",
              i === active && "bg-accent text-accent-foreground",
            )}
          >
            <Icon
              size={14}
              aria-hidden
              className="shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 break-all">
              <span className="block font-medium">{choice.value}</span>
              {choice.detail && (
                <span className="line-clamp-2 text-[11px] text-muted-foreground">
                  {choice.detail}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      {menu.choices.length === 0 && (
        <p role="status" className="px-2 pb-2 text-xs text-muted-foreground">
          {menu.loading
            ? t("Loading…")
            : menu.failed
              ? t("Suggestions unavailable")
              : t("No matching suggestions")}
        </p>
      )}
    </div>
  );
}
