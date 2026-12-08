export interface ReviewDefinitionInput {
  path: string;
  line: number;
  column: number;
  lineText: string;
  paths: readonly string[];
  files: Readonly<Record<string, string | null>>;
}

export interface ReviewDefinitionTarget {
  path: string;
  line: number;
  column: number;
  name: string;
}

export interface ReviewDefinitionResult {
  read: string[];
  targets: ReviewDefinitionTarget[];
}

export const DEFINITION_FILE_RE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
