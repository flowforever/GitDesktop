import ts from "typescript";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
} from "./review-definition-types";

import {
  bareWorkspacePackage,
  isWorkspaceManifest,
  resolveWorkspaceModule,
} from "./review-workspace-resolution";

const root = "/snapshot/";
const absolute = (path: string) => root + path;
const relative = (path: string) =>
  path.startsWith(root) ? path.slice(root.length) : null;

function isImportAlias(file: ts.SourceFile, offset: number) {
  function visit(node: ts.Node): boolean {
    if (offset < node.getFullStart() || offset >= node.getEnd()) return false;
    if (
      ts.isImportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node) ||
      ts.isExportDeclaration(node)
    )
      return true;
    return node.forEachChild((child) => visit(child) || undefined) === true;
  }
  return visit(file);
}

/**
 * Offer a package source only when the selected identifier actually binds to
 * a static import. A same-named local or a string is not evidence of provenance.
 */
function packageImportAt(
  program: ts.Program | undefined,
  filePath: string,
  offset: number,
): ReviewDefinitionResult["unresolvedPackageImport"] {
  const file = program?.getSourceFile(filePath);
  if (!program || !file) return undefined;
  const checker = program.getTypeChecker();
  function identifierAt(node: ts.Node): ts.Identifier | undefined {
    if (offset < node.getStart(file) || offset >= node.getEnd())
      return undefined;
    return ts.isIdentifier(node) ? node : node.forEachChild(identifierAt);
  }
  const identifier = identifierAt(file);
  if (!identifier) return undefined;
  const property =
    ts.isPropertyAccessExpression(identifier.parent) &&
    identifier.parent.name === identifier &&
    ts.isIdentifier(identifier.parent.expression);
  const binding = property
    ? (identifier.parent as ts.PropertyAccessExpression).expression
    : identifier;
  const declarations = checker.getSymbolAtLocation(binding)?.declarations ?? [];
  if (declarations.length !== 1) return undefined;
  let cursor: ts.Node | undefined = declarations[0];
  if (property && !ts.isNamespaceImport(cursor)) return undefined;
  if (
    !ts.isImportSpecifier(cursor) &&
    !ts.isImportClause(cursor) &&
    !ts.isNamespaceImport(cursor)
  )
    return undefined;
  while (cursor && !ts.isImportDeclaration(cursor)) cursor = cursor.parent;
  if (!cursor || !ts.isStringLiteral(cursor.moduleSpecifier)) return undefined;
  const specifier = cursor.moduleSpecifier.text;
  const packageName = bareWorkspacePackage(specifier);
  if (!packageName || specifier.startsWith("node:")) return undefined;
  return { packageName, specifier };
}

