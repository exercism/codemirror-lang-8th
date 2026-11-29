# 8th language support for CodeMirror

![NPM Version](https://img.shields.io/npm/v/@exercism/codemirror-lang-8th)

This package gives CodeMirror 6 a Lezer grammar for [8th](https://8th-dev.com/), a Forth-like language, with highlighting, indentation, folding and completion.
Exercism's editor uses it for the 8th track.

```js
import { eighth } from "@exercism/codemirror-lang-8th";

new EditorView({ extensions: [basicSetup, eighth()] });
```

The code uses the name `eighth`, because a JavaScript name can't start with a digit.

## Install

- npm: `npm install @exercism/codemirror-lang-8th`
- Yarn: `yarn add @exercism/codemirror-lang-8th`
- Bun: `bun add @exercism/codemirror-lang-8th`

## What it reads

8th splits its source at whitespace, and so does this grammar.
An external tokenizer in `src/tokens.ts` reads every token and decides what it is.
Inside an array or a map it also splits at `,`, `:` and the closing bracket, the way 8th's JSON reader does.

The tree has nodes for:

- word definitions (`: name \ a -- b ... ;`), with the name in `DefName` and the stack effect in `StackEffect`. The grammar also reads `SED:` stack effects.
- `var`, `var,`, `constant` and `defer:`, with the name in `VariableName`.
- `if ... else ... then`, `!if` and `;then` in `Conditional`, and `repeat ... again`, `while`, `while!`, `until` and `until!` in `Loop`.
- quotations (`( ... )`), arrays (`[ ... ]`) and maps (`{ ... }`), including bare keys such as `{ Mercury: 0.24 }`.
- words with a namespace (`a:map`), which split into `Namespace` and `Word`, and ticked words (`' s:cmp`).
- strings, numbers (including `0xff`, `$ff` and `1k`), characters (`'a`), regexes (`/[^[:alpha:] ]+/`), `true`, `false` and `null`.
- `\` and `--` line comments and `(* ... *)` block comments.
- `needs`, `ns:` and `with: ... ;with`.

The `G:` forms of the structure words, such as `G:if` and `G:(`, work like the plain ones.
`;:` ends one definition and starts the next.

## Completion

- After a namespace such as `a:`, `s:`, `n:` or `m:`, completion offers the words in that namespace, with their stack effects.
  Each word that needs a library lists it in the completion, for example `needs types/set`.
- Elsewhere it offers the words outside any namespace, the namespaces themselves, and snippets for a word definition, `if ... then`, `if ... else ... then`, `!if`, `;then`, `repeat` loops, `loop`, `times`, `var`, `constant`, `needs` and `with:`.
  It also has snippets for `a:each`, `a:map`, `a:filter`, `a:reduce`, `m:each`, `m:map` and `s:each`.
- It offers the words, variables and constants defined earlier in the file.
  8th reads a file once from the top, so a word defined lower down isn't offered.
  A word can call itself, so its own name is offered inside its body.
- It offers nothing inside strings, regexes, comments and stack effects, or while a new name is being typed.

`src/words.ts` lists 8th's words.
`scripts/extract-words.py` builds it from 8th's [words list](https://8th-dev.com/words.html), and keeps only each word's name, its stack effect and the library it needs.

## Developing

Run `bun install` to install the dependencies.

- `bun run dev` starts a [Vite](https://vite.dev/) server that shows `index.html` with the grammar.
- `bun run prepare` builds the package into `dist/`.
- `bun run test` builds the package and runs the tests.
  The grammar needs the external tokenizer, so the tests use the built parser.

The tests are in `test/`:

- `test/cases/*.txt` hold the grammar tests, in Lezer's test format.
- `test/completion.test.ts` checks what completion offers at a given position.
- `test/editor.test.ts` checks highlighting, indentation and folding.

To keep the package working on the Exercism website, don't change the versions of `@codemirror/language`, `@lezer/highlight` and `@lezer/lr`.

## Publishing

To publish a new version, set `version` in `package.json` and commit it.
Then push a tag made of `v` followed by that version, for example `v1.0.0`.
The tag starts the Publish workflow, which builds and tests the package and publishes it to npm.
If the tag differs from `version`, the workflow stops before it publishes.

## Resources

- [8th](https://8th-dev.com/), and its [manual](https://8th-dev.com/manual.pdf)
- [CodeMirror](https://codemirror.net/docs/)
- [Lezer](https://lezer.codemirror.net/docs/guide/)
