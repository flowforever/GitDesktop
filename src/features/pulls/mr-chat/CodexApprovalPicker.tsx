import {
  CaretDownIcon,
  HandIcon,
  LockIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import type { CodexApprovalChoice } from "./codex-approval";

const OPTIONS = {
  ask: {
    label: "Ask for approval",
    help: "Ask before Codex can run supported actions outside its sandbox.",
    Icon: HandIcon,
  },
  "auto-review": {
    label: "Approve for me",
    help: "Use Codex automatic review for actions that require approval.",
    Icon: ShieldCheckIcon,
  },
  "full-access": {
    label: "Full access",
    help: "Use Codex without its filesystem or network sandbox.",
    Icon: ShieldWarningIcon,
  },
  checkout: {
    label: "Checkout only",
    help: "Keep the current sandbox without asking to expand it.",
    Icon: LockIcon,
  },
} as const;
const choices = ["ask", "auto-review", "full-access", "checkout"] as const;

export function CodexApprovalPicker({
  value,
  disabled,
  onChange,
  readOnly,
  permissionDescription,
  onReadOnlyChange,
}: {
  value: CodexApprovalChoice;
  disabled: boolean;
  onChange: (value: CodexApprovalChoice) => void;
  readOnly: boolean;
  permissionDescription: string;
  onReadOnlyChange: (value: boolean) => void;
}) {
  const t = useT();
  const label = t(OPTIONS[value].label);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-label={t("Codex action approvals")}
            title={readOnly ? `${label} · ${t("Read-only")}` : label}
            aria-description={permissionDescription}
            className="max-w-32 shrink-0 gap-1 rounded-full px-2 text-muted-foreground"
          />
        }
      >
        <span className="truncate">{readOnly ? t("Read-only") : label}</span>
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="top"
        className="w-80 max-w-[calc(100vw-2rem)] rounded-xl p-1.5"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t("How should Codex actions be approved?")}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            const choice = choices.find((entry) => entry === next);
            if (choice && choice !== value && !disabled) onChange(choice);
          }}
        >
          {choices.map((choice) => {
            const { label: name, help, Icon } = OPTIONS[choice];
            return (
              <DropdownMenuRadioItem
                key={choice}
                value={choice}
                aria-label={t(name)}
                aria-description={t(help)}
                className={cn(
                  "items-start gap-2 rounded-lg py-2",
                  choice === "full-access" && "text-destructive",
                )}
              >
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block font-medium">{t(name)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(help)}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={readOnly}
          disabled={value === "full-access"}
          onCheckedChange={(checked) => {
            if (!disabled && value !== "full-access") onReadOnlyChange(checked);
          }}
          aria-label={t("Read-only")}
          aria-description={t(
            "Keep this chat from changing files in the checkout.",
          )}
          className="rounded-lg"
        >
          <LockIcon aria-hidden />
          {t("Read-only")}
        </DropdownMenuCheckboxItem>
        <p className="px-2 py-1 text-xs text-muted-foreground">
          {t("Applies to this chat, starting with the next reply.")}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
