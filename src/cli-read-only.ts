/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type CliRules, HELM_OUTPUT, isListedCall, KUBECTL_OUTPUT } from "./cli-flags.js";

// Tells the kubectl and helm calls that only read the cluster from all others,
// so that the modes that accept reads can run them without an approval. It is
// an allowlist of commands and of flags: a call with anything it does not know
// is not a read, and the user is asked or the call is refused. A flag matters
// as much as the command: `kubectl get` alone can read a local file (`-f`,
// `-o jsonpath-file=`), GET any path of the API server, a service proxy
// included (`--raw`), or send the user's credentials elsewhere (`--server`).

const KUBECTL_RULES: CliRules = {
  commands: new Set([
    "api-resources",
    "api-versions",
    "auth can-i",
    "auth whoami",
    "describe",
    "events",
    "explain",
    "get",
    "logs",
    "rollout history",
    "rollout status",
    "top node",
    "top nodes",
    "top pod",
    "top pods",
    "version",
  ]),
  longFlags: new Set([
    "--all-containers",
    "--all-namespaces",
    "--api-group",
    "--api-version",
    "--chunk-size",
    "--client",
    "--container",
    "--containers",
    "--field-selector",
    "--for",
    "--ignore-not-found",
    "--label-columns",
    "--limit-bytes",
    "--list",
    "--max-log-requests",
    "--namespace",
    "--namespaced",
    "--no-headers",
    "--output",
    "--prefix",
    "--previous",
    "--recursive",
    "--request-timeout",
    "--revision",
    "--selector",
    "--show-events",
    "--show-kind",
    "--show-labels",
    "--show-managed-fields",
    "--since",
    "--since-time",
    "--sort-by",
    "--subresource",
    "--sum",
    "--tail",
    "--timeout",
    "--timestamps",
    "--types",
    "--verbs",
  ]),
  shortSwitches: new Set(["-A", "-p"]),
  shortValueFlags: new Set(["-L", "-c", "-l", "-n", "-o"]),
  output: KUBECTL_OUTPUT,
};

const HELM_RULES: CliRules = {
  commands: new Set([
    "get all",
    "get hooks",
    "get manifest",
    "get metadata",
    "get notes",
    "get values",
    "history",
    "list",
    "ls",
    "status",
    "version",
  ]),
  longFlags: new Set([
    "--all",
    "--all-namespaces",
    "--date",
    "--deployed",
    "--failed",
    "--filter",
    "--max",
    "--namespace",
    "--no-headers",
    "--offset",
    "--output",
    "--pending",
    "--reverse",
    "--revision",
    "--selector",
    "--short",
    "--superseded",
    "--time-format",
    "--uninstalled",
    "--uninstalling",
  ]),
  shortSwitches: new Set(["-A", "-a", "-d", "-q", "-r"]),
  shortValueFlags: new Set(["-l", "-m", "-n", "-o"]),
  output: HELM_OUTPUT,
};

const RULES: Record<string, CliRules> = {
  freelens_kubectl: KUBECTL_RULES,
  freelens_helm: HELM_RULES,
};

/**
 * Whether a `freelens_kubectl` or `freelens_helm` call only reads. A call that
 * {@link isListedCall} does not recognize is not a read.
 */
export function isReadOnlyCliCall(toolName: string, input: Record<string, unknown>): boolean {
  const rules = Object.hasOwn(RULES, toolName) ? RULES[toolName] : undefined;
  const args = input.args;
  if (!rules || !Array.isArray(args) || !args.every((arg): arg is string => typeof arg === "string")) return false;
  return isListedCall(rules, args);
}
