import { UploadSimpleIcon } from "@phosphor-icons/react";
import { getIdentifier } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check, type Update } from "@tauri-apps/plugin-updater";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { recordDiagnostic } from "@/lib/diagnostics";
import { isMac } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { hasReleaseHistoryRange } from "./release-history";
import { UpdateReleaseHistory } from "./UpdateReleaseHistory";

const UPDATE_FREQUENCY_LABELS = {
  "1": "Every hour",
  "2": "Every 2 hours",
  "4": "Every 4 hours",
  "8": "Every 8 hours",
  "24": "Every 24 hours",
} as const;
type UpdateFrequency = keyof typeof UPDATE_FREQUENCY_LABELS;
const DEFAULT_UPDATE_FREQUENCY: UpdateFrequency = "4";
const UPDATE_FREQUENCY_KEY = "giteverything.updater.stable.checkIntervalHours";

function isUpdateFrequency(value: unknown): value is UpdateFrequency {
  return (
    typeof value === "string" && Object.hasOwn(UPDATE_FREQUENCY_LABELS, value)
  );
}

function readUpdateFrequency(): UpdateFrequency {
  try {
    const value = window.localStorage.getItem(UPDATE_FREQUENCY_KEY);
    if (isUpdateFrequency(value)) return value;
  } catch {
    // Use the default when storage is unavailable.
  }
  return DEFAULT_UPDATE_FREQUENCY;
}
const STABLE_CLOCK_POLL_INTERVAL = 60 * 1000;
const STABLE_RETRY_INTERVAL = 5 * 60 * 1000;
const STABLE_LAST_SUCCESS_KEY = "giteverything.updater.stable.lastSuccessAt";

function readStableLastSuccess(): number | null {
  try {
    const stored = window.localStorage.getItem(STABLE_LAST_SUCCESS_KEY);
    const time = Number(stored);
    return stored !== null && Number.isSafeInteger(time) && time >= 0
      ? time
      : null;
  } catch {
    return null;
  }
}

function recordStableLastSuccess(time: number) {
  try {
    window.localStorage.setItem(STABLE_LAST_SUCCESS_KEY, String(time));
  } catch {
    // The in-memory timestamp still works when storage is unavailable.
  }
}

function isRecent(time: number | null, now: number, interval: number) {
  return time !== null && now >= time && now - time < interval;
}

type InstallState = "available" | "installing" | "installed" | "failed";

// A dismissed version stays dismissed for automatic checks in this app
// session, including a remount. An explicit manual check can show it again.
const dismissedVersions = new Set<string>();

function closeUpdate(update: Update) {
  void update.close().catch(() => undefined);
}

type TitleBarUpdate = {
  version: string;
  installedVersion: string;
  state: InstallState;
  dialogOpen: boolean;
  install: () => void;
};

const UpdateCheckContext = createContext<{
  check: () => void;
  checkOnOpen?: () => void;
  frequency?: {
    value: UpdateFrequency;
    set: (value: UpdateFrequency) => void;
  };
  checking: boolean;
  message: string;
  button: RefObject<HTMLButtonElement | null>;
  titleBar: TitleBarUpdate | null;
} | null>(null);

/** Settings borrows the single application-wide update check. */
export function CheckForUpdates({
  checkOnMount = false,
}: {
  checkOnMount?: boolean;
}) {
  const t = useT();
  const update = useContext(UpdateCheckContext);
  const checkOnOpen = update?.checkOnOpen;
  useEffect(() => {
    if (checkOnMount) checkOnOpen?.();
  }, [checkOnMount, checkOnOpen]);
  if (!update) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={update.button}
          variant="outline"
          size="sm"
          disabled={update.checking}
          onClick={update.check}
        >
          {t(update.checking ? "Checking for updates…" : "Check for updates")}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {t(update.message)}
        </span>
      </div>
      {update.frequency && <UpdateFrequencyControl {...update.frequency} />}
    </div>
  );
}

