/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { z } from "zod";
import { DEFAULT_LIST_LIMIT, selectFields, stripManagedFields, toYaml } from "./format.js";
import { describeSecret, isSecretKind, summarizeSecret } from "./secrets.js";

import type { KubeRequests } from "./kube-client.js";

export const resourcesSchema = {
  apiVersion: z.string().describe('API group and version, e.g. "v1" or "apps/v1".'),
  kind: z.string().describe('Resource kind, e.g. "Pod" or "Deployment".'),
  namespace: z.string().optional().describe("Namespace to scope the query. Omit for cluster-scoped or all namespaces."),
  name: z.string().optional().describe("Name of a single resource to get. Omit to list."),
  labelSelector: z.string().optional().describe('Label selector for list queries, e.g. "app=nginx".'),
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(`Maximum number of items to return when listing (default ${DEFAULT_LIST_LIMIT}).`),
  fields: z
    .array(z.string())
    .optional()
    .describe(
      "JSONPath-subset selectors to project each object down to, e.g. " +
        '["metadata.name", "spec.containers[*].image", "status.*", "status.conditions[0].type", ' +
        "\"metadata.labels['app.kubernetes.io/name']\", \"status.conditions[?(@.type=='Ready')].status\"]. Supports " +
        "dot keys, .* and [*] wildcards for the keys of an object and the elements of an array, numeric and negative " +
        "indexes, bracketed quoted keys, and filters [?(@.key OP value)] with ==, !=, <, <=, >, >= or [?(@.key)] for " +
        "presence.",
    ),
  includeManagedFields: z
    .boolean()
    .optional()
    .describe("Include metadata.managedFields in the output (default false; they are noisy and rarely useful)."),
};

// Without the values, a model could take the manifest for a complete one and replace the Secret with it.
const ONE_SECRET_NOTE =
  "# The values are left out, and keys has the names of their keys. freelens_secret_values reads a value. " +
  "Change the Secret with freelens_patch_resource, as an update needs every value.";
const SECRET_LIST_NOTE =
  "# Only the metadata.name, metadata.namespace, type and keys of a Secret are listed; get it by name for its other metadata.";

const resourcesInput = z.object(resourcesSchema);
export type ResourcesInput = z.infer<typeof resourcesInput>;

/** The slice of the Kubernetes client the resources tool needs. */
export type ResourcesClient = Pick<KubeRequests, "list" | "read">;

/**
 * List or get Kubernetes resources of any kind. Returns YAML with
 * `metadata.managedFields` stripped; lists are truncated to `limit`. A Secret
 * has the names of its keys in place of its values, which only
 * `freelens_secret_values` gives away.
 */
export async function runResources(client: ResourcesClient, input: ResourcesInput): Promise<string> {
  const { apiVersion, kind, namespace, name, labelSelector, fields, includeManagedFields } = input;
  const limit = input.limit ?? DEFAULT_LIST_LIMIT;

  // Project a single object: strip managedFields unless opted in, then apply field selection.
  const project = <T>(object: T): unknown => {
    const stripped = includeManagedFields ? object : stripManagedFields(object);
    return fields && fields.length > 0 ? selectFields(stripped, fields) : stripped;
  };

  if (name) {
    const resource = await client.read({ apiVersion, kind, namespace, name });
    if (isSecretKind(kind)) return [toYaml(project(describeSecret(resource))), ONE_SECRET_NOTE].join("\n");
    return toYaml(project(resource));
  }

  // Request one extra item so we can tell whether more exist.
  const list = await client.list({ apiVersion, kind, namespace, labelSelector, limit: limit + 1 });

  const items = Array.isArray(list.items) ? list.items : [];
  const truncated = items.length > limit;
  const page = truncated ? items.slice(0, limit) : items;
  const isSecretList = isSecretKind(kind);
  const yaml = toYaml({ items: page.map((item) => project(isSecretList ? summarizeSecret(item) : item)) });

  if (page.length === 0) {
    return `No ${kind} resources found${namespace ? ` in namespace "${namespace}"` : ""}.`;
  }
  const notes = [
    ...(isSecretList ? [SECRET_LIST_NOTE] : []),
    ...(truncated ? [`# ... list truncated to ${limit} items; more resources exist.`] : []),
  ];
  return [yaml, ...notes].join("\n");
}
