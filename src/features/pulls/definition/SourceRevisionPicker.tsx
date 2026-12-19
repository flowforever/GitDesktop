import { useEffect, useState } from "react";
import {
  type CodeSourceRefKind,
  gitCodeSourceRefs,
} from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import { useT } from "@/lib/i18n/runtime";

export type SourceRevisionChoice = {
  path: string;
  kind: CodeSourceRefKind | "commit" | "version-tag";
  ref: string;
};

export function SourceRevisionPicker({
  packageName,
  version,
  repos,
  onChoose,
  onCancel,
}: {
  packageName: string;
  version: string | null;
  repos: readonly { path: string; name: string }[];
  onChoose: (choice: SourceRevisionChoice) => Promise<boolean>;
  onCancel: () => void;
}) {
  const t = useT();
  const [path, setPath] = useState("");
  const [kind, setKind] = useState<CodeSourceRefKind | "commit">("tag");
  const [ref, setRef] = useState("");
  const [loading, setLoading] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refs, setRefs] = useState<string[]>([]);
  useEffect(() => {
    let canceled = false;
    if (path && kind !== "commit") {
      void gitCodeSourceRefs(path, kind).then(
        (values) => {
          if (canceled) return;
          setRefs(values);
          setLoading(false);
        },
        () => {
          if (canceled) return;
          setFailed(true);
          setLoading(false);
        },
      );
    }
    return () => {
      canceled = true;
    };
  }, [path, kind]);
  const selected = repos.some((repo) => repo.path === path);
  const canOpen =
    selected &&
    !choosing &&
    !loading &&
    (kind === "commit" ? FULL_OID_RE.test(ref.trim()) : refs.includes(ref));
  const [tagNotFound, setTagNotFound] = useState(false);
  function choose(choice: SourceRevisionChoice) {
    setChoosing(true);
    setFailed(false);
    setTagNotFound(false);
    const onError = () => {
      if (choice.kind === "version-tag") setTagNotFound(true);
      else setFailed(true);
    };
    void onChoose(choice)
      .then((opened) => {
        if (!opened) onError();
      }, onError)
      .finally(() => setChoosing(false));
  }
  const input = "h-8 min-w-0 rounded border border-border bg-background px-2";
  return (
    <form
      className="space-y-3 border-t border-border p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canOpen) return;
        choose({ path, kind, ref: ref.trim() });
      }}
    >
      <div>
        <div className="font-medium">{t("Choose source revision")}</div>
        <div className="break-all text-muted-foreground">
          {packageName}
          {version ? `@${version}` : ""}
        </div>
      </div>
      <fieldset className="grid gap-2" disabled={choosing}>
        <label className="grid gap-1">
          {t("Repository")}
          <select
            className={input}
            value={path}
            onChange={(event) => {
              const value = event.target.value;
              setPath(value);
              setTagNotFound(false);
              setRef("");
              setRefs([]);
              setFailed(false);
              setLoading(!!value && kind !== "commit");
            }}
          >
            <option value="">{t("Select an added repository")}</option>
            {repos.map((repo) => (
              <option key={repo.path} value={repo.path}>
                {repo.name} · {repo.path}
              </option>
            ))}
          </select>
        </label>
        {version && selected && (
          <button
            type="button"
            className="w-fit rounded border border-border px-2.5 py-1 text-xs hover:bg-muted"
            onClick={() => choose({ path, kind: "version-tag", ref: version })}
          >
            {t("Use matching version tag")}
          </button>
        )}
        {tagNotFound && (
          <p role="status" className="text-xs text-muted-foreground">
            {t(
              "No unique source was found for this version. Choose a local revision below.",
            )}
          </p>
        )}
        <div
          role="group"
          aria-label="Revision type"
          className="flex w-fit gap-1 rounded-md border border-border p-0.5"
        >
          {(["branch", "tag", "commit"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              className={`rounded px-2.5 py-1 capitalize ${kind === value ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60"}`}
              onClick={() => {
                if (value === kind) return;
                setKind(value);
                setRef("");
                setRefs([]);
                setFailed(false);
                setLoading(!!path && value !== "commit");
              }}
            >
              {t(
                value === "branch"
                  ? "Branch"
                  : value === "tag"
                    ? "Tag"
                    : "Commit",
              )}
            </button>
          ))}
        </div>
        {kind === "commit" ? (
          <label className="grid gap-1">
            {t("Full commit ID")}
            <input
              className={input}
              value={ref}
              onChange={(event) => setRef(event.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
        ) : (
          <label className="grid gap-1">
            {t(kind === "tag" ? "Local tag" : "Local branch")}
            <select
              className={input}
              value={ref}
              disabled={!selected || loading}
              onChange={(event) => setRef(event.target.value)}
            >
              <option value="">
                {t(loading ? "Loading…" : "Select a revision")}
              </option>
              {refs.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {failed && (
        <p role="status">
          Could not locate this package at the selected local revision.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Opens the selected commit as manually specified source. It does not
        verify the npm release.
      </p>
      <div className="flex justify-end gap-2">
        <button
          className="rounded px-2 py-1 hover:bg-muted"
          type="button"
          onClick={onCancel}
          disabled={choosing}
        >
          {t("Cancel")}
        </button>
        <button
          className="rounded border border-border px-2 py-1 hover:bg-muted disabled:opacity-50"
          type="submit"
          disabled={!canOpen}
        >
          {t("Open source")}
        </button>
      </div>
    </form>
  );
}
