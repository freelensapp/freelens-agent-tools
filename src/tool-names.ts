/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** The tools that only read, and give no value of a Secret away. */
export const READ_ONLY_TOOL_NAMES = [
  "freelens_resources",
  "freelens_pod_logs",
  "freelens_warning_events",
  "freelens_cluster_version",
  "freelens_app_info",
] as const;

/**
 * The tools that read the values of Secrets. They are apart from the other
 * reads, so that an extension that allows those does not allow these.
 */
export const SENSITIVE_TOOL_NAMES = ["freelens_secret_values"] as const;

/** The tools that can change the cluster. A `freelens_kubectl` or `freelens_helm` call can also be a read. */
export const MUTATING_TOOL_NAMES = [
  "freelens_create_resource",
  "freelens_update_resource",
  "freelens_patch_resource",
  "freelens_delete_resource",
  "freelens_delete_pod",
  "freelens_rollout_restart",
  "freelens_kubectl",
  "freelens_helm",
] as const;

/** Whether a tool is one of the library, by its name without the prefix that an SDK may add. */
export function isKnownToolName(name: string): boolean {
  return (
    (READ_ONLY_TOOL_NAMES as readonly string[]).includes(name) ||
    (SENSITIVE_TOOL_NAMES as readonly string[]).includes(name) ||
    (MUTATING_TOOL_NAMES as readonly string[]).includes(name)
  );
}

/** Whether a tool can change the cluster, by its name without the prefix that an SDK may add. */
export function isMutatingToolName(name: string): boolean {
  return (MUTATING_TOOL_NAMES as readonly string[]).includes(name);
}

/** The descriptions of the tools for the model, by the name of the tool. */
export const TOOL_DESCRIPTIONS: Record<string, string> = {
  freelens_resources:
    "List or get Kubernetes resources of any kind (built-in or CRD). Returns YAML with managedFields stripped. " +
    "Of a Secret it returns the keys, never the values, which freelens_secret_values reads.",
  freelens_pod_logs:
    "Fetch a snapshot of a pod's logs, optionally filtered by a regex. Of a log over 50 KB only the end is returned.",
  freelens_warning_events:
    "List Warning-type events across the cluster or a namespace, with the time each was last seen, most recent first.",
  freelens_cluster_version: "Report the Kubernetes API server version (gitVersion, major/minor, platform, buildDate).",
  freelens_app_info:
    "Describe the Freelens application this chat runs in: its version, the operating system, the names of the " +
    "enabled extensions, how it lists this cluster, and the namespaces the user has selected in its namespace filter. " +
    "Use it for a question about Freelens or its extensions, for a bug report, and when the user refers to what they " +
    "are looking at or to the selected namespaces.",
  freelens_secret_values:
    "Read the values of the given keys of one Secret, decoded from base64. Requires user approval, and the values stay " +
    "in this conversation, so use it only when the task needs a value; freelens_resources tells which keys there are.",
  freelens_create_resource: "Create a Kubernetes resource from a full manifest. Requires user approval.",
  freelens_update_resource:
    "Replace a Kubernetes resource with a full manifest. Requires user approval. To change a Secret, use " +
    "freelens_patch_resource, which keeps the values you do not have.",
  freelens_patch_resource:
    'Patch a Kubernetes resource (JSON merge patch), or a subresource like "scale" with a strategic-merge ' +
    "patch to scale a workload via { spec: { replicas: N } }. Requires user approval.",
  freelens_delete_resource:
    "Delete a Kubernetes resource (normal, force, or finalizer-clearing). Requires user approval.",
  freelens_delete_pod:
    "Evict or delete a pod (evict, force_delete, or delete_with_finalizers). Requires user approval.",
  freelens_rollout_restart:
    "Trigger a rolling restart of a Deployment, DaemonSet, or StatefulSet. Requires user approval.",
  freelens_kubectl:
    "Run kubectl against this cluster (argv array, no shell) as a fallback for actions the dedicated freelens_ " +
    "tools do not cover. Prefer the dedicated tools; anything but a plain read requires user approval.",
  freelens_helm:
    "Run helm against this cluster (argv array, no shell) as a fallback for actions the dedicated freelens_ " +
    "tools do not cover. Prefer the dedicated tools; anything but a plain read requires user approval.",
};
