import ts from "typescript";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionTarget,
} from "./review-definition-types";

const ROOT = "/snapshot/";
const CONFIG = /(?:^|\/)(?:ts|js)config\.json$/;
const PACKAGE = /(?:^|\/)package\.json$/;
const parent = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

export type ReviewReferenceResult = {
  targets: ReviewDefinitionTarget[];
  partial: boolean;
  resolved: boolean;
};

export function resolveReviewReferences(
  input: ReviewDefinitionInput,
): ReviewReferenceResult {
  const snapshot = new Map(
    Object.entries(input.files)
      .filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      )
      .map(([path, text]) => [ROOT + path, text]),
  );
  const selected = ROOT + input.path;
  const text = snapshot.get(selected);
  const targets = new Map<string, ReviewDefinitionTarget>();
  let partial = input.paths.some(
    (path) =>
      (DEFINITION_FILE_RE.test(path) ||
        CONFIG.test(path) ||
        PACKAGE.test(path)) &&
      !snapshot.has(ROOT + path),
  );
  const empty = () => ({ targets: [], partial, resolved: false });
  if (text === undefined || !DEFINITION_FILE_RE.test(input.path))
    return empty();
  const source = ts.createSourceFile(selected, text, ts.ScriptTarget.Latest);
  const starts = source.getLineStarts();
  const start = starts[input.line - 1];
  const line = text
    .slice(start, starts[input.line] ?? text.length)
    .replace(/\r?\n$/, "");
  if (
    start === undefined ||
    input.column < 0 ||
    input.column >= line.length ||
    input.lineText !== line
  )
    return empty();

  const dirs = new Set(["/", "/snapshot"]);
  const packages = new Map<string, string[]>();
  for (const [path, value] of snapshot) {
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1)))
      dirs.add(dir.slice(0, -1));
    if (!PACKAGE.test(path)) continue;
    try {
      const manifest = JSON.parse(value);
      if (typeof manifest?.name === "string") {
        const roots = packages.get(manifest.name) ?? [];
        roots.push(parent(path));
        packages.set(manifest.name, roots);
      }
    } catch {
      partial = true;
    }
  }
  const host = {
    fileExists: (path: string) => snapshot.has(path),
    readFile: (path: string) => snapshot.get(path),
    directoryExists: (path: string) => dirs.has(path.replace(/\/$/, "") || "/"),
    useCaseSensitiveFileNames: () => true,
  };
  const groups = new Map<string, string[]>();
  const configFor = (path: string) => {
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1))) {
      for (const name of ["tsconfig.json", "jsconfig.json"]) {
        const candidate = dir + name;
        if (snapshot.has(candidate)) return candidate;
      }
    }
    return "";
  };
  for (const path of snapshot.keys()) {
    if (
      !DEFINITION_FILE_RE.test(path) ||
      path.startsWith(ROOT + "node_modules/")
    )
      continue;
    const config = configFor(path);
    const group = groups.get(config) ?? [];
    group.push(path);
    groups.set(config, group);
  }
  const defaults: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
    allowJs: true,
  };
  function serviceFor(config: string, roots: string[]) {
    let compilerOptions = defaults;
    if (config) {
      const parsed = ts.readConfigFile(config, host.readFile);
      if (parsed.error) partial = true;
      else {
        const settings = ts.parseJsonConfigFileContent(
          parsed.config,
          { ...host, useCaseSensitiveFileNames: true, readDirectory: () => [] },
          parent(config),
          defaults,
          config,
        );
        if (settings.errors.some((error) => error.code !== 18003))
          partial = true;
        compilerOptions = settings.options;
      }
    }
    // The analysis has no filesystem fallback and never runs project plugins,
    // scripts or code. Only immutable blobs explicitly supplied by the caller.
    const options = {
      ...compilerOptions,
      allowJs: true,
      noLib: true,
      noEmit: true,
      plugins: [],
      types: [],
    };
    return ts.createLanguageService({
      ...host,
      getCompilationSettings: () => options,
      getCurrentDirectory: () => ROOT,
      getDefaultLibFileName: () => "/lib.d.ts",
      getScriptFileNames: () => roots,
      getScriptVersion: () => "0",
      getScriptSnapshot: (path) => {
        const code = host.readFile(path);
        return code === undefined
          ? undefined
          : ts.ScriptSnapshot.fromString(code);
      },
      resolveModuleNameLiterals: (names, containing) =>
        names.map(({ text: name }) => {
          const resolution = ts.resolveModuleName(
            name,
            containing,
            options,
            host,
          );
          if (resolution.resolvedModule) return resolution;
          // Resolve unique same-snapshot workspace packages via their own
          // package.json, including exports. Never consult the local checkout.
          const match = /^(@[^/]+\/[^/]+|[^@./][^/]*)(\/.*)?$/.exec(name);
          const locations = match ? packages.get(match[1]) : undefined;
          if (locations?.length === 1 && match) {
            const fake = ROOT + "node_modules/" + match[1] + "/";
            const actual = locations[0];
            const translate = (path: string) =>
              path.startsWith(fake) ? actual + path.slice(fake.length) : path;
            const workspace = ts.resolveModuleName(
              name,
              ROOT + "__review__.ts",
              options,
              {
                ...host,
                fileExists: (path) => host.fileExists(translate(path)),
                readFile: (path) => host.readFile(translate(path)),
                directoryExists: (path) =>
                  host.directoryExists(translate(path)) ||
                  fake.startsWith(path.replace(/\/$/, "") + "/"),
                realpath: translate,
              },
            );
            if (
              workspace.resolvedModule &&
              snapshot.has(workspace.resolvedModule.resolvedFileName)
            )
              return workspace;
          }
          partial = true;
          return resolution;
        }),
    });
  }

  const ownConfig = configFor(selected);
  const own = serviceFor(ownConfig, groups.get(ownConfig) ?? [selected]);
  const point = start + input.column;
  const anchors: { path: string; offset: number }[] = [];
  const name = own.getQuickInfoAtPosition(selected, point);
  function collect(service: ts.LanguageService, path: string, offset: number) {
    for (const ref of service.getReferencesAtPosition(path, offset) ?? []) {
      const document = service.getProgram()?.getSourceFile(ref.fileName);
      if (
        !document ||
        !snapshot.has(ref.fileName) ||
        ref.fileName.startsWith(ROOT + "node_modules/")
      )
        continue;
      if ("isDefinition" in ref && ref.isDefinition) continue;
      const position = document.getLineAndCharacterOfPosition(
        ref.textSpan.start,
      );
      const filePath = ref.fileName.slice(ROOT.length);
      const key = [filePath, position.line, position.character].join(":");
      if (targets.size >= 500 && !targets.has(key)) {
        partial = true;
        break;
      }
      targets.set(key, {
        path: filePath,
        line: position.line + 1,
        column: position.character,
        name: document.text.slice(
          ref.textSpan.start,
          ref.textSpan.start + ref.textSpan.length,
        ),
      });
    }
  }
  try {
    if (!name) return empty();
    for (const def of own.getDefinitionAtPosition(selected, point) ?? []) {
      if (snapshot.has(def.fileName))
        anchors.push({ path: def.fileName, offset: def.textSpan.start });
    }
    // A compiler can report the import alias itself for an unresolved module.
    const program = own.getProgram();
    const checker = program?.getTypeChecker();
    const doc = program?.getSourceFile(selected);
    if (checker && doc) {
      const token = (function find(node: ts.Node): ts.Node {
        return (
          node.forEachChild((child) =>
            point >= child.getStart(doc) && point < child.getEnd()
              ? find(child)
              : undefined,
          ) ?? node
        );
      })(doc);
      const symbol = checker.getSymbolAtLocation(token);
      if (!symbol) return empty();
      if (symbol.flags & ts.SymbolFlags.Alias) {
        const actual = checker.getAliasedSymbol(symbol);
        if (!actual.declarations?.length) return { ...empty(), partial: true };
      }
    }
    collect(own, selected, point);
  } finally {
    own.dispose();
  }
  for (const [config, roots] of groups) {
    if (config === ownConfig || !anchors.length) continue;
    const service = serviceFor(config, roots);
    try {
      // Only query a declaration actually pulled into the consumer project.
      // Matching spellings in disconnected packages are not references.
      for (const anchor of anchors) {
        if (service.getProgram()?.getSourceFile(anchor.path))
          collect(service, anchor.path, anchor.offset);
      }
    } finally {
      service.dispose();
    }
  }
  return { targets: [...targets.values()], partial, resolved: true };
}
