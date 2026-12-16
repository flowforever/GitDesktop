import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseFlowchart } from "@/components/markdown/flowchart";
import { Markdown } from "@/components/markdown/markdown";
import { MarkdownSourcePreview } from "@/features/diff/MarkdownSourcePreview";

const source = [
  "# Build plan",
  "",
  "```mermaid",
  "flowchart LR",
  'A(["Start"]) --> B{CI passed?}',
  "B -->|Yes| C[Publish]",
  "B -.->|No| A",
  "```",
  "",
  "Continue reading.",
].join("\n");

function withClient(view: React.ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>{view}</QueryClientProvider>
  );
}

describe("Markdown flowchart preview", () => {
  it("understands labeled branches, cycles, chain syntax and explicit direction", () => {
    const flow = parseFlowchart(source.split("\n").slice(3, 7).join("\n"));
    expect(flow?.direction).toBe("LR");
    expect(flow?.nodes.map((node) => [node.label, node.shape])).toEqual([
      ["Start", "pill"],
      ["CI passed?", "decision"],
      ["Publish", "box"],
    ]);
    expect(flow?.edges.at(-1)).toMatchObject({
      from: "B",
      to: "A",
      label: "No",
      stroke: "-.->",
    });
    expect(parseFlowchart("graph TD; A --> B --> C")?.edges).toHaveLength(2);
    expect(
      parseFlowchart("graph RL\n源[输入] -- 通过 --> 输出")?.edges[0].label,
    ).toBe("通过");
  });

  it("renders when Preview is selected and leaves the original Source intact", () => {
    const x = render(
      withClient(
        <MarkdownSourcePreview
          path="notes.md"
          text={source}
          repoPath="/repo"
          rev="verified-revision"
          refreshKey={0}
        >
          <pre>{source}</pre>
        </MarkdownSourcePreview>,
      ),
    );
    expect(screen.queryByRole("img", { name: "Mermaid flowchart" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const svg = screen.getByRole("img", { name: "Mermaid flowchart" });
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(svg).toHaveTextContent("CI passed?");
    expect(svg).toHaveTextContent("Yes");
    expect(
      x.container.querySelector("code.language-mermaid")?.parentElement,
    ).not.toBeVisible();
    expect(screen.getByText("Continue reading.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(svg).not.toBeInTheDocument();
    expect(x.container.querySelector("pre")?.textContent).toBe(source);
  });

  it("shows source for unsupported graphs and has no effect in normal Markdown comments", () => {
    const unsupported = "```mermaid\nsequenceDiagram\nA->>B: Hello\n```";
    const labels = {
      diagramLabel: "Mermaid flowchart",
      sourceNotice: "Showing source",
    };
    const ui = render(
      withClient(<Markdown flowcharts={labels}>{unsupported}</Markdown>),
    );
    expect(screen.getByText("Showing source")).toBeVisible();
    expect(ui.container.querySelector("code.language-mermaid")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Mermaid flowchart" })).toBeNull();
    ui.rerender(withClient(<Markdown>{source}</Markdown>));
    expect(screen.queryByText("Showing source")).toBeNull();
    expect(ui.container.querySelector("code.language-mermaid")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Mermaid flowchart" })).toBeNull();
  });

  it("treats labels as text and rejects actions or resource-loading constructs", () => {
    for (const unsafe of [
      'flowchart LR\nA --> B\nclick A "https://example.com"',
      'flowchart LR\nA@{ img: "https://example.com/test.png" }',
      '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\nA --> B',
    ])
      expect(parseFlowchart(unsafe)).toBeNull();
    const html = '```mermaid\nflowchart LR\nA["<img src=x>"] --> B\n```';
    const labels = {
      diagramLabel: "Mermaid flowchart",
      sourceNotice: "Showing source",
    };
    const ui = render(
      withClient(<Markdown flowcharts={labels}>{html}</Markdown>),
    );
    const svg = screen.getByRole("img", { name: "Mermaid flowchart" });
    expect(svg).toHaveTextContent("<img src=x>");
    expect(
      ui.container.querySelector("img, a, script, foreignObject"),
    ).toBeNull();
  });
});
