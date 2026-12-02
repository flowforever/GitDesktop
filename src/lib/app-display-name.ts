// Rebrand only the fork stable build; upstream and preview keep their own names.
export const appDisplayName =
  import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1"
    ? "GitEverything"
    : "GitDesktop";
