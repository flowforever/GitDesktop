import { bindingToAriaKeyshortcuts, formatBinding } from "./binding";

export function shortcutTitle(label: string, binding?: string | null): string {
  return binding ? `${label} (${formatBinding(binding)})` : label;
}

export function shortcutAria(binding?: string | null): string | undefined {
  return binding ? bindingToAriaKeyshortcuts(binding) : undefined;
}
