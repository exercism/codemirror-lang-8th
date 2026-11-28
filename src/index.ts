import { parser } from "./syntax.grammar";
import {
  LRLanguage,
  LanguageSupport,
  TreeIndentContext,
  delimitedIndent,
  foldInside,
  foldNodeProp,
  indentNodeProp,
} from "@codemirror/language";
import { styleTags, tags as t } from "@lezer/highlight";
import { SyntaxNode } from "@lezer/common";
import { builtinCompletionSource, localCompletionSource, snippets } from "./complete";

// The body of a block goes one unit in from the line that opens it, and the
// word that closes it goes back to that line's indentation:
//
//   : leap-year? \ n -- T
//     dup 4 n:mod 0 n:= if
//       ...
//     then
//   ;
function blockIndent(closing: RegExp) {
  return (context: TreeIndentContext) =>
    closing.test(context.textAfter) ? context.baseIndent : context.baseIndent + context.unit;
}

// Folds a block from the end of its opening line to the word that closes it.
function foldBlock(open: (node: SyntaxNode) => SyntaxNode | null, closers: string[]) {
  return (node: SyntaxNode) => {
    const first = open(node);
    const last = node.lastChild;
    if (!first || !last || !closers.includes(last.name) || last.from <= first.to) return null;
    return { from: first.to, to: last.from };
  };
}

export const eighthLanguage = LRLanguage.define({
  name: "8th",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        Definition: blockIndent(/^\s*;(\s|$)/),
        Conditional: blockIndent(/^\s*(else|then|;then)(\s|$)/),
        Loop: blockIndent(/^\s*(again|while!?|until!?)(\s|$)/),
        Quotation: delimitedIndent({ closing: ")", align: false }),
        Array: delimitedIndent({ closing: "]" }),
        Map: delimitedIndent({ closing: "}" }),
      }),
      foldNodeProp.add({
        Definition: foldBlock((node) => node.getChild("StackEffect") ?? node.getChild("DefName"), [";"]),
        Conditional: foldBlock((node) => node.firstChild, ["then", ";then"]),
        Loop: foldBlock((node) => node.firstChild, ["LoopEnd"]),
        "Quotation Array Map": foldInside,
        BlockComment: (node) => ({ from: node.from + 2, to: node.to - 2 }),
      }),
      styleTags({
        LineComment: t.lineComment,
        BlockComment: t.blockComment,
        StackEffect: t.docComment,
        Number: t.number,
        String: t.string,
        Regex: t.regexp,
        Character: t.character,
        Boolean: t.bool,
        Null: t.null,
        DefName: t.definition(t.function(t.variableName)),
        VariableName: t.definition(t.variableName),
        "NamespaceName ModulePath Namespace": t.namespace,
        "Word WordName": t.function(t.variableName),
        'if else then ";then" repeat LoopEnd Keyword': t.controlKeyword,
        '":" ";" DefinitionKeyword': t.definitionKeyword,
        '"ns:" "with:" ";with" needs': t.moduleKeyword,
        "'": t.operator,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "{ }": t.brace,
        ", MapColon": t.separator,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: "\\", block: { open: "(*", close: "*)" } },
    closeBrackets: { brackets: ["(", "[", "{", '"'] },
    indentOnInput: /^\s*(;|else|then|;then|again|while!?|until!?|\)|\]|\})$/,
  },
});

export { parser, builtinCompletionSource, localCompletionSource, snippets };
export { namespaces } from "./words";

/// 8th language support, with completion for 8th's words by namespace,
/// snippets, and the words and variables defined in the file.
export function eighth() {
  return new LanguageSupport(eighthLanguage, [
    eighthLanguage.data.of({ autocomplete: builtinCompletionSource }),
    eighthLanguage.data.of({ autocomplete: localCompletionSource }),
  ]);
}
