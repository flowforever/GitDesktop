import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { followWorkspaceMrLink } from "./review-mr-links";

/** Catch ordinary links outside of rich-text renderers in either app window. */
export function WorkspaceMrLinks() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let mounted = true;
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        hasChordModifier(event) ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Element)
      )
        return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      const href = anchor?.getAttribute("href");
      if (
        href &&
        !anchor?.hasAttribute("download") &&
        followWorkspaceMrLink(href, { queryClient, mounted: () => mounted })
      )
        event.preventDefault();
    }
    document.addEventListener("click", onClick);
    return () => {
      mounted = false;
      document.removeEventListener("click", onClick);
    };
  }, [queryClient]);
  return null;
}
