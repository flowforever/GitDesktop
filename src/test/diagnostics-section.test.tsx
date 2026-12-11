// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiagnosticsSection } from "@/features/settings/DiagnosticsSection";
import { recordDiagnostic } from "@/lib/diagnostics";

const { invoke, isTauri, writeClipboard } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
  writeClipboard: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri }));
vi.mock("@/lib/clipboard", () => ({ writeClipboard }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  invoke.mockReset();
  isTauri.mockReset();
  writeClipboard.mockReset();
});

describe("local diagnostic reports", () => {
  it("generates the last two hours locally and copies or saves exactly the preview", async () => {
    isTauri.mockReturnValue(true);
    const now = Date.parse("2026-12-10T16:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(now);
    const report =
      "GitEverything diagnostic report\n2026-12-10T15:58:00Z updater.check_failed";
    invoke.mockResolvedValueOnce(report).mockResolvedValueOnce(true);
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    expect(invoke).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Generate log report" }),
    );
    expect(invoke).toHaveBeenCalledWith("create_diagnostic_report", {
      startMs: now - 7_200_000,
      endMs: now,
    });
    expect(
      await screen.findByRole("textbox", { name: "Diagnostic report preview" }),
    ).toHaveValue(report);
    await user.click(screen.getByRole("button", { name: "Copy report" }));
    expect(writeClipboard).toHaveBeenCalledWith(report);
    await user.click(screen.getByRole("button", { name: "Save as .txt" }));
    expect(invoke).toHaveBeenLastCalledWith("save_diagnostic_report", {
      report,
    });
    expect(await screen.findByText("Report saved.")).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Last 24 hours" }));
    expect(
      screen.queryByRole("textbox", { name: "Diagnostic report preview" }),
    ).toBeNull();
  });

  it("uses the latest rolling day and validates a custom range before reading logs", async () => {
    isTauri.mockReturnValue(true);
    const now = new Date(2026, 11, 11, 12).getTime();
    vi.spyOn(Date, "now").mockReturnValue(now);
    invoke.mockResolvedValue("Local report");
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    const generate = screen.getByRole("button", {
      name: "Generate log report",
    });
    await user.click(screen.getByRole("radio", { name: "Last 24 hours" }));
    await user.click(generate);
    expect(invoke).toHaveBeenLastCalledWith("create_diagnostic_report", {
      startMs: now - 86_400_000,
      endMs: now,
    });
    await screen.findByRole("textbox", { name: "Diagnostic report preview" });
    await user.click(screen.getByRole("radio", { name: "Custom range" }));
    const from = screen.getByLabelText("From (local time)");
    const to = screen.getByLabelText("To (local time)");
    fireEvent.change(from, { target: { value: "2026-12-11T09:00" } });
    fireEvent.change(to, { target: { value: "2026-12-11T08:00" } });
    await user.click(generate);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Choose a valid range",
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.change(to, { target: { value: "2026-12-11T10:00" } });
    await user.click(generate);
    expect(invoke).toHaveBeenLastCalledWith("create_diagnostic_report", {
      startMs: new Date(2026, 11, 11, 9).getTime(),
      endMs: new Date(2026, 11, 11, 10).getTime(),
    });
  });

  it("does not record in browser mode and exposes only a fixed event code on desktop", () => {
    isTauri.mockReturnValue(false);
    render(<DiagnosticsSection />);
    expect(screen.queryByText("Diagnostic logs")).toBeNull();
    recordDiagnostic("ui_error");
    expect(invoke).not.toHaveBeenCalled();
    isTauri.mockReturnValue(true);
    invoke.mockResolvedValue(undefined);
    recordDiagnostic("ui_error");
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenLastCalledWith("record_diagnostic_event", {
      event: "ui_error",
    });
  });
});
