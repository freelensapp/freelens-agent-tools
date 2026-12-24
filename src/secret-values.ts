/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { z } from "zod";
import { LOG_BYTE_CAP, toYaml, truncateBytes } from "./format.js";

import type { KubeRequests } from "./kube-client.js";

export const secretValuesSchema = {
  namespace: z.string().describe("Namespace of the Secret."),
  name: z.string().describe("Name of the Secret."),
  keys: z
    .array(z.string())
    .min(1)
    .describe(
      'The keys of data to read, e.g. ["password"]. Ask only for those you need; freelens_resources lists them.',
    ),
};

const secretValuesInput = z.object(secretValuesSchema);
export type SecretValuesInput = z.infer<typeof secretValuesInput>;

/** The slice of the Kubernetes client the tool needs. */
export type SecretValuesClient = Pick<KubeRequests, "read">;

/** The text of a base64 value, or undefined when it is not one. */
function decodeText(base64: string): string | undefined {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.from(base64, "base64"));
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
}

const quoted = (keys: string[]) => keys.map((key) => `"${key}"`).join(", ");

/**
 * Read the values of the given keys of one Secret, decoded from base64. A value
 * that is not text stays in base64, and a note names its key. This is the only
 * tool besides `kubectl` and `helm` that gives the values of a Secret away.
 */
export async function runSecretValues(client: SecretValuesClient, input: SecretValuesInput): Promise<string> {
  const { namespace, name } = input;
  const secret = await client.read({ apiVersion: "v1", kind: "Secret", namespace, name });
  const data = (secret.data ?? {}) as Record<string, unknown>;
  const keys = [...new Set(input.keys)];
  const found = keys.filter((key) => Object.hasOwn(data, key));
  const missing = keys.filter((key) => !Object.hasOwn(data, key));
  const missingNote = `Secret "${name}" in namespace "${namespace}" has no key ${quoted(missing)}. Its keys: ${
    quoted(Object.keys(data)) || "none"
  }.`;
  if (found.length === 0) throw new Error(missingNote);

  const binary: string[] = [];
  const values = found.map((key) => {
    const base64 = String(data[key] ?? "");
    const text = decodeText(base64);
    if (text === undefined) binary.push(key);
    return [key, text ?? base64];
  });
  const notes = [
    ...(binary.length > 0 ? [`# Not text, so left in base64: ${quoted(binary)}.`] : []),
    ...(missing.length > 0 ? [`# ${missingNote}`] : []),
  ];
  return [truncateBytes(toYaml(Object.fromEntries(values)), LOG_BYTE_CAP), ...notes].join("\n");
}
