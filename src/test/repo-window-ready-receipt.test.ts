import { describe, expect, it, vi } from "vitest";
import { prepareRepoWindow } from "@/features/repo-windows/ready-receipt";

function harness() {
  let emit: (label: string) => void = () => undefined;
  const unlisten = vi.fn();
  return {
    listen: async (receive: (label: string) => void) => {
      emit = receive;
      return unlisten;
    },
    emit: (label: string) => emit(label),
    unlisten,
    cancel: vi.fn(async (_label: string) => undefined),
  };
}

describe("prepareRepoWindow", () => {
  it("keeps an exact readiness receipt arriving before native open returns", async () => {
    const h = harness();
    await expect(
      prepareRepoWindow({
        ...h,
        open: async () => {
          h.emit("repo-work-1");
          return "repo-work-1";
        },
      }),
    ).resolves.toBe("repo-work-1");
    expect(h.unlisten).toHaveBeenCalledOnce();
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("ignores an unrelated receipt and disposes an unready target", async () => {
    const h = harness();
    await expect(
      prepareRepoWindow({
        ...h,
        timeoutMs: 1,
        open: async () => {
          h.emit("repo-work-2");
          return "repo-work-1";
        },
      }),
    ).rejects.toThrow("did not start");
    expect(h.cancel).toHaveBeenCalledExactlyOnceWith("repo-work-1");
    expect(h.unlisten).toHaveBeenCalledOnce();
  });

  it("cleans up its subscription when native open fails", async () => {
    const h = harness();
    await expect(
      prepareRepoWindow({
        ...h,
        open: async () => {
          throw new Error("open failed");
        },
      }),
    ).rejects.toThrow("open failed");
    expect(h.cancel).not.toHaveBeenCalled();
    expect(h.unlisten).toHaveBeenCalledOnce();
  });
});
