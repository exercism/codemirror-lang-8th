// The grammar tests check the tree. These check what the tree is for: that the
// highlighter tags the right nodes, that new lines are indented, and that
// blocks fold.

import { describe, expect, test } from "bun:test";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, foldable, getIndentation } from "@codemirror/language";
import { eighth, eighthLanguage } from "../dist/index.js";

const probe = tagHighlighter([
  { tag: t.definitionKeyword, class: "definition" },
  { tag: t.controlKeyword, class: "control" },
  { tag: t.moduleKeyword, class: "module" },
  { tag: t.number, class: "number" },
  { tag: t.string, class: "string" },
  { tag: t.regexp, class: "regexp" },
  { tag: t.character, class: "char" },
  { tag: t.bool, class: "bool" },
  { tag: t.null, class: "null" },
  { tag: t.docComment, class: "effect" },
  { tag: t.lineComment, class: "comment" },
  { tag: t.blockComment, class: "comment" },
  { tag: t.namespace, class: "namespace" },
  { tag: t.definition(t.function(t.variableName)), class: "defWord" },
  { tag: t.definition(t.variableName), class: "defVariable" },
  { tag: t.function(t.variableName), class: "call" },
]);

function highlights(code: string) {
  const tree = eighthLanguage.parser.parse(code);
  const found: string[] = [];
  highlightTree(tree, probe, (from, to, cls) => found.push(`${cls}:${code.slice(from, to)}`));
  return found;
}

function stateFor(doc: string) {
  const created = EditorState.create({ doc, extensions: [eighth()] });
  ensureSyntaxTree(created, doc.length, 5000);
  return created.update({}).state;
}

// The indentation for a new line at the `|`.
function indentAt(code: string) {
  const pos = code.indexOf("|");
  const state = stateFor(code.slice(0, pos) + code.slice(pos + 1));
  return getIndentation(state, pos);
}

describe("highlighting", () => {
  test("tags definitions, stack effects and calls", () => {
    expect(highlights(": square \\ n -- n\n  dup n:* ;")).toEqual([
      "definition::",
      "defWord:square",
      "effect:\\ n -- n",
      "call:dup",
      "namespace:n:",
      "call:*",
      "definition:;",
    ]);
  });

  test("tags control words, literals and comments", () => {
    expect(highlights("'a /x+/ \"s\" 1.5 true null if else then \\ c")).toEqual([
      "char:'a",
      "regexp:/x+/",
      "string:\"s\"",
      "number:1.5",
      "bool:true",
      "null:null",
      "control:if",
      "control:else",
      "control:then",
      "comment:\\ c",
    ]);
  });

  test("tags variables and libraries", () => {
    expect(highlights("var total\nneeds types/set")).toEqual([
      "definition:var",
      "defVariable:total",
      "module:needs",
      "namespace:types/set",
    ]);
  });
});

describe("indentation", () => {
  test("indents the body of a definition", () => {
    expect(indentAt(": square \\ n -- n\n|")).toBe(2);
    expect(indentAt(": square \\ n -- n\n  dup n:*\n|;")).toBe(0);
  });

  test("indents conditionals and loops", () => {
    expect(indentAt(": f\n  dup if\n|")).toBe(4);
    expect(indentAt(": f\n  dup if\n    drop\n|else")).toBe(2);
    expect(indentAt(": f\n  dup if\n    drop\n|then\n;")).toBe(2);
    expect(indentAt(": f\n  repeat\n|")).toBe(4);
    expect(indentAt(": f\n  repeat\n    n:1-\n|while!\n;")).toBe(2);
  });

  test("indents quotations, arrays and maps", () => {
    expect(indentAt("(\n|")).toBe(2);
    expect(indentAt("(\n  dup\n|) a:map")).toBe(0);
    expect(indentAt("{\n|")).toBe(2);
  });
});

describe("folding", () => {
  function foldAt(code: string, line: number) {
    const state = stateFor(code);
    const l = state.doc.line(line);
    const range = foldable(state, l.from, l.to);
    return range ? state.sliceDoc(range.from, range.to) : null;
  }

  test("folds a definition after its stack effect", () => {
    expect(foldAt(": square \\ n -- n\n  dup n:*\n;", 1)).toBe("\n  dup n:*\n");
  });

  test("folds conditionals, loops and quotations", () => {
    expect(foldAt("dup if\n  drop\nthen", 1)).toBe("\n  drop\n");
    expect(foldAt("repeat\n  n:1-\nwhile!", 1)).toBe("\n  n:1-\n");
    expect(foldAt("(\n  dup\n) a:map", 1)).toBe("\n  dup\n");
  });
});
