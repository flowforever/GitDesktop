/** The destination can mount before native Open returns its label. Subscribe
 * first and retain early receipts, without confusing sibling windows. */
export async function prepareRepoWindow({
  listen,
  open,
  cancel,
  timeoutMs = 12_000,
}: {
  listen: (onReady: (label: string) => void) => Promise<() => void>;
  open: () => Promise<string>;
  cancel: (label: string) => Promise<void>;
  timeoutMs?: number;
}): Promise<string> {
  const early = new Set<string>();
  let label: string | undefined;
  let resolve: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unlisten = await listen((receipt) => {
    if (label === undefined) {
      early.add(receipt);
    } else if (receipt === label) {
      resolve?.();
    }
  });
  try {
    label = await open();
    if (!early.has(label)) {
      await new Promise<void>((done, reject) => {
        resolve = done;
        timer = setTimeout(
          () => reject(new Error("The new repository window did not start.")),
          timeoutMs,
        );
      });
    }
    return label;
  } catch (error) {
    if (label !== undefined) await cancel(label).catch(() => undefined);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    unlisten();
  }
}
