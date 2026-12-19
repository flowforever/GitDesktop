import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { sections } from "./navigation.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
const release = "https://github.com/flowforever/GitEverything/releases/latest";
const source = "https://github.com/flowforever/GitEverything";
const copy = {
  zh: {
    lang: "zh-CN",
    name: "简体中文",
    manual: "用户手册",
    description: "GitEverything 中文用户手册：安装、仓库工作台、MR 评审与 AI Chat。",
    skip: "跳到正文",
    nav: "手册目录",
    download: "下载正式版",
    markdown: "查看本页 Markdown",
    github: "GitHub 仓库",
  },
  en: {
    lang: "en",
    name: "English",
    manual: "User manual",
    description: "The GitEverything user manual: installation, repository workbench, merge request review, and AI chat.",
    skip: "Skip to content",
    nav: "Manual chapters",
    download: "Download",
    markdown: "View this page as Markdown",
    github: "GitHub repository",
  },
};

const sourceFile = (locale, slug) =>
  locale === "zh" && slug === "index"
    ? "index.md"
    : `${copy[locale].lang}/${slug}.md`;
const routes = {
  zh: (slug) => (slug === "index" ? "" : `zh-CN/${slug}/`),
  en: (slug) => (slug === "index" ? "en/" : `en/${slug}/`),
};
const otherLocale = (locale) => (locale === "zh" ? "en" : "zh");
const localizeRoute = (page, toLocale, slug) =>
  prefix(page.route) + routes[toLocale](slug);

const slugs = new Set();
for (const { slugs: group } of sections) {
  for (const slug of group) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slugs.has(slug)) {
      throw new Error(`Invalid or duplicate manual slug: ${slug}`);
    }
    slugs.add(slug);
  }
}
if (!slugs.has("index")) throw new Error("Add index to the manual navigation");

const pages = new Map();
for (const locale of Object.keys(copy)) {
  for (const slug of slugs) {
    const file = sourceFile(locale, slug);
    const md = await readFile(join(root, file), "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      throw new Error(`Missing manual translation: ${file}`, { cause: error });
    });
    const title = md.match(/^# ([^\r\n]+)\r?\n/)?.[1];
    if (!title) throw new Error(`Manual page must start with a level-one heading: ${file}`);
    pages.set(file, { file, title, md, route: routes[locale](slug), locale, slug });
  }
  for (const name of await readdir(join(root, copy[locale].lang))) {
    const file = `${copy[locale].lang}/${name}`;
    if (name.endsWith(".md") && !pages.has(file)) {
      throw new Error(`Add ${file} to the manual navigation`);
    }
  }
}

const assetRoot = join(root, "assets");
const assets = new Set(
  (await readdir(assetRoot, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(assetRoot, join(entry.parentPath, entry.name)).split(sep).join("/")),
);
const escape = (text) =>
  text.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
const prefix = (route) => "../".repeat(route.split("/").filter(Boolean).length) || "./";
function target(page, href, type) {
  if (/^https:\/\//i.test(href)) return href;
  if (/^[a-z][a-z\d+.-]*:|^\/|\\|[#?%]/i.test(href)) {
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
  const { locale } = page;
  const strings = copy[locale];
  const alternateLocale = otherLocale(locale);
  const alternate = copy[alternateLocale];
  const rel = prefix(page.route);
  const alternateUrl = localizeRoute(page, alternateLocale, page.slug);
  const homeUrl = localizeRoute(page, locale, "index");
  const nav = sections.map((section) =>
    `<section><h2>${escape(section[locale])}</h2><ul>${section.slugs.map((slug) => {
      const item = pages.get(sourceFile(locale, slug));
      return `<li><a href="${rel}${item.route}"${item.file === page.file ? ' aria-current="page"' : ""}>${escape(item.title)}</a></li>`;
    }).join("")}</ul></section>`,
  ).join("");
  const body = await markdown.parse(page.md);
  const title = page.slug === "index" ? page.title : `${page.title} · GitEverything ${strings.manual}`;
  rendered.set(page.route, `<!doctype html>
<html lang="${strings.lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="${escape(strings.description)}">
<title>${escape(title)}</title>
<link rel="alternate" hreflang="${alternate.lang}" href="${alternateUrl}">
<link rel="alternate" hreflang="${strings.lang}" href="${rel}${page.route}">
<link rel="alternate" hreflang="x-default" href="${localizeRoute(page, "zh", page.slug)}">
<link rel="icon" href="${rel}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${rel}assets/manual.css">
</head>
<body>
<a class="skip" href="#content">${strings.skip}</a>
<header class="top"><div class="top-inner">
  <a class="brand" href="${homeUrl}"><img src="${rel}assets/icon.svg" width="32" height="32" alt="">GitEverything<span>${strings.manual}</span></a>
  <div class="top-actions">
    <a class="language" href="${alternateUrl}" lang="${alternate.lang}" hreflang="${alternate.lang}">${alternate.name}</a>
    <a class="download" href="${release}">${strings.download}</a>
  </div>
</div></header>
<div class="layout">
  <nav class="desktop-nav" aria-label="${strings.nav}">${nav}</nav>
  <details class="mobile-nav"><summary>${strings.nav}</summary><nav aria-label="${strings.nav}">${nav}</nav></details>
  <main id="content" tabindex="-1">${body}
    <footer><a href="${source}/blob/master/user-manual/${page.file}">${strings.markdown}</a><a href="${source}">${strings.github}</a></footer>
  </main>
</div>
</body>
</html>
`);
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(assetRoot, join(dist, "assets"), { recursive: true });
for (const [route, html] of rendered) {
  await mkdir(join(dist, route), { recursive: true });
  await writeFile(join(dist, route, "index.html"), html);
}
console.log(`Built ${rendered.size} manual pages (${slugs.size} translation pairs) and checked local Markdown links.`);
