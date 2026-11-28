// These tests put the cursor at the `|` in each piece of code and ask the
// completion sources what they would offer there.

import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { CompletionContext } from "@codemirror/autocomplete";
import type { CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { eighth, builtinCompletionSource, localCompletionSource } from "../dist/index.js";

function stateFor(code: string) {
  const pos = code.indexOf("|");
  const doc = code.slice(0, pos) + code.slice(pos + 1);
  const created = EditorState.create({ doc, extensions: [eighth()] });
  // EditorState.create only parses for a short time, so finish the parse. The
  // empty transaction hands the finished tree to the state.
  ensureSyntaxTree(created, doc.length, 5000);
  return { state: created.update({}).state, pos };
}

function run(source: CompletionSource, code: string, explicit = false) {
  const { state, pos } = stateFor(code);
  return source(new CompletionContext(state, pos, explicit)) as CompletionResult | null;
}

function labels(source: CompletionSource, code: string, explicit = false) {
  const result = run(source, code, explicit);
  return result ? result.options.map((o) => o.label) : null;
}

const local = (code: string, explicit = false) => labels(localCompletionSource, code, explicit)?.sort() ?? null;
const builtin = (code: string, explicit = false) => labels(builtinCompletionSource, code, explicit);

describe("words in a namespace", () => {
  test("offers the array words after a:", () => {
    const result = run(builtinCompletionSource, "[1, 2] a:m|");
    const names = result!.options.map((o) => o.label);
    expect(result!.from).toBe(7);
    expect(names).toContain("a:map");
    expect(names).toContain("a:len");
    expect(names).not.toContain("s:len");
    expect(names).not.toContain("swap");
  });

  test("offers the string, number and map words", () => {
    expect(builtin('"x" s:|')).toContain("s:len");
    expect(builtin("1 n:|")).toContain("n:+");
    expect(builtin("m:|")).toContain("m:@");
    expect(builtin("d:|")).toContain("d:+msec");
  });

  test("shows each word's stack effect", () => {
    const result = run(builtinCompletionSource, "a:ma|");
    const map = result!.options.find((o) => o.label == "a:map");
    expect(map!.detail).toBe("a w -- a'");
  });

  test("says which library a word needs", () => {
    const result = run(builtinCompletionSource, "set:|");
    const add = result!.options.find((o) => o.label == "set:add");
    expect(add!.detail).toContain("needs types/set");
  });

  test("offers the snippets for the namespace", () => {
    const result = run(builtinCompletionSource, "a:ea|");
    const each = result!.options.filter((o) => o.label == "a:each");
    expect(each.map((o) => o.detail)).toContain("( ) a:each");
  });

  test("offers words after a tick", () => {
    expect(builtin("' n:c|")).toContain("n:cmp");
  });

  test("offers words inside an array, after a comma", () => {
    const result = run(builtinCompletionSource, "[1,a:l|]");
    expect(result!.from).toBe(3);
    expect(result!.options.map((o) => o.label)).toContain("a:len");
  });
});

describe("words outside a namespace", () => {
  test("offers the global words, the namespaces and the snippets", () => {
    const names = builtin("1 2 sw|");
    expect(names).toContain("swap");
    expect(names).toContain("dup");
    expect(names).toContain("a:");
    expect(names).toContain("s:");
    expect(names).toContain("if");
    expect(names).not.toContain("a:map");
  });

  test("offers snippets for definitions, conditionals and loops", () => {
    const result = run(builtinCompletionSource, "re|");
    const details = result!.options.filter((o) => o.type == "keyword" && o.detail).map((o) => `${o.label} ${o.detail}`);
    expect(details).toContain(": word definition");
    expect(details).toContain("if if else then");
    expect(details).toContain("repeat repeat while");
    expect(details).toContain("loop ( ) low high loop");
  });

  test("offers nothing inside strings, comments and stack effects", () => {
    expect(builtin('"sw|"')).toBeNull();
    expect(builtin("\\ sw|")).toBeNull();
    expect(builtin("-- sw|")).toBeNull();
    expect(builtin(": f \\ n -- sw|\n;")).toBeNull();
    expect(builtin("(* sw| *)")).toBeNull();
    expect(builtin("/sw|/")).toBeNull();
  });

  test("offers nothing while a new name is typed", () => {
    expect(builtin(": sq|")).toBeNull();
    expect(builtin("var cou|")).toBeNull();
    expect(builtin("1 constant ma|")).toBeNull();
    expect(builtin("needs exer|")).toBeNull();
  });

  test("offers nothing for a number or an empty word unless asked", () => {
    expect(builtin("1|")).toBeNull();
    expect(builtin("dup |")).toBeNull();
    expect(builtin("dup |", true)).toContain("swap");
  });
});

describe("words defined in the file", () => {
  test("offers words defined earlier, with their stack effects", () => {
    const code = ": square \\ n -- n\n  dup n:* ;\n: cube \\ n -- n\n  dup sq| ;";
    expect(local(code)).toEqual(["cube", "square"]);
    const square = run(localCompletionSource, code)!.options.find((o) => o.label == "square");
    expect(square!.detail).toBe("n -- n");
    expect(square!.type).toBe("function");
  });

  test("leaves out words defined after the cursor", () => {
    expect(local(": a 1 ;\nb|\n: later 2 ;")).toEqual(["a"]);
  });

  test("offers the word being defined, which can call itself", () => {
    expect(local(": countdown \\ n --\n  dup if n:1- count| then ;")).toEqual(["countdown"]);
  });

  test("offers variables and constants", () => {
    const code = "var total\n[0, 1] constant start\n-1 var, counter\nt|";
    expect(local(code)).toEqual(["counter", "start", "total"]);
    const types = Object.fromEntries(run(localCompletionSource, code)!.options.map((o) => [o.label, o.type]));
    expect(types).toEqual({ total: "variable", start: "constant", counter: "variable" });
  });

  test("offers words with a namespace in their name", () => {
    expect(local(": m:incr \\ m x -- m\n  1 ;\nm:|")).toEqual(["m:incr"]);
  });

  test("offers nothing inside strings or comments", () => {
    expect(local(': a 1 ;\n"a|"')).toBeNull();
    expect(local(": a 1 ;\n\\ a|")).toBeNull();
  });
});
