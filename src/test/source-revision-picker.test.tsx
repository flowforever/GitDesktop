import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SourceRevisionPicker } from "@/features/pulls/definition/SourceRevisionPicker";
import { installTransport } from "@/lib/transport";

describe("source revision picker", () => {
  it("requires an explicit repository and complete commit ID", async () => {
    const choose = vi.fn(async () => true);
    render(
      <SourceRevisionPicker
        version="2.4.1"
        packageName="@team/sdk"
        repos={[{ path: "/repo/sdk", name: "sdk" }]}
        onChoose={choose}
        onCancel={vi.fn()}
      />,
    );
    const open = screen.getByRole("button", { name: "Open source" });
    expect((open as HTMLButtonElement).disabled).toBe(true);
    const commit = screen.getByRole("button", { name: "Commit" });
    fireEvent.click(commit);
    expect(commit).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Repository"), {
      target: { value: "/repo/sdk" },
    });
    const input = screen.getByLabelText("Full commit ID");
    fireEvent.change(input, { target: { value: "release~1" } });
    expect((open as HTMLButtonElement).disabled).toBe(true);
    const ref = "a".repeat(40);
    fireEvent.change(input, { target: { value: ref } });
    fireEvent.click(open);
    await waitFor(() =>
      expect(choose).toHaveBeenCalledWith({
        kind: "commit",
        path: "/repo/sdk",
        ref,
      }),
    );
  });

  it("lists refs from the chosen repository and cancel does not open anything", async () => {
    const choose = vi.fn(async () => true);
    const cancel = vi.fn();
    installTransport({
      invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
        expect(command).toBe("git_code_source_refs");
        expect(args).toEqual({ repoPath: "/repo/sdk", kind: "tag" });
        return ["v2.4.1"] as T;
      },
    });
    render(
      <SourceRevisionPicker
        version="2.4.1"
        packageName="@team/sdk"
        repos={[{ path: "/repo/sdk", name: "sdk" }]}
        onChoose={choose}
        onCancel={cancel}
      />,
    );
    fireEvent.change(screen.getByLabelText("Repository"), {
      target: { value: "/repo/sdk" },
    });
    await screen.findByRole("option", { name: "v2.4.1" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(choose).not.toHaveBeenCalled();
  });
});
