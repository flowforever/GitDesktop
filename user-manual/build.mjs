import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
const release = "https://github.com/flowforever/GitDesktop/releases/latest";
const source = "https://github.com/flowforever/GitDesktop";
const sections = [
  ["开始使用", ["index.md", "zh-CN/quick-start.md"]],
  ["日常开发", ["zh-CN/repository.md", "zh-CN/worktrees.md"]],
  ["代码评审", ["zh-CN/merge-requests.md", "zh-CN/review.md"]],
  ["帮助", ["zh-CN/troubleshooting.md"]],
];
const pages = new Map();
for (const [, files] of sections) {
  for (const file of files) {
    const md = await readFile(join(root, file), "utf8");
    const title = md.match(/^# ([^\r\n]+)\r?\n/)?.[1];
    if (!title || pages.has(file)) throw new Error(`Invalid manual page: ${file}`);
    const route = file === "index.md" ? "" : file.replace(/\.md$/, "/");
    pages.set(file, { file, title, md, route });
  }
}
for (const name of await readdir(join(root, "zh-CN"))) {
  if (name.endsWith(".md") && !pages.has(`zh-CN/${name}`)) {
    throw new Error(`Add zh-CN/${name} to the manual navigation`);
  }
}

const assets = new Set(await readdir(join(root, "assets"), { recursive: true }));
const escape = (text) =>
  text.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
const prefix = (route) => "../".repeat(route.split("/").filter(Boolean).length) || "./";
function target(page, href, type) {
  if (/^https:\/\//i.test(href)) return href;
  if (/^\w+:|^\/|\\|[#?%]/.test(href)) {
    throw new Error(`${page.file}: unsupported ${type} target ${href}`);
  }
  const file = posix.normalize(posix.join(posix.dirname(page.file), href));
  if (pages.has(file) && type === "link") return prefix(page.route) + pages.get(file).route;
  if (file.startsWith("assets/") && assets.has(file.slice(7))) {
    return prefix(page.route) + file;
  }
  throw new Error(`${page.file}: broken ${type} target ${href}`);
}

const rendered = new Map();
for (const page of pages.values()) {
  const markdown = new Marked({
    walkTokens(token) {
      if (token.type === "html") {
        throw new Error(`${page.file}: use Markdown, not raw HTML`);
      }
      if (token.type === "link" || token.type === "image") {
        token.href = target(page, token.href, token.type);
      }
    },
  });
  const rel = prefix(page.route);
  const nav = sections.map(([label, files]) =>
    `<section><h2>${label}</h2><ul>${files.map((file) => {
      const item = pages.get(file);
      return `<li><a href="${rel}${item.route}"${file === page.file ? ' aria-current="page"' : ""}>${escape(item.title)}</a></li>`;
    }).join("")}</ul></section>`,
  ).join("");
  const body = await markdown.parse(page.md);
  const title = page.file === "index.md" ? page.title : `${page.title} · GitEverything 用户手册`;
  rendered.set(page.route, `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="GitEverything 中文用户手册：安装、仓库工作台、MR 评审与 AI Chat。">
<title>${escape(title)}</title>
<link rel="icon" href="${rel}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${rel}assets/manual.css">
</head>
<body>
<a class="skip" href="#content">跳到正文</a>
<header class="top"><div class="top-inner">
  <a class="brand" href="${rel}"><img src="${rel}assets/icon.svg" width="32" height="32" alt="">GitEverything<span>用户手册</span></a>
  <a class="download" href="${release}">下载正式版</a>
</div></header>
<div class="layout">
  <nav aria-label="手册目录">${nav}</nav>
  <main id="content" tabindex="-1">${body}
    <footer><a href="${source}/blob/master/user-manual/${page.file}">查看本页 Markdown</a><a href="${source}">GitHub 仓库</a></footer>
  </main>
</div>
</body>
</html>
`);
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(join(root, "assets"), join(dist, "assets"), { recursive: true });
for (const [route, html] of rendered) {
  await mkdir(join(dist, route), { recursive: true });
  await writeFile(join(dist, route, "index.html"), html);
}
console.log(`Built ${rendered.size} manual pages and checked local Markdown links.`);
