// 8th splits its source at whitespace and then decides what each piece is, so
// this tokenizer reads every token for the grammar. Inside an array or a map,
// `,` and the closing bracket also end a token, so the context tracker below
// keeps a stack of the open brackets. The tokenizer also asks the parse state
// when the grammar wants a new name (after `:`, `var`, `ns:` and the like),
// because any text can be a name there.

import { ContextTracker, ExternalTokenizer, InputStream, Stack } from "@lezer/lr";
import {
  Word,
  Namespace,
  name,
  Number,
  Character,
  String,
  Regex,
  Boolean,
  Null,
  LineComment,
  BlockComment,
  StackEffect,
  defStart,
  defEnd,
  quoteOpen,
  quoteClose,
  arrayOpen,
  arrayClose,
  mapOpen,
  mapClose,
  comma,
  mapColon,
  tick,
  ifKeyword,
  elseKeyword,
  thenKeyword,
  exitThen,
  repeatKeyword,
  loopEnd,
  varKeyword,
  nsKeyword,
  withKeyword,
  endWith,
  needsKeyword,
  Keyword,
} from "./syntax.grammar.terms";

const enum Ch {
  Newline = 10,
  Return = 13,
  Quote = 34,
  Apostrophe = 39,
  ParenR = 41,
  Star = 42,
  Comma = 44,
  Slash = 47,
  Colon = 58,
  BracketL = 91,
  Backslash = 92,
  BracketR = 93,
  BraceL = 123,
  BraceR = 125,
}

function isSpace(ch: number) {
  return ch < 0 || ch == 32 || (ch >= 9 && ch <= 13) || ch == 0xa0 || ch == 0xfeff;
}

// Inside an array or a map, 8th's JSON reader also ends a token at these.
function isJsonDelimiter(ch: number) {
  return ch == Ch.Comma || ch == Ch.BracketR || ch == Ch.BraceR || ch == Ch.BracketL || ch == Ch.BraceL;
}

function tokenEnds(ch: number, inJson: boolean) {
  return isSpace(ch) || (inJson && isJsonDelimiter(ch));
}

function rawLength(input: InputStream, inJson: boolean) {
  let i = 0;
  while (!tokenEnds(input.peek(i), inJson)) i++;
  return i;
}

function text(input: InputStream, length: number) {
  let result = "";
  for (let i = 0; i < length; i++) result += globalThis.String.fromCharCode(input.peek(i));
  return result;
}

function lineEnd(input: InputStream, from: number) {
  let i = from;
  for (let ch = input.peek(i); ch >= 0 && ch != Ch.Newline && ch != Ch.Return; ch = input.peek(++i));
  return i;
}

function stringEnd(input: InputStream) {
  let i = 1;
  for (;;) {
    const ch = input.peek(i);
    if (ch < 0) return i;
    i++;
    if (ch == Ch.Backslash) {
      if (input.peek(i) >= 0) i++;
    } else if (ch == Ch.Quote) {
      return i;
    }
  }
}

function blockCommentEnd(input: InputStream) {
  let i = 2;
  for (;;) {
    const ch = input.peek(i);
    if (ch < 0) return i;
    i++;
    if (ch == Ch.Star && input.peek(i) == Ch.ParenR) return i + 1;
  }
}

// A regex runs from `/` to the next `/` outside a character class, on the
// same line, and can have flags after it: `/[^[:alpha:] ]+/`, `/abc/i`. A token
// such as `/2up` that has no closing slash is a word.
function regexEnd(input: InputStream, inJson: boolean) {
  if (isSpace(input.peek(1))) return -1;
  let i = 1;
  let inClass = false;
  for (;;) {
    const ch = input.peek(i);
    if (ch < 0 || ch == Ch.Newline || ch == Ch.Return) return -1;
    if (ch == Ch.Backslash) {
      i += 2;
    } else if (inClass && ch == Ch.BracketL && input.peek(i + 1) == Ch.Colon) {
      // A POSIX class such as `[:alpha:]` inside a character class.
      let j = i + 2;
      while (input.peek(j) >= 0 && !(input.peek(j) == Ch.Colon && input.peek(j + 1) == Ch.BracketR)) {
        if (input.peek(j) == Ch.Newline) return -1;
        j++;
      }
      i = j + 2;
    } else if (ch == Ch.BracketL && !inClass) {
      inClass = true;
      i++;
      if (input.peek(i) == 94 /* ^ */) i++;
      if (input.peek(i) == Ch.BracketR) i++;
    } else if (ch == Ch.BracketR && inClass) {
      inClass = false;
      i++;
    } else if (ch == Ch.Slash && !inClass) {
      i++;
      while (/[a-zA-Z]/.test(globalThis.String.fromCharCode(input.peek(i)))) i++;
      return tokenEnds(input.peek(i), inJson) ? i : -1;
    } else {
      i++;
    }
  }
}

// 8th reads `$ff` as hex, and `1k`, `1g` and `1t` as a thousand, a billion
// and a trillion.
const numberPattern =
  /^[-+]?(?:\$[0-9a-fA-F_]+|0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?[kmgt]?)$/;

// A word with a namespace, such as `a:map`, `s:/` or `n:>roman`.
const qualifiedPattern = /^[A-Za-z_][A-Za-z0-9_]*:(?=.)/;

