import { DIALOG_SCROLL } from "@/components/dialog-scroll";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { ACTIONS, BUILT_IN_KEYS, CATEGORY_ORDER } from "@/lib/hotkeys/registry";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { cn } from "@/lib/utils";

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="shrink-0 rounded-sm border bg-muted px-1.5 py-0.5 font-mono text-xs text-popover-foreground">
      {children}
    </kbd>
  );
}

/**
 * The complete, always-current shortcut reference — rendered from the action
 * registry with the user's own bindings, so it can't drift from reality.
 */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const settings = useSettings();
  const bindings = useEffectiveBindings();
  const refreshBinding = Object.hasOwn(
    settings.data?.hotkeys ?? {},
    "work-refresh",
  )
    ? bindings.get("work-refresh")
    : bindings.get("fetch");
  const paletteBinding = bindings.get("command-palette");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="inset-0 m-auto h-fit w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] translate-none font-sans sm:max-w-3xl data-open:animate-none data-closed:animate-none"
        overlayClassName="bg-black/25 supports-backdrop-filter:backdrop-blur-none"
      >
        <DialogHeader>
          <DialogTitle className="pr-8 font-sans text-base">
            {t("Keyboard shortcuts")}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-5">
            Every action is rebindable in Settings → Keyboard. Unbound actions (
            — ) are still reachable from the command palette
            {paletteBinding ? ` (${formatBinding(paletteBinding)})` : ""}.
          </DialogDescription>
        </DialogHeader>
        <div
          className={cn(
            DIALOG_SCROLL,
            "grid max-h-[65vh] items-start gap-x-10 sm:grid-cols-2",
          )}
        >
          <section className="mb-2 rounded-md border bg-muted/30 p-2.5 sm:col-span-2">
            <h3 className="mb-1.5 text-[13px] font-semibold">
              {t("Quick navigation")}
            </h3>
            <ul className="grid gap-x-6 gap-y-1 text-[13px] leading-5 sm:grid-cols-2">
              {(
                [
                  ["Previous work tab", bindings.get("work-previous-document")],
                  ["Next work tab", bindings.get("work-next-document")],
                  ["My works", bindings.get("open-my-work")],
                  ["Repositories", bindings.get("show-repositories")],
                  ["Close active tab", bindings.get("work-close-review")],
                  ["Focus the filter", bindings.get("focus-filter")],
                  ["Refresh My Works", refreshBinding],
                  ["Review: Changes", bindings.get("review-section-files")],
                ] as const
              ).map(([label, binding]) => (
                <li key={label} className="flex justify-between gap-2">
                  <span>{t(label)}</span>
                  {binding ? (
                    <Kbd>{formatBinding(binding)}</Kbd>
                  ) : (
                    <span aria-label="Unbound">—</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
          {CATEGORY_ORDER.map((category) => (
            <section key={category} className="mb-5">
              <h3 className="mb-1.5 text-[13px] font-semibold">{category}</h3>
              <ul className="space-y-1">
                {ACTIONS.filter((a) => a.category === category).map(
                  (action) => {
                    const binding =
                      action.id === "work-refresh"
                        ? refreshBinding
                        : bindings.get(action.id);
                    return (
                      <li
                        key={action.id}
                        className="flex items-center justify-between gap-3 text-[13px] leading-5"
                      >
                        <span className="min-w-0 truncate">{action.label}</span>
                        {binding ? (
                          <Kbd>{formatBinding(binding)}</Kbd>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </li>
                    );
                  },
                )}
              </ul>
            </section>
          ))}
          <section className="mb-5">
            <h3 className="mb-1.5 text-[13px] font-semibold">Built-in</h3>
            <ul className="space-y-1">
              {BUILT_IN_KEYS.map((row) => (
                <li
                  key={row.keys}
                  className="flex items-center justify-between gap-3 text-[13px] leading-5"
                >
                  <span className="min-w-0">{row.what}</span>
                  <Kbd>
                    {row.binding ? formatBinding(row.binding) : row.keys}
                  </Kbd>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
