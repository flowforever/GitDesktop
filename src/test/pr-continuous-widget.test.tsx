import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

vi.mock("@/features/diff/DiffSurfaceLazy", () => ({
  DiffContent: ({
    filePath,
    lineWidget,
    data,
  }: {
    filePath: string;
    data?: { text: string };
    lineWidget?: {
      render: (args: {
        side: "old";
        line: number;
        onClose: () => void;
      }) => ReactNode;
    };
  }) => (
    <section aria-label={`Content of ${filePath}`}>
      {data?.text}
      {lineWidget?.render({ side: "old", line: 7, onClose: () => undefined })}
    </section>
  ),
}));
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitObjectsPresent: vi.fn(async () => false),
}));

afterEach(() => vi.unstubAllGlobals());

it("gives a simultaneously mounted second file its own patch and old-side composer", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly observeFile: IntersectionObserverCallback;
      constructor(observeFile: IntersectionObserverCallback) {
        this.observeFile = observeFile;
      }
      observe(element: Element) {
        this.observeFile(
          [
            {
              isIntersecting: true,
              target: element,
            } as IntersectionObserverEntry,
          ],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {
        // No native observation is started by this fixture.
      }
    },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  const composer = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <PrFilesPane
        files={[
          { path: "a.ts", additions: 1, deletions: 0 },
          { path: "b.ts", additions: 0, deletions: 1 },
        ]}
        effectivePath="a.ts"
        onSelectPath={() => undefined}
        fileDiff={{
          filePath: "a.ts",
          text: "+one",
          isTruncated: false,
          isBinary: false,
        }}
        fileDiffLookup={(path) => (path === "a.ts" ? "+one" : "-two")}
        isPending={false}
        isError={false}
        isFetching={false}
        continuous={{
          follow: true,
          lineWidgetFor: (path) => ({
            enabled: true,
            render: ({ side, line }) => (
              <button type="button" onClick={() => composer(path, side, line)}>
                Reply here
              </button>
            ),
          }),
        }}
      />
    </QueryClientProvider>,
  );
  const second = await screen.findByRole("region", { name: "Content of b.ts" });
  expect(second).toHaveTextContent("-two");
  expect(second).not.toHaveTextContent("+one");
  expect(screen.getByRole("region", { name: "Content of a.ts" })).toBeVisible();
  fireEvent.click(within(second).getByRole("button", { name: "Reply here" }));
  expect(composer).toHaveBeenCalledExactlyOnceWith("b.ts", "old", 7);
});
