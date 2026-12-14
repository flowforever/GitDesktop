import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { ContextMenuItem } from "@/components/ui/context-menu";
import { useT } from "@/lib/i18n/runtime";
import type {
  HiddenWorkingPath,
  WorkingPathVisibility,
} from "./hidden-working-paths";

export function HiddenWorkingPathItem({
  item,
  visibility,
}: {
  item: HiddenWorkingPath;
  visibility: WorkingPathVisibility;
}) {
  const t = useT();
  const restore = visibility.ruleFor(item.path, item.folder);
  const Icon = restore ? EyeIcon : EyeSlashIcon;
  const label = restore
    ? t(restore.folder ? "Unhide folder in Changes" : "Unhide file in Changes")
    : t(item.folder ? "Hide folder in Changes" : "Hide file in Changes");
  return (
    <ContextMenuItem
      disabled={!visibility.ready}
      onClick={() => visibility.change(item)}
    >
      <Icon aria-hidden />
      {label}
      {restore && restore.path !== item.path && (
        <span
          className="max-w-36 truncate text-xs text-muted-foreground"
          title={restore.path}
        >
          {restore.path}
        </span>
      )}
    </ContextMenuItem>
  );
}
