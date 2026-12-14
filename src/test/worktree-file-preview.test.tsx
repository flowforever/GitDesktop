import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorktreeFilePreview } from "@/features/repository/WorktreeFilePreview";
import { type FileBytes, gitFileBase64 } from "@/lib/git/api/workingtree";

vi.mock("@/lib/git/api/workingtree", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/workingtree")>()),
  gitFileBase64: vi.fn(),
}));

const repo = "/demo/linked-worktree";
const bytes = (text: string, mime: string | null = null): FileBytes => ({
  base64: btoa(text),
  mime,
  tooLarge: false,
  size: text.length,
});

function show(path: string, embedded = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function view(repoPath: string, file: string) {
    return (
      <QueryClientProvider client={client}>
        <WorktreeFilePreview
          repoPath={repoPath}
          path={file}
          embedded={embedded}
        />
      </QueryClientProvider>
    );
  }
  const rendered = render(view(repo, path));
  return {
    ...rendered,
    open: (newPath: string, worktree: string = repo) =>
      rendered.rerender(view(worktree, newPath)),
  };
}

afterEach(() => vi.mocked(gitFileBase64).mockReset());

describe("Changes All files worktree preview", () => {
  it("finds and advances through matches only in the selected unchanged file", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64)
      .mockResolvedValueOnce(bytes("const needle = 'NEEDLE';"))
      .mockResolvedValueOnce(bytes("const different = 1;"));
    const view = show("src/old.ts", true);
    await user.click(
      await screen.findByRole("button", { name: "Find in file" }),
    );
    const input = screen.getByRole("searchbox", { name: "Find in file" });
    expect(input).toHaveFocus();
    await user.type(input, "needle");
    expect(await screen.findByText("1 of 2")).toBeVisible();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("2 of 2")).toBeVisible();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(await screen.findByText("1 of 2")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Match case" }));
    expect(await screen.findByText("1 of 1")).toBeVisible();
    view.open("src/next.ts");
    await screen.findByRole("button", { name: "Find in file" });
    expect(
      screen.getByRole("region", { name: "Read-only file preview" }),
    ).toHaveTextContent("const different = 1;");
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("searches the visible Markdown view, not the hidden source", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64).mockResolvedValueOnce(
      bytes("# Topic\n\n**needle**"),
    );
    show("docs/README.md", true);
    await user.click(
      await screen.findByRole("button", { name: "Find in file" }),
    );
    await user.type(screen.getByRole("searchbox"), "**needle**");
    expect(await screen.findByText("1 of 1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("No matches")).toBeVisible();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "needle");
    expect(await screen.findByText("1 of 1")).toBeVisible();
  });

  it("switches embedded Markdown from source to preview without another worktree read", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64).mockResolvedValueOnce(
      bytes("# Project notes\n\n**Example**\n\n<script>doNotRun()</script>"),
    );
    const path = "docs/README.md";
    const view = show(path, true);
    const source = await screen.findByRole("button", { name: "Source" });
    const pane = screen.getByRole("region", { name: "Read-only file preview" });
    expect(source).toHaveAttribute("aria-pressed", "true");
    expect(pane.querySelector("pre")).toHaveTextContent("# Project notes");

    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(
      await screen.findByRole("heading", { name: "Project notes" }),
    ).toBeVisible();
    expect(pane.querySelector("strong")).toHaveTextContent("Example");
    expect(pane.querySelector("script")).toBeNull();
    await user.click(source);
    expect(pane.querySelector("pre")).toHaveTextContent("# Project notes");
    expect(gitFileBase64).toHaveBeenCalledExactlyOnceWith(
      repo,
      null,
      path,
      false,
    );

    vi.mocked(gitFileBase64).mockResolvedValueOnce(bytes("const a = 1;"));
    view.open("plain.ts");
    expect(await screen.findByText("const")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("keys each read to the selected worktree and paints code, Markdown and unknown source", async () => {
    vi.mocked(gitFileBase64).mockImplementation(
      async (worktree, _rev, path) => {
        if (path.endsWith(".ts"))
          return bytes(
            worktree === repo ? "const start = 7;" : "const start = 9;",
          );
        if (path.endsWith(".md"))
          return bytes("# Project notes\n\n**Example**");
        return bytes("plain text");
      },
    );
    const { open } = show("src/start.ts");
    const pane = screen.getByRole("region", { name: "Read-only file preview" });
    expect(await within(pane).findByText("const")).toHaveClass("hljs-keyword");
    expect(pane.querySelector("pre")).toHaveTextContent("const start = 7;");
    expect(gitFileBase64).toHaveBeenCalledWith(
      repo,
      null,
      "src/start.ts",
      false,
    );

    open("src/start.ts", "/demo/other-worktree");
    expect(await within(pane).findByText("9")).toHaveClass("hljs-number");
    expect(pane.querySelector("pre")).toHaveTextContent("const start = 9;");

    open("README.md");
    expect(pane).not.toHaveTextContent("const start");
    expect(await within(pane).findByText("# Project notes")).toHaveClass(
      "hljs-section",
    );

    open("LICENSE");
    expect(await within(pane).findByText("plain text")).toBeVisible();
  });

  it("uses native MIME for raster and displays SVG solely in a data image", async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><script>neverRun()</script><rect width="1" height="1"/></svg>';
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, _rev, path) =>
      path.endsWith(".svg") ? bytes(svg) : bytes("png bytes", "image/png"),
    );
    const { open } = show("image.snapshot");
    expect(
      await screen.findByRole("img", { name: "image.snapshot" }),
    ).toHaveAttribute("src", "data:image/png;base64,cG5nIGJ5dGVz");
    open("icon.svg");
    const image = await screen.findByRole("img", { name: "icon.svg" });
    expect(image).toHaveAttribute(
      "src",
      `data:image/svg+xml;base64,${btoa(svg)}`,
    );
    const pane = screen.getByRole("region");
    expect(pane.querySelector("svg, iframe, object, script")).toBeNull();

    fireEvent.error(image);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(pane.querySelector("pre")?.textContent).toEqual(svg);
    expect(pane.querySelector("script")).toBeNull();
  });

  it.each([
    [bytes(""), "This file is empty."],
    [null, "This file is no longer in this worktree."],
    [bytes("\u0000\u0001"), "Preview unavailable for this file type."],
    [
      { base64: null, mime: "image/png", size: null, tooLarge: true },
      "This file is too large to preview.",
    ],
  ] satisfies [FileBytes | null, string][])(
    "shows explicit states rather than a blank preview",
    async (data, message) => {
      vi.mocked(gitFileBase64).mockResolvedValue(data);
      show("example.bin");
      expect(await screen.findByText(message)).toBeVisible();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
    },
  );
});