const keywords: Record<string, number> = {
  ":": defStart,
  ";": defEnd,
  "(": quoteOpen,
  ")": quoteClose,
  "'": tick,
  if: ifKeyword,
  "!if": ifKeyword,
  else: elseKeyword,
  then: thenKeyword,
  ";then": exitThen,
  repeat: repeatKeyword,
  again: loopEnd,
  while: loopEnd,
  "while!": loopEnd,
  until: loopEnd,
  "until!": loopEnd,
  var: varKeyword,
  "var,": varKeyword,
  constant: varKeyword,
  "defer:": varKeyword,
  "ns:": nsKeyword,
  "with:": withKeyword,
  ";with": endWith,
  needs: needsKeyword,
  break: Keyword,
  ";;": Keyword,
  ";;;": Keyword,
  "locals:": Keyword,
  true: Boolean,
  false: Boolean,
  null: Null,
};

function readComment(input: InputStream, stack: Stack, from: number, effect: boolean) {
  const end = lineEnd(input, from);
  if (effect && stack.canShift(StackEffect)) {
    input.acceptToken(StackEffect, end);
  } else {
    input.acceptToken(LineComment, end);
  }
}

const enum Bracket {
  Array,
  Map,
  Quotation,
}

class Brackets {
  constructor(
    readonly kind: Bracket,
    readonly parent: Brackets | null,
    readonly hash: number,
  ) {}

  static push(kind: Bracket, parent: Brackets | null) {
    return new Brackets(kind, parent, ((parent ? parent.hash : 0) * 3 + kind + 1) | 0);
  }
}

export const brackets = new ContextTracker<Brackets | null>({
  start: null,
  shift(context, term) {
    if (term == arrayOpen) return Brackets.push(Bracket.Array, context);
    if (term == mapOpen) return Brackets.push(Bracket.Map, context);
    if (term == quoteOpen) return Brackets.push(Bracket.Quotation, context);
    if (term == arrayClose || term == mapClose || term == quoteClose) return context ? context.parent : null;
    return context;
  },
  hash: (context) => (context ? context.hash : 0),
  strict: false,
});

export const tokens = new ExternalTokenizer(
  (input: InputStream, stack: Stack) => {
    const ch = input.next;
    if (isSpace(ch)) return;
    const context: Brackets | null = stack.context;
    const inJson = context != null && context.kind != Bracket.Quotation;
    const inMap = context != null && context.kind == Bracket.Map;

    // The rest of a word such as `a:map`, after its namespace.
    if (input.peek(-1) == Ch.Colon && !isSpace(input.peek(-2)) && stack.canShift(Word) && !stack.canShift(Number)) {
      input.acceptToken(Word, Math.max(1, rawLength(input, inJson)));
      return;
    }

    if (stack.canShift(name)) {
      input.acceptToken(name, Math.max(1, rawLength(input, inJson)));
      return;
    }

    if (ch == Ch.Quote) {
      input.acceptToken(String, stringEnd(input));
      return;
    }
    if (inJson) {
      if (ch == Ch.Comma) return input.acceptToken(comma, 1);
      if (ch == Ch.Colon && inMap) return input.acceptToken(mapColon, 1);
    }
    if (ch == Ch.BracketR && stack.canShift(arrayClose)) return input.acceptToken(arrayClose, 1);
    if (ch == Ch.BraceR && stack.canShift(mapClose)) return input.acceptToken(mapClose, 1);
    if (ch == Ch.BracketL) return input.acceptToken(arrayOpen, 1);
    if (ch == Ch.BraceL) return input.acceptToken(mapOpen, 1);

    // A character such as `'a` or `']`.
    if (ch == Ch.Apostrophe && !isSpace(input.peek(1))) {
      const size = input.peek(1) >= 0xd800 && input.peek(1) < 0xdc00 ? 3 : 2;
      if (tokenEnds(input.peek(size), inJson) || isJsonDelimiter(input.peek(1))) {
        input.acceptToken(Character, size);
        return;
      }
    }

    const length = Math.max(1, rawLength(input, inJson));
    const raw = text(input, length);

    // A key without quotes, as in `{ Mercury: 0.24 }`.
    if (inMap && length > 1 && raw.endsWith(":")) return input.acceptToken(Word, length - 1);

    // `;:` ends one definition and starts the next, so it is read as `;` and
    // then `:`.
    if (raw == ";:") return input.acceptToken(defEnd, 1);

    if (raw == "\\" || raw == "--") return readComment(input, stack, length, raw == "\\" && hasDashes(input, length));
    if (raw == "SED:") return readComment(input, stack, length, true);
    if (raw == "(*") return input.acceptToken(BlockComment, blockCommentEnd(input));

    // `G:if` and `G:(` are the same words as `if` and `(`.
    const bare = raw.startsWith("G:") ? raw.slice(2) : raw;
    const keyword = Object.prototype.hasOwnProperty.call(keywords, bare) ? keywords[bare] : -1;
    if (keyword >= 0) return input.acceptToken(keyword, length);

    if (ch == Ch.Slash && length > 1) {
      const end = regexEnd(input, inJson);
      if (end > 0) return input.acceptToken(Regex, end);
    }
    if (numberPattern.test(raw)) return input.acceptToken(Number, length);

    const qualified = qualifiedPattern.exec(raw);
    if (qualified) return input.acceptToken(Namespace, qualified[0].length);

    input.acceptToken(Word, length);
  },
  { contextual: true },
);

// A stack effect comment shows what the word takes and leaves, as in
// `\ a b -- c`.
function hasDashes(input: InputStream, from: number) {
  const end = lineEnd(input, from);
  for (let i = from; i < end - 1; i++) {
    if (input.peek(i) == 45 && input.peek(i + 1) == 45) return true;
  }
  return false;
}