function UpdateFrequencyControl({
  value,
  set,
}: {
  value: UpdateFrequency;
  set: (value: UpdateFrequency) => void;
}) {
  const t = useT();
  const label = useId();
  const description = useId();
  const items = Object.entries(UPDATE_FREQUENCY_LABELS).map(
    ([value, text]) => ({
      value,
      label: t(text),
    }),
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium" id={label}>
          {t("Automatic update check frequency")}
        </p>
        <p className="text-xs text-muted-foreground" id={description}>
          {t(
            "Applies while GitEverything is running. Opening About still checks immediately.",
          )}
        </p>
      </div>
      <Select
        value={value}
        items={items}
        onValueChange={(next) => {
          if (isUpdateFrequency(next)) set(next);
        }}
      >
        <SelectTrigger
          className="w-36 rounded-lg"
          aria-labelledby={label}
          aria-describedby={description}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Stable automatic checks are passive until the user opens this control. */
export function TitleBarUpdateReminder() {
  const update = useContext(UpdateCheckContext)?.titleBar;
  return update ? (
    <TitleBarUpdatePopover key={update.version} update={update} />
  ) : null;
}

function TitleBarUpdatePopover({ update }: { update: TitleBarUpdate }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const installing = update.state === "installing";
  const installed = update.state === "installed";
  const label = t(installed ? "Restart to update" : "Update available");
  return (
    <Popover
      open={open && !update.dialogOpen}
      onOpenChange={(next) => {
        if (next || !installing) setOpen(next);
      }}
    >
      <PopoverTrigger
        aria-label={`${label}: ${update.version}`}
        title={`${label}: ${update.version}`}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 text-xs font-semibold whitespace-nowrap text-primary hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <UploadSimpleIcon aria-hidden className="size-3.5" />
        <span className="hidden min-[520px]:inline">{label}</span>
        <span className="hidden font-normal tabular-nums min-[720px]:inline">
          {update.version}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 rounded-xl p-4">
        <div className="space-y-1">
          <PopoverTitle className="font-semibold">
            GitEverything {update.version}
          </PopoverTitle>
          <PopoverDescription>
            {installed
              ? "Restart GitEverything to use this version."
              : "A new version is ready to download."}
          </PopoverDescription>
        </div>
        {open &&
          !installed &&
          hasReleaseHistoryRange(update.installedVersion, update.version) && (
            <UpdateReleaseHistory
              installed={update.installedVersion}
              candidate={update.version}
            />
          )}
        {update.state !== "available" && !installed && (
          <p role="status">{installMessage(update.state, "GitEverything")}</p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={installing}
            onClick={() => setOpen(false)}
          >
            {t(installed ? "Close" : "Later")}
          </Button>
          {!installing && !installed && (
            <Button type="button" size="sm" onClick={update.install}>
              {t(update.state === "failed" ? "Try again" : "Download update")}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function installMessage(state: InstallState, name: string) {
  switch (state) {
    case "installing":
      return isMac
        ? "Downloading and verifying the disk image…"
        : "Downloading and installing the update…";
    case "installed":
      return `Update installed. Restart ${name} to use it.`;
    case "failed":
      return isMac
        ? "The disk image could not be verified or opened. You can try again."
        : "The update could not be installed. You can try again.";
    default:
      return null;
  }
}

// Keep one check and one signed installer handle in the main app shell.
export function PreviewUpdateNotice({
  children,
  enabled = true,
  forkStable = false,
}: {
  children?: ReactNode;
  enabled?: boolean;
  forkStable?: boolean;
}) {
  const t = useT();
  const name = forkStable ? "GitEverything" : "GitDesktop Preview";
  const [eligible, setEligible] = useState(false);
  const [version, setVersion] = useState("");
  const [open, setOpen] = useState(false);
  const [installState, setInstallState] = useState<InstallState>("available");
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  const pending = useRef(false);
  const showCheckResult = useRef(false);
  const [frequency, setFrequency] = useState(readUpdateFrequency);
  // The same poll and native focus listener remain running when the preference changes.
  const frequencyRef = useRef(frequency);
  const changeFrequency = useCallback((value: UpdateFrequency) => {
    frequencyRef.current = value;
    setFrequency(value);
    try {
      window.localStorage.setItem(UPDATE_FREQUENCY_KEY, value);
    } catch {
      // The selection still applies for this window when persistence is unavailable.
    }
  }, []);
  const lastSuccess = useRef<number | null>(null);
  const lastAttempt = useRef<number | null>(null);
  const resource = useRef<Update | null>(null);
  const installing = useRef(false);
  const installed = useRef(false);
  const later = useRef<HTMLButtonElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);

  const checkForUpdate = useCallback(
    async (source: "background" | "about" | "manual") => {
      const manual = source === "manual";
      if (
        !mounted.current ||
        installing.current ||
        installed.current ||
        (!forkStable && resource.current)
      )
        return;
      // Opening About during startup or a background check uses that request,
      // but asks for its result to be displayed inline.
      if (pending.current) {
        if (source !== "background") showCheckResult.current = true;
        return;
      }
      pending.current = true;
      showCheckResult.current = source !== "background";
      if (forkStable) lastAttempt.current = Date.now();
      setChecking(true);
      setMessage("");
      try {
        const candidate = await check({ timeout: 10_000 });
        recordDiagnostic(
          candidate ? "update_available" : "update_not_available",
        );
        if (!mounted.current || installing.current || installed.current) {
          if (candidate) closeUpdate(candidate);
          return;
        }
        if (forkStable) {
          lastSuccess.current = Date.now();
          recordStableLastSuccess(lastSuccess.current);
        }
        if (!candidate) {
          if (forkStable && resource.current) {
            closeUpdate(resource.current);
            resource.current = null;
            setVersion("");
            setOpen(false);
          }
          if (showCheckResult.current)
            setMessage(
              forkStable
                ? "No update is available."
                : "No preview update is available.",
            );
          return;
        }
        if (showCheckResult.current) setMessage("Update available");
        if (!manual && dismissedVersions.has(candidate.version)) {
          closeUpdate(candidate);
          return;
        }
        const previous = resource.current;
        if (previous?.version === candidate.version) {
          if (previous !== candidate) closeUpdate(candidate);
        } else {
          if (previous) closeUpdate(previous);
          resource.current = candidate;
          setInstallState("available");
          setVersion(candidate.version);
        }
        if (!forkStable || manual) setOpen(true);
      } catch {
        recordDiagnostic("update_check_failed");
        // An offline or unavailable update feed never blocks startup.
        if (showCheckResult.current && mounted.current)
          setMessage("Could not check for updates. Try again.");
      } finally {
        pending.current = false;
        if (mounted.current) setChecking(false);
      }
    },
    [forkStable],
  );

  const checkOnOpen = useCallback(() => {
    void checkForUpdate("about");
  }, [checkForUpdate]);

  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let active = true;
    let timer: number | undefined;
    let nativeFocus: Promise<() => void> | undefined;
    const checkIfDue = () => {
      const now = Date.now();
      if (
        active &&
        !isRecent(
          lastSuccess.current,
          now,
          Number(frequencyRef.current) * 60 * 60 * 1000,
        ) &&
        !isRecent(lastAttempt.current, now, STABLE_RETRY_INTERVAL)
      ) {
        void checkForUpdate("background");
      }
    };
    const checkIfVisible = () => {
      if (!document.hidden) checkIfDue();
    };
    mounted.current = true;
    void getIdentifier()
      .then((identifier) => {
        if (
          active &&
          (forkStable
            ? identifier === "io.github.flowforever.gitdesktop"
            : identifier === "com.thebguy.gitdesktop.preview" ||
              identifier === "com.thebguy.gitdesktop.preview.staging")
        ) {
          setEligible(true);
          if (forkStable) {
            lastSuccess.current = readStableLastSuccess();
            // Focus/visibility cover reopening a window; the short clock poll
            // also catches wake when the app was already the active window.
            window.addEventListener("focus", checkIfDue);
            window.addEventListener("online", checkIfDue);
            document.addEventListener("visibilitychange", checkIfVisible);
            timer = window.setInterval(checkIfDue, STABLE_CLOCK_POLL_INTERVAL);
            nativeFocus = Promise.resolve().then(() =>
              getCurrentWindow().onFocusChanged(({ payload }) => {
                if (payload) checkIfDue();
              }),
            );
            void nativeFocus.catch(() => undefined);
          }
          // Keep the startup check so a fresh process can restore its reminder.
          void checkForUpdate("background");
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      window.clearInterval(timer);
      void nativeFocus?.then((unlisten) => unlisten()).catch(() => undefined);
      window.removeEventListener("focus", checkIfDue);
      window.removeEventListener("online", checkIfDue);
      document.removeEventListener("visibilitychange", checkIfVisible);
      mounted.current = false;
      if (resource.current) closeUpdate(resource.current);
      resource.current = null;
    };
  }, [checkForUpdate, enabled, forkStable]);

  const dismiss = (handoff = false) => {
    setOpen(false);
    if (forkStable && !handoff) return;
    const candidate = resource.current;
    if (!candidate) return;
    dismissedVersions.add(candidate.version);
    closeUpdate(candidate);
    resource.current = null;
    setVersion("");
  };

  const install = async () => {
    const update = resource.current;
    if (!update || installing.current) return;
    installing.current = true;
    setInstallState("installing");
    recordDiagnostic("update_install_started");
    try {
      // Tauri verifies the signed bytes and the signed version. Do not bypass
      // the plugin to fetch a URL from the update feed manually.
      if (isMac) {
        const quitting = await invoke<boolean>("preview_open_signed_dmg", {
          expectedVersion: update.version,
        });
        recordDiagnostic("update_installer_ready");
        if (!mounted.current) return;
        // The macOS quit guard may open its own confirmation for parked writes.
        // Close this dialog so it doesn't compete with that confirmation.
        dismiss(true);
        const handoffMessage = quitting
          ? `Disk image opened. Quitting ${name}…`
          : `Disk image opened. Quit ${name} before replacing it in Applications.`;
        setMessage(handoffMessage);
        // A startup prompt can be accepted from any screen, including one
        // where the About status text is not mounted.
        if (!checkButton.current) toast.info(handoffMessage);
      } else {
        await update.downloadAndInstall(undefined, {
          restartAfterInstall: false,
          timeout: 120_000,
        });
        recordDiagnostic("update_installer_ready");
        installed.current = true;
        if (mounted.current) setInstallState("installed");
      }
    } catch {
      recordDiagnostic("update_install_failed");
      if (mounted.current) setInstallState("failed");
    } finally {
      installing.current = false;
    }
  };

  const installedVersion = resource.current?.currentVersion ?? "";
  return (
    <UpdateCheckContext.Provider
      value={
        enabled && eligible
          ? {
              check: () => void checkForUpdate("manual"),
              checkOnOpen: forkStable ? checkOnOpen : undefined,
              frequency: forkStable
                ? { value: frequency, set: changeFrequency }
                : undefined,
              checking,
              message,
              button: checkButton,
              titleBar:
                forkStable && version
                  ? {
                      version,
                      installedVersion,
                      state: installState,
                      dialogOpen: open,
                      install: () => void install(),
                    }
                  : null,
            }
          : null
      }
    >
      {children}
      {enabled && eligible && (
        <Dialog
          open={open}
          onOpenChange={(open, details) => {
            if (open) return;
            if (installing.current) details.cancel();
            else dismiss();
          }}
        >
          <DialogContent
            aria-label={`${name} update`}
            initialFocus={() => later.current}
            finalFocus={() => checkButton.current}
            showCloseButton={false}
          >
            <DialogHeader>
              <DialogTitle>{name} update</DialogTitle>
              <DialogDescription>
                {name} {version} is available.
                {isMac &&
                  ` The app will download and verify the disk image, open it, then quit so you can replace it in Applications. This ${forkStable ? "build" : "preview"} is not Apple-notarized.`}
              </DialogDescription>
            </DialogHeader>
            {open &&
              forkStable &&
              hasReleaseHistoryRange(installedVersion, version) && (
                <UpdateReleaseHistory
                  key={`${installedVersion}:${version}`}
                  installed={installedVersion}
                  candidate={version}
                />
              )}
            {installState !== "available" && (
              <p role="status">{installMessage(installState, name)}</p>
            )}
            <DialogFooter>
              <Button
                ref={later}
                variant="outline"
                size="sm"
                disabled={installState === "installing"}
                onClick={() => dismiss()}
              >
                {t(installState === "installed" ? "Close" : "Later")}
              </Button>
              {(installState === "available" || installState === "failed") && (
                <Button size="sm" onClick={() => void install()}>
                  {t(
                    installState === "available"
                      ? "Download update"
                      : "Try again",
                  )}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </UpdateCheckContext.Provider>
  );
}
