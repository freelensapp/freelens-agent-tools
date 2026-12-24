/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { parse } from "yaml";
import { type CliRules, isListedCall } from "./cli-flags.js";
import { SENSITIVE_TOOL_NAMES } from "./tool-names.js";

import type { KubeObjectData } from "./kube-client.js";

// The values of Secrets. What an agent reads goes to the provider of the model
// and may be stored in the transcript, so no tool gives a value away but
// `freelens_secret_values`, for which the extension asks the user, and
// `kubectl` and `helm`. `isSensitiveRead` marks the obvious reads of `kubectl`,
// and none of `helm`.
//
// A model gets the names of the keys and never a mask: it would write the mask
// to the cluster when it updates what it has read. The `mask...` functions are
// for what the extension shows to the user only.

/** What stands for a value that is not shown. */
const MASK = "********";

/**
 * An annotation that holds a value of the Secret: the whole manifest that a tool
 * applied, such as `kubectl.kubernetes.io/last-applied-configuration` of `kubectl
 * apply` or `objectset.rio.cattle.io/applied` of Rancher and k3s, or the token of
 * a service account, which OpenShift copies to the Secret with its pull secret.
 */
const VALUE_ANNOTATION = /last-applied|\/applied$|^openshift\.io\/token-secret\.value$/;

/** An argument that names Secrets: `secret`, `secrets.v1.`, `pods,secrets`, `secret/web`, or a path of the API. */
const SECRET_ARGUMENT = /(^|[,/])secrets?([.,/?]|$)/i;

/**
 * The calls of `kubectl get` that print a table or names, which hold no value
 * of a Secret: its name, its type and the number of its keys. An allowlist, as
 * there are many ways to print the rest.
 */
const TABLE_RULES: CliRules = {
  commands: new Set(["get"]),
  longFlags: new Set([
    "--all-namespaces",
    "--field-selector",
    "--ignore-not-found",
    "--namespace",
    "--no-headers",
    "--output",
    "--selector",
    "--show-kind",
    "--show-labels",
  ]),
  shortSwitches: new Set(["-A"]),
  shortValueFlags: new Set(["-l", "-n", "-o"]),
  output: /^(name|wide)$/,
};

/**
 * A flag that makes a command print the resource it works on. `-o` can follow
 * switches in one argument (`-Aoyaml`), and a high `-v` logs the answers of the
 * API server.
 */
const PRINT_FLAG = /^(-[ARw]*[ov]|--output|--template|--v(=|$))/;

/**
 * Whether a kind is Secret. The group does not matter: another one with this
 * kind holds secrets too, and an unusual spelling of `v1` does not get past.
 */
export function isSecretKind(kind: unknown): boolean {
  return kind === "Secret";
}

function isSensitiveKubectlCall(args: unknown): boolean {
  if (!Array.isArray(args)) return false;
  const words = args.map(String);
  if (!words.some((word) => SECRET_ARGUMENT.test(word)) || isListedCall(TABLE_RULES, words)) return false;
  // Flags can come before the command, and which of them take a value is not known here.
  const candidates = words[0]?.startsWith("-") ? words : words.slice(0, 1);
  // `describe` prints the token of a service account.
  if (candidates.some((word) => word === "get" || word === "describe")) return true;
  return words.some((word) => PRINT_FLAG.test(word) || word === "view-last-applied");
}

/**
 * Whether a call reads the values of a Secret, by the name of the tool and its
 * input: `freelens_secret_values`, and a call of `kubectl` with an argument that
 * names Secrets, unless it is known to print none of their values. A call that
 * changes a Secret and prints it, as with `-o yaml`, counts too.
 *
 * It marks the obvious reads, and does not protect Secrets. The same values can
 * come out of other calls, such as `helm get values`, `kubectl exec` or the log
 * of a pod.
 */
export function isSensitiveRead(toolName: string, input: Record<string, unknown>): boolean {
  if ((SENSITIVE_TOOL_NAMES as readonly string[]).includes(toolName)) return true;
  if (toolName === "freelens_kubectl") return isSensitiveKubectlCall(input.args);
  return false;
}

/** A Secret in a list: what identifies it, its type and the keys of its data, without a value. */
export function summarizeSecret(secret: KubeObjectData): Record<string, unknown> {
  const { metadata, type, data } = secret;
  return {
    metadata: { name: metadata?.name, namespace: metadata?.namespace },
    type,
    keys: Object.keys(data ?? {}),
  };
}

/**
 * One Secret as the model gets it, with the names of the keys in place of the
 * values. Only the fields known to hold no value are kept, as a resource of
 * another group with the kind Secret can hold them elsewhere, and of the
 * annotations all but those known to hold one.
 */
export function describeSecret(secret: KubeObjectData): Record<string, unknown> {
  const { apiVersion, kind, metadata, type, immutable, data } = secret;
  const annotations =
    isRecord(metadata) && isRecord(metadata.annotations)
      ? Object.fromEntries(Object.entries(metadata.annotations).filter(([name]) => !VALUE_ANNOTATION.test(name)))
      : undefined;
  return {
    apiVersion,
    kind,
    metadata: annotations ? { ...metadata, annotations } : metadata,
    type,
    ...(immutable === undefined ? {} : { immutable }),
    keys: isRecord(data) ? Object.keys(data) : [],
  };
}

