import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type {
  WorkCustomFilter,
  WorkQueueId,
} from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { useSaveSettingsPatch } from "@/lib/settings/queries";
import { toastError } from "@/lib/toast";
import { WORK_CATEGORIES } from "./work-categories";

export function CustomWorkFilterDialog({
  filter,
  filters,
  onComplete,
  onClose,
}: {
  filter?: WorkCustomFilter;
  filters: readonly WorkCustomFilter[];
  onComplete: (id: WorkQueueId) => void;
  onClose: () => void;
}) {
  const t = useT();
  const save = useSaveSettingsPatch();
  const [name, setName] = useState(filter?.name ?? "");
  const [rawLabels, setRawLabels] = useState(filter?.labels.join("\n") ?? "");
  const title = name.trim();
  const labels = [
    ...new Set(
      rawLabels
        .split("\n")
        .map((label) => label.trim())
        .filter(Boolean),
    ),
  ];
  const invalidLabels =
    labels.length > 6 ||
    labels.some((label) => label.includes(",") || /^(any|none)$/i.test(label));
  const duplicate = filters.some(
    (entry) =>
      entry.id !== filter?.id &&
      entry.name.toLowerCase() === title.toLowerCase(),
  );
  const reserved = [
    "team",
    ...WORK_CATEGORIES.flatMap(({ label }) => [label, t(label)]),
  ].some((label) => label.toLowerCase() === title.toLowerCase());
  const valid =
    title && !duplicate && !reserved && labels.length && !invalidLabels;
  function persist(next: WorkCustomFilter[], id: WorkQueueId) {
    void save
      .mutateAsync({ myWorkCustomFilters: next })
      .then(() => onComplete(id))
      .catch(toastError);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pr-8">
            {t(filter ? "Edit filter" : "Add filter")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Show merge requests with any of these labels across your GitLab instances.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || save.isPending) return;
            const id = filter?.id ?? (`custom:${crypto.randomUUID()}` as const);
            const next = { id, name: title, labels };
            persist(
              filter
                ? filters.map((entry) => (entry.id === id ? next : entry))
                : [...filters, next],
              id,
            );
          }}
        >
          <label className="grid gap-2 text-xs">
            {t("Filter name")}
            <Input
              autoFocus
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={duplicate || reserved}
            />
          </label>
          {(duplicate || reserved) && (
            <p className="text-xs text-destructive">
              {t("Choose a different filter name.")}
            </p>
          )}
          <label className="grid gap-2 text-xs">
            {t("Labels")}
            <Textarea
              value={rawLabels}
              onChange={(event) => setRawLabels(event.target.value)}
              rows={5}
              aria-invalid={invalidLabels}
              aria-describedby="custom-filter-label-help"
            />
          </label>
          <p
            id="custom-filter-label-help"
            className="text-xs text-muted-foreground"
          >
            {t(
              "Enter up to six labels, one per line. Commas, Any, and None are not allowed.",
            )}
          </p>
          <DialogFooter>
            {filter && (
              <Button
                type="button"
                variant="destructive"
                className="mr-auto"
                onClick={() =>
                  persist(
                    filters.filter((entry) => entry.id !== filter.id),
                    "team",
                  )
                }
                disabled={save.isPending}
              >
                {t("Remove filter")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={save.isPending}
            >
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!valid || save.isPending}>
              {t("Save filter")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
