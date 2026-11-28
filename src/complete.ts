import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { SyntaxNode } from "@lezer/common";
import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  snippetCompletion,
} from "@codemirror/autocomplete";
import { namespaces } from "./words";

// Nothing is offered inside these, or while a new name is being typed.
const dontComplete = new Set([
  "String",
  "Regex",
  "Character",
  "LineComment",
  "BlockComment",
  "StackEffect",
  "DefName",
  "VariableName",
  "NamespaceName",
  "ModulePath",
]);

// These words are followed by a new name, such as `: square` or `var count`.
const beforeName = /(^|\s)(:|var,?|constant|defer:|ns:|with:|needs)\s+$/;

const numberPattern = /^[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;

const namespacePrefix = /^([A-Za-z_][A-Za-z0-9_]*):/;

const keywords = new Set([
  ":", ";", "if", "!if", "else", "then", ";then", "repeat", "again", "while", "while!", "until",
  "until!", "break", ";;", "var", "var,", "constant", "defer:", "ns:", "with:", ";with", "needs",
  "locals:", "true", "false", "null",
]);

function inside(node: SyntaxNode | null, names: Set<string>) {
  for (let cur = node; cur; cur = cur.parent) if (names.has(cur.name)) return true;
  return false;
}

const brackets = new Set(["Array", "Map", "Quotation"]);

// Inside an array or a map, `,` and brackets end a word as well as spaces.
function inJson(node: SyntaxNode | null) {
  for (let cur = node; cur; cur = cur.parent) if (brackets.has(cur.name)) return cur.name != "Quotation";
  return false;
}

/// The word before the cursor, if the cursor is somewhere that a word can go.
export function wordBefore(context: CompletionContext): { from: number; text: string } | null {
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (inside(inner, dontComplete)) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  let text = /\S*$/.exec(before)![0];
  if (inJson(inner)) {
    const cut = Math.max(text.lastIndexOf(","), text.lastIndexOf("["), text.lastIndexOf("{"));
    if (cut >= 0) text = text.slice(cut + 1);
  } else if (/^[\[{]/.test(text)) {
    text = text.slice(1);
  }
  if (/^["']/.test(text)) return null;
  if (beforeName.test(before.slice(0, before.length - text.length))) return null;
  if (!context.explicit && (!text || numberPattern.test(text))) return null;
  return { from: context.pos - text.length, text };
}

/// A snippet: its label, its detail and its body.
export type SnippetSpec = [string, string, string];

export const snippets: SnippetSpec[] = [
  [":", "word definition", ": ${name} \\ ${a} -- ${b}\n\t${}\n;"],
  ["if", "if then", "if\n\t${}\nthen"],
  ["if", "if else then", "if\n\t${}\nelse\n\t${}\nthen"],
  ["!if", "if not then", "!if\n\t${}\nthen"],
  ["if", "if ;then, which leaves the word", "if ${} ;then"],
  ["repeat", "repeat while", "repeat\n\t${}\nwhile"],
  ["repeat", "repeat again, with break", "repeat\n\t${}\n\t${test} if break then\nagain"],
  ["loop", "( ) low high loop", "( ${} ) ${1} ${10} loop"],
  ["times", "( ) n times", "( ${} ) ${n} times"],
  ["var", "variable", "var ${name}"],
  ["constant", "constant", "constant ${name}"],
  ["needs", "load a library", "needs ${path}"],
  ["with:", "namespace block", "with: ${n}\n\t${}\n;with"],
  ["a:each", "( ) a:each", "( ${} ) a:each"],
  ["a:map", "( ) a:map", "( ${} ) a:map"],
  ["a:filter", "( ) a:filter", "( ${} ) a:filter"],
  ["a:reduce", "( ) initial a:reduce", "( ${} ) ${0} a:reduce"],
  ["m:each", "( ) m:each", "( ${} ) m:each"],
  ["m:map", "( ) m:map", "( ${} ) m:map"],
  ["s:each", "( ) s:each", "( ${} ) s:each"],
];

function snippetOption([label, detail, body]: SnippetSpec): Completion {
  return snippetCompletion(body, { label, detail, type: "keyword", boost: -1 });
}

function wordOption(label: string, effect: string, needs?: string): Completion {
  const detail = needs ? `${effect}  (needs ${needs})` : effect;
  return { label, detail, type: keywords.has(label) ? "keyword" : "function" };
}

// Each namespace's words, with the namespace in the label, and its snippets.
const namespaceOptions = new Map<string, Completion[]>();
for (const [ns, { words }] of Object.entries(namespaces)) {
  const options = words.map(([name, effect, needs]) => wordOption(`${ns}:${name}`, effect, needs));
  for (const snippet of snippets) if (snippet[0].startsWith(ns + ":")) options.push(snippetOption(snippet));
  namespaceOptions.set(ns, options);
}

// The words outside any namespace, the namespaces themselves, and the
// snippets for the common forms.
const globalOptions: Completion[] = [
  ...namespaces.G.words.map(([name, effect, needs]) => wordOption(name, effect, needs)),
  ...Object.entries(namespaces)
    .filter(([ns]) => ns != "G")
    .map(([ns, { title }]) => ({ label: ns + ":", detail: `${title} words`, type: "namespace", boost: -2 })),
  ...snippets.filter(([label]) => !namespacePrefix.test(label) || label.endsWith(":")).map(snippetOption),
];

/// Completes 8th's words. After a namespace such as `a:`, it offers the words
/// in that namespace. Elsewhere it offers the words outside any namespace, the
/// namespaces and the snippets.
export const builtinCompletionSource: CompletionSource = (context) => {
  const word = wordBefore(context);
  if (!word) return null;
  const ns = namespacePrefix.exec(word.text);
  const options = (ns && namespaceOptions.get(ns[1])) || globalOptions;
  return { from: word.from, options, validFor: ns ? /^[A-Za-z_][A-Za-z0-9_]*:\S*$/ : /^[^\s:]*$/ };
};

function effectText(state: EditorState, node: SyntaxNode | null) {
  if (!node) return undefined;
  return state.sliceDoc(node.from, node.to).replace(/^(\\|SED:)\s*/, "").trim() || undefined;
}

/// The words, variables and constants defined in the file before `pos`. A word
/// can call itself, so a definition's name counts from the name onwards.
export function localNames(state: EditorState, pos: number): Completion[] {
  const found = new Map<string, Completion>();
  syntaxTree(state).iterate({
    enter(node) {
      if (node.from >= pos) return false;
      if (node.name == "DefName" && node.to < pos) {
        const label = state.sliceDoc(node.from, node.to);
        const effect = effectText(state, node.node.nextSibling?.name == "StackEffect" ? node.node.nextSibling : null);
        found.set(label, { label, type: "function", detail: effect });
      } else if (node.name == "VariableName" && node.to < pos) {
        const label = state.sliceDoc(node.from, node.to);
        const keyword = node.node.prevSibling ? state.sliceDoc(node.node.prevSibling.from, node.node.prevSibling.to) : "";
        found.set(label, { label, type: keyword == "constant" ? "constant" : "variable" });
      }
      return undefined;
    },
  });
  return [...found.values()];
}

/// Completes the words, variables and constants defined earlier in the file.
export const localCompletionSource: CompletionSource = (context): CompletionResult | null => {
  const word = wordBefore(context);
  if (!word) return null;
  const options = localNames(context.state, word.from);
  if (!options.length) return null;
  return { from: word.from, options, validFor: /^\S*$/ };
};
