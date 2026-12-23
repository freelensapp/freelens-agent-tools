/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type CliRules, HELM_OUTPUT, isListedCall, KUBECTL_OUTPUT } from "./cli-flags.js";
import { isReadOnlyCliCall } from "./cli-read-only.js";

// Tells the calls that need an approval even where other changes do not: the
// ones that delete, or that cannot be told from one that does. For kubectl and
// helm it is a list of the commands and the flags that are not destructive, not
// of the ones that are: a command can run anything in a container (`exec`), or
// be a plugin, so an unknown one has to count as destructive.
//
// A flag that names a local file or a URL is left out on purpose. The model has
// no other way to the files of the user, and `--from-file` with `--dry-run -o
// yaml` prints one, `--profile-output` overwrites one, and a URL can carry data
// away. `kubectl apply` is not listed, as it does nothing without `-f` or `-k`.

const KUBECTL_CHANGES: CliRules = {
  commands: new Set([
    "annotate",
    "autoscale",
    "cordon",
    // By their kinds, as `create token` prints a credential, and an unknown word can be a plugin.
    "create clusterrole",
    "create clusterrolebinding",
    "create cm",
    "create configmap",
    "create cronjob",
    "create deployment",
    "create ingress",
    "create job",
    "create namespace",
    "create ns",
    "create pdb",
    "create poddisruptionbudget",
    "create priorityclass",
    "create quota",
    "create role",
    "create rolebinding",
    "create secret",
    "create service",
    "create serviceaccount",
    "expose",
    "label",
    "patch",
    "rollout pause",
    "rollout restart",
    "rollout resume",
    "rollout undo",
    "scale",
    "set env",
    "set image",
    "set resources",
    "set selector",
    "set serviceaccount",
    "set subject",
    "uncordon",
  ]),
  longFlags: new Set([
    // Of most commands
    "--all",
    "--all-namespaces",
    "--dry-run",
    "--field-manager",
    "--field-selector",
    "--list",
    "--namespace",
    "--output",
    "--overwrite",
    "--request-timeout",
    "--resource-version",
    "--save-config",
    "--selector",
    "--show-managed-fields",
    "--timeout",
    "--validate",
    // autoscale, scale and rollout
    "--cpu",
    "--cpu-percent",
    "--current-replicas",
    "--max",
    "--memory",
    "--min",
    "--name",
    "--replicas",
    "--to-revision",
    // patch
    "--patch",
    "--subresource",
    "--type",
    // set; without `--resolve`, which prints the values of Secrets
    "--containers",
    "--env",
    "--from",
    "--group",
    "--keys",
    "--limits",
    "--prefix",
    "--requests",
    "--serviceaccount",
    // expose and create service
    "--cluster-ip",
    "--clusterip",
    "--external-ip",
    "--external-name",
    "--labels",
    "--load-balancer-ip",
    "--node-port",
    "--port",
    "--protocol",
    "--session-affinity",
    "--target-port",
    "--tcp",
    // create
    "--annotation",
    "--append-hash",
    "--class",
    "--clusterrole",
    "--default-backend",
    "--description",
    "--from-literal",
    "--global-default",
    "--hard",
    "--image",
    "--max-unavailable",
    "--min-available",
    "--preemption-policy",
    "--resource",
    "--resource-name",
    "--restart",
    "--role",
    "--rule",
    "--schedule",
    "--scopes",
    "--value",
    "--verb",
  ]),
  shortSwitches: new Set(["-A"]),
  shortValueFlags: new Set(["-c", "-e", "-l", "-n", "-o", "-p", "-r"]),
  output: KUBECTL_OUTPUT,
};

const HELM_CHANGES: CliRules = {
  commands: new Set(["install", "rollback", "test", "upgrade"]),
  // Without `--name-template`, whose templates can read the environment of Freelens.
  longFlags: new Set([
    "--atomic",
    "--cleanup-on-fail",
    "--create-namespace",
    "--description",
    "--devel",
    "--disable-openapi-validation",
    "--dry-run",
    "--generate-name",
    "--hide-notes",
    "--hide-secret",
    "--history-max",
    "--install",
    "--labels",
    "--logs",
    "--namespace",
    "--no-hooks",
    "--output",
    "--render-subchart-notes",
    "--reset-then-reuse-values",
    "--reset-values",
    "--reuse-values",
    "--rollback-on-failure",
    "--set",
    "--set-json",
    "--set-literal",
    "--set-string",
    "--skip-crds",
    "--skip-schema-validation",
    "--timeout",
    "--version",
    "--wait",
    "--wait-for-jobs",
  ]),
  shortSwitches: new Set(["-g", "-i"]),
  shortValueFlags: new Set(["-l", "-n", "-o"]),
  output: HELM_OUTPUT,
};

/** A chart given as a path, an archive or a URL, and not as `<repository>/<chart>`. */
const CHART_LOCATION = /^[./~\\]|^[a-z]:|:\/\/|\\|\.tgz$/i;

/** Whether a kubectl or helm call is one of the changes that are known not to be destructive. */
function isListedChange(toolName: string, args: readonly string[]): boolean {
  if (toolName === "freelens_kubectl") return isListedCall(KUBECTL_CHANGES, args);
  return isListedCall(HELM_CHANGES, args) && !args.some((arg) => CHART_LOCATION.test(arg));
}

/** The tools that write one resource from a manifest or a patch, which an approval can show in full. */
const EDIT_TOOL_NAMES = new Set(["freelens_create_resource", "freelens_update_resource", "freelens_patch_resource"]);

/** Whether a call is an edit, which a mode that accepts edits can run without asking. */
export function isEditCall(toolName: string): boolean {
  return EDIT_TOOL_NAMES.has(toolName);
}

/** Whether a call of a mutating tool is destructive, so that it needs an approval even where other changes do not. */
export function isDestructiveCall(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName === "freelens_delete_resource") return true;
  // An eviction respects the disruption budgets, and the pod's owner replaces it.
  if (toolName === "freelens_delete_pod") return input.mode !== "evict";

  if (toolName !== "freelens_kubectl" && toolName !== "freelens_helm") return false;
  if (isReadOnlyCliCall(toolName, input)) return false;
  const args = input.args;
  if (!Array.isArray(args) || !args.every((arg): arg is string => typeof arg === "string")) return true;
  return !isListedChange(toolName, args);
}
