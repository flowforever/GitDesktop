import ts from "typescript";

export const isWorkspaceManifest = (path: string) =>
  /(?:^|\/)package\.json$/.test(path) && !/(?:^|\/)node_modules\//.test(path);

export function resolveWorkspaceModule(
  name: string,
  root: string,
  locations: readonly string[],
  options: ts.CompilerOptions,
  host: ts.ModuleResolutionHost,
  mode?: ts.ResolutionMode,
) {
  if (locations.length !== 1) return undefined;
  const match = /^(@[^/]+\/[^/]+|[^@./][^/]*)(\/.*)?$/.exec(name);
  if (!match) return undefined;
  const fake = `${root}node_modules/${match[1]}/`;
  const translate = (path: string) =>
    path.startsWith(fake) ? locations[0] + path.slice(fake.length) : path;
  return ts.resolveModuleName(
    name,
    root + "__review__.ts",
    options,
    {
      ...host,
      fileExists: (path) => host.fileExists(translate(path)),
      readFile: (path) => host.readFile(translate(path)),
      directoryExists: (path) =>
        !!host.directoryExists?.(translate(path)) ||
        fake.startsWith(path.replace(/\/$/, "") + "/"),
      realpath: translate,
    },
    undefined,
    undefined,
    mode,
  );
}

export function bareWorkspacePackage(name: string) {
  return /^(@[^/]+\/[^/]+|[^@./][^/]*)(\/.*)?$/.exec(name)?.[1];
}
