import { cn } from "@/lib/utils";

type Glyph = { tone: string } & ({ badge: string } | { path: string });

const GLYPHS = {
  ts: { tone: "text-[#235c88] dark:text-[#92c9f5]", badge: "TS" },
  tsx: {
    tone: "text-[#286c89] dark:text-[#8aceea]",
    path: "M3 9l3-3m-3 3 3 3m10-3-3-3m3 3-3 3M10.6 5.7l-2.2 6.6 M15 2.5h3m-1.5-1.5v3",
  },
  js: { tone: "text-[#79580c] dark:text-[#ebca71]", badge: "JS" },
  jsx: {
    tone: "text-[#63559d] dark:text-[#c8b6ff]",
    path: "M9 2.5l1.8 4.1 4.4 1.7-4.4 1.8-1.8 4.4-1.8-4.4L2.8 8.3l4.4-1.7L9 2.5z M15 12.5v4m-2-2h4",
  },
  py: {
    tone: "text-[#366698] dark:text-[#93c4f0]",
    path: "M6 9H3.5V5.5A2.5 2.5 0 0 1 6 3h5a2 2 0 0 1 2 2v3H7.5m4.5 1h2.5v3.5A2.5 2.5 0 0 1 12 15H7a2 2 0 0 1-2-2v-3h5.5 M8 5.5h.2m1.6 7h.2",
  },
  go: {
    tone: "text-[#207681] dark:text-[#7fced7]",
    path: "M2 6h4M1.5 9h4m-2 3h3m7.5-7L16 9l-2 4h-4L8 9l2-4h4z",
  },
  rs: { tone: "text-[#a34931] dark:text-[#efad91]", badge: "Rs" },
  java: {
    tone: "text-[#a34135] dark:text-[#eca39a]",
    path: "M5 8h8v3.5A2.5 2.5 0 0 1 10.5 14h-3A2.5 2.5 0 0 1 5 11.5V8zm8 1h1a1.4 1.4 0 0 1 0 2.8h-1m-9 4h10M7.5 6L9 4l-.5-2m2 4 1.5-2",
  },
  kt: {
    tone: "text-[#773fa0] dark:text-[#dab0fb]",
    path: "M4 4h10l-5 5 5 5H4V4zm0 10 5-5",
  },
  sh: {
    tone: "text-[#36715b] dark:text-[#8ccbb3]",
    path: "M4 5l4 4-4 4m6 0h5",
  },
  html: {
    tone: "text-[#a5412c] dark:text-[#eea890]",
    path: "M6 5 2.5 9 6 13m6-8 3.5 4-3.5 4m-2-9-2 10",
  },
  css: {
    tone: "text-[#6c479b] dark:text-[#c8aff0]",
    path: "M7 3 5 15m8-12-2 12M4 7h11M3 11h11",
  },
  json: {
    tone: "text-[#805815] dark:text-[#e6bf79]",
    path: "M6.5 3.5H5a1 1 0 0 0-1 1v2.5c0 1-1 1.7-2 2 1 .3 2 1 2 2v2.5a1 1 0 0 0 1 1h1.5m5-11H13a1 1 0 0 1 1 1v2.5c0 1 1 1.7 2 2-1 .3-2 1-2 2v2.5a1 1 0 0 1-1 1h-1.5",
  },
  yaml: {
    tone: "text-[#a04558] dark:text-[#eea6b8]",
    path: "M4 4.5 9 9l5-4.5M9 9v4.5 M3 3h2v2H3zm10 0h2v2h-2zm-5 10h2v2H8z",
  },
  toml: {
    tone: "text-[#795932] dark:text-[#dfbb8d]",
    path: "M7 4H4v10h3m4-10h3v10h-3M8 9h2",
  },
  env: {
    tone: "text-[#596b54] dark:text-[#aacea2]",
    path: "M5 8V6a4 4 0 0 1 8 0v2M4 8h10v7H4z M9 11v1",
  },
  md: {
    tone: "text-[#4e5980] dark:text-[#acbbe8]",
    path: "M2.7 13V5l3.7 4.1L10 5v8m3-8v8m-2-2 2 2 2-2",
  },
  txt: { tone: "text-muted-foreground", path: "M4 5h10M4 9h10m-10 4h7" },
  image: {
    tone: "text-[#357666] dark:text-[#89cbb7]",
    path: "M3 4h12v10H3z M3.5 12 7 8.5l2.7 2.7 2-2 3 3m-3.4-5h.1",
  },
  svg: {
    tone: "text-[#785295] dark:text-[#dab0ef]",
    path: "M4 13c1-6 3-6 10-8M3 12h2v2H3zm10-8h2v2h-2z M6 5h5",
  },
  pdf: { tone: "text-[#aa3e46] dark:text-[#f4a9ad]", badge: "PDF" },
  grid: {
    tone: "text-[#34704e] dark:text-[#92cf9f]",
    path: "M3 4h12v10H3zM3 8h12M3 11h12m-8-7v10m4-10v10",
  },
  zip: {
    tone: "text-[#80572f] dark:text-[#dfb48b]",
    path: "M4 3h8l3 3v9H4z M8 3v2m1 0v2M8 7v2m1 0v2m-2 0h3v2H7z",
  },
  file: { tone: "text-muted-foreground", path: "M5 3h5l3 3v9H5z M10 3v4h3" },
} satisfies Record<string, Glyph>;