export function resolveReviewDefinition(
  input: ReviewDefinitionInput,
): ReviewDefinitionResult {
  const read = new Set<string>();
  const targets: ReviewDefinitionResult["targets"] = [];
  const paths = new Set(input.paths);
  const directories = new Set(["/", "/snapshot"]);
  for (const file of paths) {
    for (let i = file.indexOf("/"); i !== -1; i = file.indexOf("/", i + 1))
      directories.add(absolute(file.slice(0, i)));
  }
  function load(path: string) {
    const name = relative(path);
    if (name === null || !paths.has(name)) return undefined;
    if (!Object.hasOwn(input.files, name)) read.add(name);
    return input.files[name] ?? undefined;
  }
  const fileExists = (path: string) => {
    const name = relative(path);
    return name !== null && paths.has(name);
  };
  if (!DEFINITION_FILE_RE.test(input.path)) return { read: [], targets };
  const source = load(absolute(input.path));
  if (source === undefined) return { read: [...read], targets };
  const sourceFile = ts.createSourceFile(
    input.path,
    source,
    ts.ScriptTarget.Latest,
  );
  const starts = sourceFile.getLineStarts();
  if (input.line < 1 || input.line > starts.length || input.column < 0)
    return { read: [], targets };
  const start = starts[input.line - 1];
  const end = starts[input.line] ?? source.length;
  const line = source.slice(start, end).replace(/\r?\n$/, "");
  if (line !== input.lineText || input.column >= line.length)
    return { read: [], targets };

  const defaults: ts.CompilerOptions = {
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
  };
  let configPath: string | undefined;
  for (
    let dir = input.path.lastIndexOf("/");
    ;
    dir = input.path.lastIndexOf("/", dir - 1)
  ) {
    const prefix = dir < 0 ? "" : input.path.slice(0, dir + 1);
    configPath = [`${prefix}tsconfig.json`, `${prefix}jsconfig.json`].find(
      (name) => paths.has(name),
    );
    if (configPath || dir < 0) break;
  }
  let options = defaults;
  if (configPath !== undefined) {
    const config = absolute(configPath);
    const text = load(config);
    if (text !== undefined) {
      const parsed = ts.parseConfigFileTextToJson(config, text);
      if (parsed.error) return { read: [...read], targets };
      const result = ts.parseJsonConfigFileContent(
        parsed.config,
        {
          readFile: load,
          fileExists,
          readDirectory: () => [],
          useCaseSensitiveFileNames: true,
        },
        config.slice(0, config.lastIndexOf("/")),
        defaults,
        config,
      );
      options = result.options;
    }
  }
  // This is a read-only in-memory project. Do not load plugins, typings from the
  // developer machine, or default-library files not tracked in this snapshot.
  const compilerOptions = {
    ...options,
    allowJs: true,
    noLib: true,
    types: [],
    plugins: [],
    noEmit: true,
  };
  const host = {
    directoryExists: (path: string) =>
      directories.has(path.replace(/\/$/, "") || "/"),
    fileExists,
    readFile: load,
    useCaseSensitiveFileNames: () => true,
  };
  let workspacePackages: Map<string, string[]> | undefined;
  function packageRoots() {
    if (workspacePackages) return workspacePackages;
    workspacePackages = new Map();
    const manifests = input.paths.filter(isWorkspaceManifest);
    // Do not choose a supposedly unique package from a truncated catalog.
    if (manifests.length > 32) return workspacePackages;
    const loaded = manifests.map(
      (path) => [path, load(absolute(path))] as const,
    );
    if (loaded.some(([, body]) => body === undefined)) return workspacePackages;
    for (const [path, body] of loaded) {
      if (body === undefined) continue;
      try {
        const name = JSON.parse(body)?.name;
        if (typeof name !== "string") continue;
        const roots = workspacePackages.get(name) ?? [];
        roots.push(absolute(path.slice(0, path.lastIndexOf("/") + 1)));
        workspacePackages.set(name, roots);
      } catch {
        // A malformed package.json cannot resolve exports in this snapshot.
      }
    }
    return workspacePackages;
  }
  const service = ts.createLanguageService({
    ...host,
    getCompilationSettings: () => compilerOptions,
    getScriptFileNames: () => [absolute(input.path)],
    getScriptVersion: () => "0",
    getScriptSnapshot: (path) => {
      const text = load(path);
      return text === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getDefaultLibFileName: () => "/lib.d.ts",
    resolveModuleNameLiterals: (literals, containing, _redirect, opts, file) =>
      literals.map((literal) => {
        const name = literal.text;
        const mode = ts.getModeForUsageLocation(file, literal, opts);
        const direct = ts.resolveModuleName(
          name,
          containing,
          opts,
          host,
          undefined,
          undefined,
          mode,
        );
        const pkg = bareWorkspacePackage(name);
        if (
          !pkg ||
          (direct.resolvedModule &&
            !direct.resolvedModule.resolvedFileName.includes("/node_modules/"))
        )
          return direct;
        const workspace = resolveWorkspaceModule(
          name,
          root,
          packageRoots().get(pkg) ?? [],
          opts,
          host,
          mode,
        );
        return workspace?.resolvedModule ? workspace : direct;
      }),
  });
  let unresolvedPackageImport: ReviewDefinitionResult["unresolvedPackageImport"];
  try {
    const definitions =
      service.getDefinitionAtPosition(
        absolute(input.path),
        start + input.column,
      ) ?? [];
    for (const def of definitions) {
      const path = relative(def.fileName);
      if (path === null || !paths.has(path)) continue;
      const text = load(def.fileName);
      if (text === undefined) continue;
      const document = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
      // For unresolved imports, TS may return the local import binding itself.
      // Do not present that fallback stub as a definition.
      if (isImportAlias(document, def.textSpan.start)) continue;
      const pos = document.getLineAndCharacterOfPosition(def.textSpan.start);
      targets.push({
        path,
        line: pos.line + 1,
        column: pos.character,
        name: def.name,
      });
    }
    if (!targets.length && !read.size)
      unresolvedPackageImport = packageImportAt(
        service.getProgram(),
        absolute(input.path),
        start + input.column,
      );
  } finally {
    service.dispose();
  }
  // Retry with missing immutable blobs before using any provisional answer.
  return {
    read: [...read],
    targets: read.size ? [] : targets,
    ...(unresolvedPackageImport ? { unresolvedPackageImport } : {}),
  };
}

export function readReviewSymbols(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const symbols: { name: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if (symbols.length >= 10000) return;
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isVariableDeclaration(node)
    ) {
      const name = node.name;
      if (name && ts.isIdentifier(name)) {
        symbols.push({
          name: name.text,
          line:
            file.getLineAndCharacterOfPosition(name.getStart(file)).line + 1,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return symbols;
}
