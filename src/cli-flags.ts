/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The rules that tell what a kubectl or helm call does list what is known to be
// harmless, never what is harmful: both have flags that read or write a local
// file, fetch a URL or talk to another server, get new ones with each version,
// and accept more than one spelling of them.

export interface CliRules {
  /** Commands, of one or two words. */
  commands: ReadonlySet<string>;
  /** Long flags, with or without a value; `--output` is checked by its value too. */
  longFlags: ReadonlySet<string>;
  /** Short flags without a value. */
  shortSwitches: ReadonlySet<string>;
  /** Short flags with a value, which may follow in the same argument (`-nkube-system`). */
  shortValueFlags: ReadonlySet<string>;
  /** The values of `-o` that print the output and read no file. */
  output: RegExp;
}

/** The values of `-o` of kubectl that read no file, unlike `jsonpath-file=` and the like. */
export const KUBECTL_OUTPUT =
  /^(json|yaml|wide|name|plaintext|plaintext-openapiv2|(jsonpath|jsonpath-as-json|custom-columns|go-template)=.*)$/;

/** The values of `-o` of helm. */
export const HELM_OUTPUT = /^(json|yaml|table)$/;

/** Whether the argument at `index`, which starts with a dash, is a flag of the rules. */
function isListedFlag(rules: CliRules, args: readonly string[], index: number): boolean {
  const arg = args[index];
  const isOutput = (value: string | undefined) => value !== undefined && rules.output.test(value);
  if (arg.startsWith("--")) {
    const separator = arg.indexOf("=");
    const name = separator < 0 ? arg : arg.slice(0, separator);
    if (!rules.longFlags.has(name)) return false;
    if (name !== "--output") return true;
    return isOutput(separator < 0 ? args[index + 1] : arg.slice(separator + 1));
  }
  if (rules.shortSwitches.has(arg)) return true;
  const name = arg.slice(0, 2);
  if (!rules.shortValueFlags.has(name)) return false;
  if (name !== "-o") return true;
  return isOutput(arg.length === 2 ? args[index + 1] : arg.slice(2).replace(/^=/, ""));
}

/**
 * Whether a call has a command of the rules and no flag that they do not list.
 * The command has to come first. Every argument with a dash is taken for a
 * flag, also where the binary would take it for a value, which can only make a
 * listed call an unlisted one.
 */
export function isListedCall(rules: CliRules, args: readonly string[]): boolean {
  if (!rules.commands.has(args[0]) && !rules.commands.has(`${args[0]} ${args[1]}`)) return false;
  return args.every((arg, index) => !arg.startsWith("-") || isListedFlag(rules, args, index));
}
