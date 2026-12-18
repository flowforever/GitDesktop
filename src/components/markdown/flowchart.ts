type Direction = "TB" | "TD" | "BT" | "LR" | "RL";
type Shape = "box" | "round" | "pill" | "decision" | "circle";
type Node = { id: string; label: string; shape: Shape };
type Edge = { from: string; to: string; stroke: string; label: string };
type Flowchart = { direction: Direction; nodes: Node[]; edges: Edge[] };

const HEADER = /^(?:flowchart|graph)\s+(TB|TD|BT|LR|RL)$/i;
const ID = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/u;
const ARROW = /^(-->|-\.->|==>|---)\s*(?:\|([^|\r\n]{1,80})\|\s*)?/;
const TEXT_ARROW = /^--\s+([^\r\n]{1,80}?)\s+-->\s*/;
const MAX_NODES = 48;
const MAX_EDGES = 96;
// The supported, display-only subset intentionally has no directives,
// styles, actions, image nodes, labels-as-HTML, or repository code execution.
const shapes = [
  ["([", "])", "pill"],
  ["((", "))", "circle"],
  ["[", "]", "box"],
  ["(", ")", "round"],
  ["{", "}", "decision"],
] as const;

function statements(source: string): string[] {
  return source
    .split(/\r?\n/)
    .flatMap((line) => line.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/))
    .map((line) => line.trim())
    .filter((line) => line && !/^%%(?!\{)/.test(line));
}

function readNode(raw: string): [Node, string] | null {
  const id = ID.exec(raw)?.[0];
  if (!id) return null;
  const suffix = raw.slice(id.length).trimStart();
  for (const [open, close, shape] of shapes) {
    if (!suffix.startsWith(open)) continue;
    const labelStart = suffix.slice(open.length);
    const quoted = labelStart.startsWith('"');
    const end = quoted ? labelStart.indexOf('"', 1) : labelStart.indexOf(close);
    if (end < 0) return null;
    const label = labelStart.slice(quoted ? 1 : 0, end).trim();
    const tail = labelStart.slice(end + (quoted ? 1 : 0));
    if (!tail.startsWith(close) || label.length > 110 || !label) return null;
    if (!quoted && /[[\]{}()]/.test(label)) return null;
    return [{ id, label, shape }, tail.slice(close.length).trimStart()];
  }
  return [{ id, label: id, shape: "box" }, suffix];
}

export function parseFlowchart(source: string): Flowchart | null {
  if (source.length > 8000) return null;
  const [header, ...lines] = statements(source);
  const direction = HEADER.exec(header ?? "")?.[1]?.toUpperCase() as
    | Direction
    | undefined;
  if (!direction || lines.length > 120) return null;
  const nodes = new Map<string, Node>();
  const edges: Edge[] = [];
  function add(node: Node) {
    if (!nodes.has(node.id) || node.label !== node.id || node.shape !== "box") {
      nodes.set(node.id, node);
    }
  }
  for (const line of lines) {
    const first = readNode(line);
    if (!first) return null;
    let [from, next] = first;
    add(from);
    while (next) {
      const labeled = TEXT_ARROW.exec(next);
      const arrow = labeled ? null : ARROW.exec(next);
      const match = labeled ?? arrow;
      if (!match || edges.length >= MAX_EDGES) return null;
      const right = readNode(next.slice(match[0].length));
      if (!right) return null;
      const [to, rest] = right;
      add(to);
      edges.push({
        from: from.id,
        to: to.id,
        stroke: arrow?.[1] ?? "-->",
        label: (labeled?.[1] ?? arrow?.[2] ?? "").trim().replace(/^"|"$/g, ""),
      });
      from = to;
      next = rest;
    }
    if (nodes.size > MAX_NODES) return null;
  }
  return nodes.size ? { direction, nodes: [...nodes.values()], edges } : null;
}

