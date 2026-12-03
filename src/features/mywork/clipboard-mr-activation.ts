type Activation = {
  read: () => Promise<string | null>;
  // Snapshot the interaction epoch before awaiting the OS or the forge.
  guard: () => () => boolean;
  open: (
    url: string,
    stillCurrent: () => boolean,
    stillFocused: () => boolean,
  ) => Promise<void>;
};

/** One local clipboard check per foreground transition, never a polling loop. */
export function clipboardMrActivation({ read, guard, open }: Activation) {
  let active: boolean | undefined;
  let alive = true;
  let generation = 0;
  let pending: (() => Promise<void>) | undefined;
  let busy = false;
  let consumed: string | null = null;

  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (pending) {
        const next = pending;
        pending = undefined;
        await next();
      }
    } finally {
      busy = false;
    }
  }

  return {
    focus(focused: boolean) {
      if (!alive || focused === active) return;
      active = focused;
      const requested = ++generation;
      if (!focused) {
        pending = undefined;
        return;
      }
      const canOpen = guard();
      const stillFocused = () => alive && requested === generation;
      const stillCurrent = () => stillFocused() && canOpen();

      pending = async () => {
        if (!stillCurrent()) return;
        try {
          const url = await read();
          if (!stillCurrent() || consumed === url) return;
          try {
            if (url) await open(url, stillCurrent, stillFocused);
          } finally {
            // A blur while waiting for the forge did not open anything. Let
            // the next activation inspect that MR rather than consuming it.
            if (stillFocused()) consumed = url;
          }
        } catch {
          // Clipboard access is opportunistic. A denied read or an unavailable
          // MR must not cause a prompt/retry loop or display raw clipboard text.
        }
      };
      void drain();
    },
    dispose() {
      alive = false;
      ++generation;
      pending = undefined;
    },
  };
}
