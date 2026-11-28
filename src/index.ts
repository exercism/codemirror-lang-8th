import { parser } from "./syntax.grammar";
import { LRLanguage, LanguageSupport } from "@codemirror/language";
import { styleTags, tags as t } from "@lezer/highlight";

export const eighthLanguage = LRLanguage.define({
  name: "8th",
  parser: parser.configure({
    props: [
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
        "DefName": t.definition(t.function(t.variableName)),
        "VariableName": t.definition(t.variableName),
        "NamespaceName ModulePath": t.namespace,
        Namespace: t.namespace,
        Word: t.function(t.variableName),
        WordName: t.function(t.variableName),
        "if else then \";then\" repeat LoopEnd Keyword": t.controlKeyword,
        "\":\" \";\" DefinitionKeyword": t.definitionKeyword,
        "\"ns:\" \"with:\" \";with\" needs": t.moduleKeyword,
        "\"'\"": t.operator,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "{ }": t.brace,
        ", MapColon": t.separator,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: "\\", block: { open: "(*", close: "*)" } },
  },
});

export { parser };

export function eighth() {
  return new LanguageSupport(eighthLanguage);
}
