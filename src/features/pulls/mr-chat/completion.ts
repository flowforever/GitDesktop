import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { AgentKind } from "@/lib/ai/agent";
import { aiExcludePatterns, filterPathsByAiIgnore } from "@/lib/ai/ignore";
import {
  buildPrompt,
  filterCommands,
  findCommand,
  mergeCommands,
  parseSlashInvocation,
} from "@/lib/ai/slash";
import { gitListTracked } from "@/lib/git/api";
import { useAgentCommands } from "@/lib/git/queries";
import type { CustomCommand } from "@/lib/settings/api";

type Kind = "command" | "skill" | "file";
export interface ComposerChoice {
  value: string;
  detail?: string;
}

interface Token {
  kind: Kind;
  query: string;
  start: number;
  end: number;
}

const LIMIT = 20;

export function completionToken(
  value: string,
  start: number,
  end: number,
  agent: AgentKind,
): Token | null {
  if (start !== end) return null;
  const before = value.slice(0, start);
  const after = value.slice(start);
  const slash = /^\/([\w-]*)$/.exec(before);
  const commandTail = /^[\w-]*(?=\s|$)/.exec(after);
  if (slash && commandTail)
    return {
      kind: "command",
      query: slash[1],
      start: 0,
      end: start + commandTail[0].length,
    };

  // Exclude e-mail addresses, shell variables (for other harnesses), and
  // selected ranges. Keep the whole token on both sides of the caret.
  const inline = /(?:^|\s)([@$])([^\s@$"']*)$/.exec(before);
  if (!inline) return null;
  const [, marker, query] = inline;
  if (marker === "$" && (agent !== "codex" || !/^[a-zA-Z0-9_-]*$/.test(query)))
    return null;
  const suffix = after.match(
    marker === "@" ? /^[^\s@$"']*/ : /^[a-zA-Z0-9_-]*/,
  )?.[0];
  return {
    kind: marker === "@" ? "file" : "skill",
    query,
    start: start - marker.length - query.length,
    end: start + (suffix?.length ?? 0),
  };
}

function explicitSkillName(name: string): boolean {
  return /^[\w-]+$/.test(name);
}

function requestedSkills(message: string): string[] {
  // Dollar amounts such as $20 aren't requests for a skill.
  return Array.from(
    message.matchAll(/(?:^|\s)\$([\w-]+)(?![\w/-])/g),
    (match) => match[1],
  )
    .filter((name) => /[a-z_]/i.test(name))
    .map((name) => name.toLowerCase());
}

function suggestiblePath(path: string): boolean {
  // File references are prompt text, not attachments. Do not surface unsuitable,
  // private credential-style paths, or path spellings that leave the checkout.
  if (/^[\\/]|^[a-z]:|[\\\p{Cc}]/iu.test(path)) return false;
  return path
    .split("/")
    .every(
      (segment) =>
        Boolean(segment) &&
        !/^\.{1,2}$|^\.git$|^\.env(?:\.|$)|^\.npmrc$|^\.netrc$|^\.ssh$|^id_(?:rsa|ed25519)|\.(?:pem|key|p12|pfx)$/i.test(
          segment,
        ),
    );
}

export function insertCompletion(
  value: string,
  token: Token,
  choice: ComposerChoice,
): { text: string; caret: number } {
  const ref =
    token.kind === "file" && !/^[^\s@"'$]+$/.test(choice.value)
      ? JSON.stringify(choice.value)
      : choice.value;
  const marked = { command: "/", skill: "$", file: "@" }[token.kind] + ref;
  const rest = value.slice(token.end);
  const gap = /^\s/.test(rest) ? "" : " ";
  return {
    text: value.slice(0, token.start) + marked + gap + rest,
    caret: token.start + marked.length + (gap || rest.startsWith(" ") ? 1 : 0),
  };
}

export function useMrChatCompletion({
  agent,
  repoPath,
  enabled,
  draftKey,
  value,
  customCommands,
  ignorePatterns,
}: {
  agent: AgentKind;
  repoPath: string;
  enabled: boolean;
  draftKey: string;
  value: string;
  customCommands: CustomCommand[];
  ignorePatterns: string | undefined;
}) {
  const id = useId();
  const [cursor, setCursor] = useState<{
    value: string;
    key: string;
    start: number;
    end: number;
    dismissed?: boolean;
  } | null>(null);
  const [index, setIndex] = useState(0);
  const token =
    enabled &&
    cursor?.key === draftKey &&
    cursor.value === value &&
    !cursor.dismissed
      ? completionToken(value, cursor.start, cursor.end, agent)
      : null;
  const resolveAfterLookup =
    parseSlashInvocation(value.trim()) !== null ||
    (agent === "codex" && requestedSkills(value).length > 0);
  const discovered = useAgentCommands(
    repoPath,
    agent,
    enabled &&
      Boolean(repoPath) &&
      (token?.kind === "skill" ||
        token?.kind === "command" ||
        resolveAfterLookup),
  );
  // Treat discovery as a separate submit gate even after the suggestion
  // menu closes, the user pastes a complete invocation, or moves the caret.
  const submissionLookup = !resolveAfterLookup
    ? null
    : discovered.isFetching && discovered.data === undefined
      ? "loading"
      : discovered.isError
        ? "failed"
        : discovered.data === undefined
          ? "loading"
          : null;
  const files = useQuery({
    queryKey: ["mr-chat-suggestible-files", repoPath, ignorePatterns] as const,
    enabled:
      Boolean(repoPath) &&
      token?.kind === "file" &&
      ignorePatterns !== undefined,
    queryFn: async () => {
      const exclude = await aiExcludePatterns(repoPath, ignorePatterns ?? "");
      const paths = (await gitListTracked(repoPath)).filter(({ path }) =>
        suggestiblePath(path),
      );
      return (await filterPathsByAiIgnore({ repoPath, paths, exclude })).paths;
    },
    staleTime: 0,
    retry: false,
    networkMode: "always",
  });
  const agentEntries = discovered.data ?? [];
  const skills = agentEntries.filter(
    (entry) => entry.kind === "skill" && explicitSkillName(entry.name),
  );
  const commands = mergeCommands(
    agentEntries.filter(
      (entry) =>
        explicitSkillName(entry.name) &&
        (agent !== "codex" || entry.kind !== "skill"),
    ),
    customCommands,
    agent,
  );
  let choices: ComposerChoice[] = [];
  const query = token?.query.toLowerCase() ?? "";
  if (token?.kind === "command") {
    choices = filterCommands(commands, query)
      .slice(0, LIMIT)
      .map((entry) => ({ value: entry.name, detail: entry.description }));
  } else if (token?.kind === "skill") {
    choices = skills
      .filter((entry) => entry.name.toLowerCase().includes(query))
      .slice(0, LIMIT)
      .map((entry) => ({ value: entry.name, detail: entry.description }));
  } else if (token?.kind === "file" && !files.isFetching && !files.isError) {
    choices = (files.data ?? [])
      .filter((path) => path.toLowerCase().includes(query))
      .slice(0, LIMIT)
      .map((path) => ({ value: path }));
  }

  const active = Math.min(index, Math.max(0, choices.length - 1));
  const sync = (text: string, start: number, end: number) => {
    if (
      cursor?.value === text &&
      cursor.start === start &&
      cursor.end === end &&
      cursor.key === draftKey
    )
      return;
    setIndex(0);
    setCursor({ value: text, key: draftKey, start, end });
  };
  const dismiss = () => {
    setCursor((current) => (current ? { ...current, dismissed: true } : null));
  };
  const pick = (choice: ComposerChoice) => {
    if (!token) return null;
    dismiss();
    return insertCompletion(value, token, choice);
  };
  const move = (direction: number) => {
    if (choices.length)
      setIndex((active + direction + choices.length) % choices.length);
  };

  // Commands use the same headless dispatch rules as Agent Sessions. Codex
  // exec receives prose (no interactive slash/skill UI); reference installed
  // skills by name instead of reading or adding their contents to the prompt.
  const resolve = (message: string): string | null => {
    const invocation = parseSlashInvocation(message);
    const command = invocation ? findCommand(commands, invocation.name) : null;
    if (command && invocation) {
      if (command.action === "clear") return null;
      message = buildPrompt(command, invocation.args);
    }
    if (agent !== "codex") return message;
    const requested = new Set(requestedSkills(message));
    const referenced = [
      ...new Set(
        skills
          .filter((skill) => requested.has(skill.name.toLowerCase()))
          .map((skill) => `Use the "${skill.name}" skill.`),
      ),
    ];
    return referenced.length
      ? `${referenced.join("\n")}\n\n${message}`
      : message;
  };

  return {
    id,
    token,
    choices,
    active,
    loading:
      token?.kind === "file"
        ? files.isFetching || ignorePatterns === undefined
        : discovered.isFetching,
    failed: token?.kind === "file" ? files.isError : discovered.isError,
    submissionLookup,
    retryLookup: () => void discovered.refetch(),
    sync,
    dismiss,
    pick,
    move,
    highlight: setIndex,
    resolve,
  };
}

export type MrChatCompletion = ReturnType<typeof useMrChatCompletion>;
