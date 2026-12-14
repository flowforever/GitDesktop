import CodeMirror, {
  Decoration,
  type DecorationSet,
  EditorView,
  StateEffect,
  StateField,
} from "@uiw/react-codemirror";
import { useEffect, useMemo, useState } from "react";
import { registerFindSource } from "@/features/diff/text-search";
import { scanCodeImports, supportsCodeImports } from "./code-import-languages";
import { PR_CODE_IMPORT_MAX_CHARS } from "./pr-code-imports";

const findMark = StateEffect.define<DecorationSet>();
const findMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(findMark)) return effect.value;
    }
    return value.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The large-file editor stays off the ordinary highlighted-source path. */
export default function PrSourceEditor({
  path,
  text,
  importLinks,
  isDark,
  onReady,
}: {
  path: string;
  text: string;
  importLinks: boolean;
  isDark: boolean;
  onReady: () => void;
}) {
  const [editor, setEditor] = useState<EditorView | null>(null);
  const extensions = useMemo(
    () =>
      !importLinks ||
      !supportsCodeImports(path) ||
      text.length > PR_CODE_IMPORT_MAX_CHARS
        ? [findMarks]
        : [
            findMarks,
            EditorView.decorations.of(
              Decoration.set(
                scanCodeImports(text, path).map((item) =>
                  Decoration.mark({
                    tagName: "a",
                    attributes: {
                      href: "#mr-import",
                      "data-pr-code-import": item.specifier,
                      "data-pr-code-source": path,
                      ...(item.kind ? { "data-pr-code-kind": item.kind } : {}),
                      "aria-label": item.specifier,
                      title: "Open import at MR head",
                      draggable: "false",
                      tabindex: "0",
                      class:
                        "cursor-pointer hover:underline underline-offset-2 focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/50",
                    },
                  }).range(item.from, item.to),
                ),
              ),
            ),
          ],
    [path, text, importLinks],
  );
  useEffect(() => {
    if (!editor) return;
    // CodeMirror normalizes line endings; match against its actual offsets.
    return registerFindSource(editor.dom, {
      text: text.replace(/\r\n?/g, "\n"),
      reveal(from, to) {
        if (!editor.dom.isConnected || to > editor.state.doc.length) return;
        editor.dispatch({
          effects: [
            findMark.of(
              Decoration.set([
                Decoration.mark({ class: "gd-file-find-editor-current" }).range(
                  from,
                  to,
                ),
              ]),
            ),
            EditorView.scrollIntoView(from, { y: "center", x: "nearest" }),
          ],
        });
        return () => {
          if (editor.dom.isConnected)
            editor.dispatch({ effects: findMark.of(Decoration.none) });
        };
      },
    });
  }, [editor, text]);
  return (
    <CodeMirror
      value={text}
      readOnly
      editable={false}
      indentWithTab={false}
      theme={isDark ? "dark" : "light"}
      height="100%"
      extensions={extensions}
      basicSetup={{
        foldGutter: false,
        highlightActiveLine: false,
        highlightActiveLineGutter: false,
        autocompletion: false,
        bracketMatching: false,
        closeBrackets: false,
        syntaxHighlighting: false,
      }}
      onCreateEditor={(view) => {
        view.contentDOM.tabIndex = 0;
        view.contentDOM.setAttribute("aria-label", `Source of ${path}`);
        view.contentDOM.setAttribute("aria-readonly", "true");
        setEditor(view);
        onReady();
      }}
      className="h-full overflow-hidden text-xs [&_.cm-editor]:h-full [&_.cm-focused]:outline-none"
    />
  );
}