function layout(graph: Flowchart) {
  const depth = new Map<string, number>();
  const predecessors = new Map(graph.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(
    graph.nodes.map((node) => [node.id, [] as string[]]),
  );
  for (const { from, to } of graph.edges) {
    if (from === to) continue;
    outgoing.get(from)?.push(to);
    predecessors.set(to, (predecessors.get(to) ?? 0) + 1);
  }
  const pending = new Set(predecessors.keys());
  while (pending.size) {
    // Break cycles deterministically, while keeping earlier DAG layers valid.
    const ready = [...pending].find((id) => predecessors.get(id) === 0);
    const id = ready ?? pending.values().next().value;
    if (id === undefined) break;
    pending.delete(id);
    for (const to of outgoing.get(id) ?? []) {
      if (!pending.has(to)) continue;
      depth.set(to, Math.max(depth.get(to) ?? 0, (depth.get(id) ?? 0) + 1));
      predecessors.set(to, (predecessors.get(to) ?? 1) - 1);
    }
  }
  const layers = new Map<number, Node[]>();
  for (const node of graph.nodes) {
    const i = depth.get(node.id) ?? 0;
    const row = layers.get(i) ?? [];
    row.push(node);
    layers.set(i, row);
  }
  const rows = Math.max(...layers.keys()) + 1;
  const cols = Math.max(...[...layers.values()].map((row) => row.length));
  const horizontal = graph.direction === "LR" || graph.direction === "RL";
  const reverse = graph.direction === "RL" || graph.direction === "BT";
  const dx = horizontal ? 232 : 206;
  const dy = horizontal ? 120 : 148;
  const width = (horizontal ? rows : cols) * dx + 54;
  const height = (horizontal ? cols : rows) * dy + 36;
  const positions = new Map<string, { x: number; y: number }>();
  for (const [i, layer] of layers) {
    const d = reverse ? rows - 1 - i : i;
    layer.forEach((node, index) => {
      const j = index + (cols - layer.length) / 2;
      positions.set(node.id, {
        x: ((horizontal ? d : j) + 0.5) * dx + 18,
        y: ((horizontal ? j : d) + 0.5) * dy + 18,
      });
    });
  }
  return { positions, width, height, horizontal };
}

function svgElement(name: string, attrs: Record<string, string | number>) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs))
    el.setAttribute(key, String(value));
  return el;
}

let sequence = 0;
const PALETTE = {
  ink: "var(--foreground)",
  edge: "var(--muted-foreground)",
  node: "var(--card)",
  border: "var(--border)",
  accent: "var(--primary)",
};