type Kind = keyof typeof GLYPHS;

const EXTENSION_GROUPS = {
  ts: ["ts", "mts", "cts"],
  tsx: ["tsx"],
  js: ["js", "mjs", "cjs"],
  jsx: ["jsx"],
  py: ["py", "pyw", "pyi"],
  go: ["go"],
  rs: ["rs"],
  java: ["java"],
  kt: ["kt", "kts"],
  sh: ["sh", "bash", "zsh", "fish", "ps1", "bat", "cmd"],
  html: ["html", "htm"],
  css: ["css", "scss", "sass", "less"],
  json: ["json", "jsonc", "json5"],
  yaml: ["yaml", "yml"],
  toml: ["toml"],
  env: ["env"],
  md: ["md", "markdown", "mdx"],
  txt: ["txt", "log"],
  image: [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
    "ico",
    "bmp",
    "tif",
    "tiff",
    "heic",
  ],
  svg: ["svg", "svgz"],
  pdf: ["pdf"],
  grid: ["xlsx", "xls", "ods", "csv", "tsv", "parquet"],
  zip: ["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "zst"],
} satisfies Partial<Record<Kind, readonly string[]>>;

const BY_EXTENSION = new Map<string, Kind>();
for (const [kind, extensions] of Object.entries(EXTENSION_GROUPS)) {
  for (const extension of extensions) BY_EXTENSION.set(extension, kind as Kind);
}

export function reviewFileIconKind(path: string): Kind {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name === ".env" || name.startsWith(".env.")) return "env";
  if (/^(license|licence|copying|notice|authors|readme)$/.test(name)) {
    return name === "readme" ? "md" : "txt";
  }
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "file" : (BY_EXTENSION.get(name.slice(dot + 1)) ?? "file");
}

export function ReviewFileIcon({ path }: { path: string }) {
  const kind = reviewFileIconKind(path);
  const glyph: Glyph = GLYPHS[kind];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      data-review-file-icon={kind}
      className={cn("size-4 shrink-0", glyph.tone)}
    >
      {"badge" in glyph ? (
        <>
          <rect
            x="1"
            y="2"
            width="16"
            height="14"
            rx="3"
            fill="none"
            stroke="currentColor"
          />
          <text
            textAnchor="middle"
            x="9"
            y="12"
            fill="currentColor"
            fontSize={kind === "pdf" ? 6 : 8}
            fontWeight="700"
          >
            {glyph.badge}
          </text>
        </>
      ) : (
        <path
          d={glyph.path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
