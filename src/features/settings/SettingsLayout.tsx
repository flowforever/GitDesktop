import { type ReactNode, useId } from "react";

export function SettingsHeading({
  title,
  description,
  badge,
}: {
  title: string;
  description: ReactNode;
  badge?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {badge && (
        <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
          {badge}
        </span>
      )}
    </div>
  );
}

export function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      <div className="divide-y rounded-xl border bg-card">{children}</div>
    </section>
  );
}

export function SettingsRow({
  children,
  control,
}: {
  children: ReactNode;
  control: ReactNode;
}) {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-[1_1_12rem] space-y-1 text-xs text-muted-foreground">
        {children}
      </div>
      <div className="ml-auto max-w-full shrink-0">{control}</div>
    </div>
  );
}