function addLabel(
  svg: SVGElement,
  label: string,
  x: number,
  y: number,
  size: number,
  fit: number,
) {
  const labelEl = svgElement("text", {
    x,
    y,
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "font-size": size,
    fill: PALETTE.ink,
  });
  const units = Array.from(label).reduce(
    (sum, char) => sum + ((char.codePointAt(0) ?? 128) < 128 ? 0.58 : 1),
    0,
  );
  if (units * size > fit) {
    labelEl.setAttribute("textLength", String(fit));
    labelEl.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  labelEl.textContent = label;
  svg.append(labelEl);
}

export function buildFlowchartSvg(graph: Flowchart, accessibleName: string) {
  const { positions, width, height, horizontal } = layout(graph);
  const svg = svgElement("svg", {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": accessibleName,
    class: "markdown-flowchart-svg",
  });
  const title = svgElement("title", {});
  title.textContent = graph.nodes.map(({ label }) => label).join(" → ");
  svg.append(title);
  const markerId = `markdown-flowchart-arrow-${++sequence}`;
  const defs = svgElement("defs", {});
  const marker = svgElement("marker", {
    id: markerId,
    viewBox: "0 0 10 10",
    markerWidth: 8,
    markerHeight: 8,
    refX: 9,
    refY: 5,
    orient: "auto",
  });
  marker.append(
    svgElement("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: PALETTE.edge }),
  );
  defs.append(marker);
  svg.append(defs);

  const shapesById = new Map(graph.nodes.map(({ id, shape }) => [id, shape]));
  for (const edge of graph.edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    const dir = horizontal
      ? Math.sign(to.x - from.x)
      : Math.sign(to.y - from.y);
    const fromCircle = shapesById.get(edge.from) === "circle";
    const toCircle = shapesById.get(edge.to) === "circle";
    const a = {
      x: from.x + (horizontal ? (fromCircle ? 34 : 80) * dir : 0),
      y: from.y + (!horizontal ? (fromCircle ? 34 : 28) * dir : 0),
    };
    const b = {
      x: to.x - (horizontal ? (toCircle ? 34 : 80) * dir : 0),
      y: to.y - (!horizontal ? (toCircle ? 34 : 28) * dir : 0),
    };
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const self = edge.from === edge.to;
    const path = self
      ? `M ${from.x + (fromCircle ? 22 : 45)} ${from.y - 27} C ${from.x + 96} ${from.y - 64}, ${from.x - 96} ${from.y - 64}, ${from.x - (fromCircle ? 22 : 45)} ${from.y - 27}`
      : dir === 0
        ? horizontal
          ? `M ${from.x + (fromCircle ? 34 : 80)} ${from.y} Q ${from.x + 127} ${my} ${to.x + (toCircle ? 34 : 80)} ${to.y}`
          : `M ${from.x} ${from.y - (fromCircle ? 34 : 28)} Q ${mx} ${Math.min(a.y, b.y) - 66} ${to.x} ${to.y - (toCircle ? 34 : 28)}`
        : horizontal
          ? `M ${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`
          : `M ${a.x} ${a.y} C ${a.x} ${my}, ${b.x} ${my}, ${b.x} ${b.y}`;
    svg.append(
      svgElement("path", {
        d: path,
        fill: "none",
        stroke: PALETTE.edge,
        "stroke-width": edge.stroke === "==>" ? 3 : 1.5,
        ...(edge.stroke === "-.->" ? { "stroke-dasharray": "4 4" } : {}),
        ...(edge.stroke === "---" ? {} : { "marker-end": `url(#${markerId})` }),
      }),
    );
    if (edge.label) {
      addLabel(
        svg,
        edge.label,
        mx + (horizontal ? 0 : 12),
        self || dir === 0 ? Math.min(a.y, b.y) - 54 : my - 10,
        11,
        85,
      );
    }
  }
  for (const node of graph.nodes) {
    const p = positions.get(node.id);
    if (!p) continue;
    const { x, y } = p;
    const style = {
      fill: PALETTE.node,
      stroke: node.shape === "decision" ? PALETTE.accent : PALETTE.border,
      "stroke-width": 2,
    };
    svg.append(
      node.shape === "decision"
        ? svgElement("path", {
            ...style,
            d: `M ${x - 80} ${y} L ${x} ${y - 28} L ${x + 80} ${y} L ${x} ${y + 28} Z`,
          })
        : node.shape === "circle"
          ? svgElement("circle", { ...style, cx: x, cy: y, r: 34 })
          : svgElement("rect", {
              ...style,
              x: x - 80,
              y: y - 28,
              width: 160,
              height: 56,
              rx: node.shape === "pill" ? 28 : node.shape === "round" ? 14 : 5,
            }),
    );
    const chars = Array.from(node.label);
    const lines: string[] = [];
    while (chars.length) lines.push(chars.splice(0, 22).join(""));
    const shown = lines.slice(0, 2);
    if (lines.length > 2) shown[1] = `${shown[1]?.slice(0, -1)}…`;
    shown.forEach((line, i) =>
      addLabel(
        svg,
        line,
        x,
        y + (i - (shown.length - 1) / 2) * 17,
        14,
        node.shape === "decision" ? 90 : node.shape === "circle" ? 57 : 137,
      ),
    );
  }
  return svg;
}
