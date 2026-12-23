/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObjectData } from "./kube-client.js";

// The values of Secrets. A read by an agent also sends them to the provider of
// the model and may store them in the transcript, so the extension lets the
// user decide about it: `isSensitiveRead` marks the calls. The tools never hide
// the values of a Secret they read, because a model that updates what it has
// read would write the mask to the cluster. `maskSecretValues` is for what the
// extension shows to the user only.

/** What stands for a value that is not shown. */
const MASK = "********";

/** The annotation in which `kubectl apply` keeps the whole manifest, values included. */
const LAST_APPLIED_ANNOTATION = "kubectl.kubernetes.io/last-applied-configuration";

/** Commands of kubectl that can print a Secret; `describe` prints the token of a service account. */
const KUBECTL_PRINT_COMMANDS = ["get", "describe"];

/** An argument that names Secrets: `secret`, `secrets.v1.`, `pods,secrets`, `secret/web`, or a path of the API. */
const SECRET_ARGUMENT = /(^|[,/])secrets?([.,/?]|$)/i;

/**
 * Whether a kind is Secret. The group does not matter: another one with this
 * kind holds secrets too, and an unusual spelling of `v1` does not get past.
 */
export function isSecretKind(kind: unknown): boolean {
  return kind === "Secret";
}

function isSecretKubectlCall(args: unknown): boolean {
  if (!Array.isArray(args)) return false;
  const words = args.map(String);
  // Flags can come before the command, and which of them take a value is not known here.
  const candidates = words[0]?.startsWith("-") ? words : words.slice(0, 1);
  return (
    candidates.some((word) => KUBECTL_PRINT_COMMANDS.includes(word)) && words.some((word) => SECRET_ARGUMENT.test(word))
  );
}

/**
 * Whether a call reads the values of a Secret, by the name of the tool and its
 * input: `freelens_resources` for one Secret, and `kubectl get` or `kubectl
 * describe` with an argument that names Secrets, whatever it prints of them.
 *
 * It marks the obvious reads, and does not protect Secrets. The same values can
 * come out of other calls, such as `helm get values`, `kubectl exec`, a change
 * with `-o yaml` or the log of a pod.
 */
export function isSensitiveRead(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName === "freelens_resources") return isSecretKind(input.kind) && Boolean(input.name);
  if (toolName === "freelens_kubectl") return isSecretKubectlCall(input.args);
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
 * `data` and `stringData`, and for the manifest that `kubectl apply` keeps in
 * an annotation. Only for the presentation to the user: a masked Secret given
 * to the model can end up in the cluster.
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
  if (isRecord(metadata) && isRecord(metadata.annotations) && metadata.annotations[LAST_APPLIED_ANNOTATION]) {
    masked.metadata = { ...metadata, annotations: { ...metadata.annotations, [LAST_APPLIED_ANNOTATION]: MASK } };
  }
  return masked as T;
}