/** Throw when a manifest that is to replace a Secret leaves out a key that the Secret has. */
export function assertKeepsSecretKeys(manifest: KubeObjectData, current: KubeObjectData): void {
  const kept = [manifest.data, manifest.stringData].flatMap((values) => (isRecord(values) ? Object.keys(values) : []));
  const lost = Object.keys(isRecord(current.data) ? current.data : {}).filter((key) => !kept.includes(key));
  if (lost.length === 0) return;
  throw new Error(
    `The manifest leaves out keys that the Secret has, and an update would delete them: ${lost.join(", ")}. ` +
      "Use freelens_patch_resource, which changes only the keys it names; null removes one.",
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** The keys with a mask for each value. A `null` stays: in a patch it removes the key. */
function maskValues(values: unknown): unknown {
  if (values === null || values === undefined) return values;
  if (!isRecord(values)) return MASK;
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === null ? null : MASK]));
}

/**
 * A copy of a Secret, or of a patch of one, with a mask for every value of
 * `data` and `stringData`, and for the annotations that hold values. Only for
 * the presentation to the user: a masked Secret given to the model can end up in
 * the cluster.
 *
 * It does not check the kind, which a patch does not have: the caller passes
 * only what belongs to a Secret.
 */
export function maskSecretValues<T extends object>(secret: T): T {
  const masked = { ...secret } as Record<string, unknown>;
  for (const field of ["data", "stringData"]) {
    if (field in masked) masked[field] = maskValues(masked[field]);
  }
  const { metadata } = masked;
  if (isRecord(metadata) && isRecord(metadata.annotations)) {
    const annotations = Object.entries(metadata.annotations).map(([name, value]) => [
      name,
      value !== null && VALUE_ANNOTATION.test(name) ? MASK : value,
    ]);
    masked.metadata = { ...metadata, annotations: Object.fromEntries(annotations) };
  }
  return masked as T;
}

/** Flags of `kubectl create secret` whose value is `<key>=<value>` or a password. */
const VALUE_FLAGS = new Set(["--from-literal", "--docker-password"]);

const PATCH_FLAGS = new Set(["-p", "--patch"]);

function maskPatch(patch: string): string {
  let value: unknown;
  try {
    value = parse(patch);
  } catch {
    return MASK;
  }
  if (isRecord(value)) return JSON.stringify(maskSecretValues(value));
  // A JSON patch: a list of operations.
  if (!Array.isArray(value) || !value.every(isRecord)) return MASK;
  return JSON.stringify(value.map((operation) => ("value" in operation ? { ...operation, value: MASK } : operation)));
}

function maskFlagValue(flag: string, value: string): string {
  if (PATCH_FLAGS.has(flag)) return maskPatch(value);
  const separator = flag === "--from-literal" ? value.indexOf("=") : -1;
  return value.slice(0, separator + 1) + MASK;
}

function maskKubectlArgs(args: unknown[]): unknown[] {
  const words = args.map(String);
  if (!words.some((word) => SECRET_ARGUMENT.test(word))) return args;
  // `-p` is a flag of other commands too, without a value.
  const isMasked = (flag: string) => VALUE_FLAGS.has(flag) || (PATCH_FLAGS.has(flag) && words.includes("patch"));
  return words.map((word, index) => {
    if (index > 0 && isMasked(words[index - 1])) return maskFlagValue(words[index - 1], word);
    const long = /^(--[^=]+)=(.*)$/s.exec(word);
    if (long && isMasked(long[1])) return `${long[1]}=${maskFlagValue(long[1], long[2])}`;
    const short = /^(-p)(=?)(.+)$/s.exec(word);
    if (short && isMasked(short[1])) return `${short[1]}${short[2]}${maskFlagValue(short[1], short[3])}`;
    return word;
  });
}

/** A manifest with the values of the Secrets in it masked, also when it is a list of resources. */
function maskManifest(manifest: unknown): unknown {
  if (!isRecord(manifest)) return manifest;
  if (isSecretKind(manifest.kind)) return maskSecretValues(manifest);
  if (Array.isArray(manifest.items)) return { ...manifest, items: manifest.items.map(maskManifest) };
  return manifest;
}

/**
 * The input of a call with a mask for the values of Secrets that the model
 * writes: in the manifest or the patch of a Secret, and in the arguments of
 * `kubectl create secret` and `kubectl patch secret`. Only for the presentation
 * to the user: the tool has to run with the input itself. `describeApproval`
 * describes the masked input as well as the original.
 *
 * As `isSensitiveRead`, it covers the obvious places only.
 */
export function maskSecretInput<T>(toolName: string, input: T): T {
  if (!isRecord(input)) return input;
  const masked: Record<string, unknown> = { ...input };
  if ("manifest" in masked) masked.manifest = maskManifest(masked.manifest);
  if (isSecretKind(masked.kind) && isRecord(masked.patch)) masked.patch = maskSecretValues(masked.patch);
  if (toolName === "freelens_kubectl" && Array.isArray(masked.args)) masked.args = maskKubectlArgs(masked.args);
  return masked as T;
}
