/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { type ClusterVersionClient, runClusterVersion } from "./cluster-version.js";
import { type CreateResourceClient, runCreateResource } from "./create-resource.js";
import { type DeletePodClient, deletePodSchema, runDeletePod } from "./delete-pod.js";
import { type DeleteResourceClient, runDeleteResource } from "./delete-resource.js";
import { LOG_BYTE_CAP, selectFields, stripManagedFields, truncateBytes, truncateStartBytes } from "./format.js";
import { KubeRequestError } from "./kube-client.js";
import { type PatchResourceClient, runPatchResource } from "./patch-resource.js";
import { type PodLogsClient, runPodLogs } from "./pod-logs.js";
import { type ResourcesClient, runResources } from "./resources.js";
import { type RolloutRestartClient, rolloutRestartSchema, runRolloutRestart } from "./rollout-restart.js";
import { runSecretValues, type SecretValuesClient } from "./secret-values.js";
import { runUpdateResource, type UpdateResourceClient } from "./update-resource.js";
import { runWarningEvents, type WarningEventsClient } from "./warning-events.js";

const resourcesClient = (client: { read: unknown; list: unknown }): ResourcesClient =>
  client as unknown as ResourcesClient;
const podLogsClient = (podLog: unknown): PodLogsClient => ({ podLog }) as unknown as PodLogsClient;
const warningEventsClient = (list: unknown): WarningEventsClient => ({ list }) as unknown as WarningEventsClient;
const clusterVersionClient = (version: unknown): ClusterVersionClient =>
  ({ version }) as unknown as ClusterVersionClient;
const createResourceClient = (create: unknown): CreateResourceClient => ({ create }) as unknown as CreateResourceClient;
const updateResourceClient = (client: { read: unknown; replace: unknown }): UpdateResourceClient =>
  client as unknown as UpdateResourceClient;
const patchResourceClient = (patch: unknown): PatchResourceClient => ({ patch }) as unknown as PatchResourceClient;
const deleteResourceClient = (client: { delete: unknown; patch: unknown }): DeleteResourceClient =>
  client as unknown as DeleteResourceClient;
const deletePodClient = (client: {
  evictPod: unknown;
  delete: unknown;
  patch: unknown;
  read?: unknown;
}): DeletePodClient => client as unknown as DeletePodClient;
const rolloutRestartClient = (patch: unknown): RolloutRestartClient => ({ patch }) as unknown as RolloutRestartClient;

describe("format", () => {
  it("strips metadata.managedFields from a single resource", () => {
    const stripped = stripManagedFields({
      metadata: { name: "x", managedFields: [{ manager: "kubectl" }] },
    });
    expect(stripped.metadata).not.toHaveProperty("managedFields");
    expect(stripped.metadata.name).toBe("x");
  });

  it("strips managedFields from every item of a list", () => {
    const stripped = stripManagedFields([
      { metadata: { name: "a", managedFields: [1] } },
      { metadata: { name: "b", managedFields: [2] } },
    ]);
    expect(stripped.every((item) => !("managedFields" in item.metadata))).toBe(true);
  });

  it("adds a note when truncating past the byte cap", () => {
    const text = "x".repeat(100);
    const out = truncateBytes(text, 10);
    expect(out).toContain("truncated");
    expect(out.length).toBeGreaterThan(10);
  });

  it("leaves short text untouched", () => {
    expect(truncateBytes("short", 100)).toBe("short");
    expect(truncateStartBytes("short", 5)).toBe("short");
  });

  it("keeps the end when truncating the start, and does not cut a character in half", () => {
    // The euro sign has three bytes, and four bytes from the end are in the middle of it.
    const out = truncateStartBytes("start €end", 4);
    expect(out).toMatch(/^\[output truncated: 12 bytes exceeded the 4-byte cap/);
    expect(out.endsWith("\n\nend")).toBe(true);
    expect(truncateStartBytes("start €end", 6).endsWith("\n\n€end")).toBe(true);
  });
});

describe("selectFields", () => {
  const object = {
    metadata: {
      name: "web",
      namespace: "default",
      labels: { "app.kubernetes.io/name": "nginx" },
    },
    spec: {
      containers: [
        { name: "c1", image: "nginx:1" },
        { name: "c2", image: "nginx:2" },
      ],
    },
    status: { conditions: [{ type: "Initialized" }, { type: "Ready" }] },
  };

  it("selects a dot path and drops siblings", () => {
    expect(selectFields(object, ["metadata.name"])).toEqual({ metadata: { name: "web" } });
  });

  it("merges multiple selectors", () => {
    expect(selectFields(object, ["metadata.name", "metadata.namespace"])).toEqual({
      metadata: { name: "web", namespace: "default" },
    });
  });

  it("supports the [*] array wildcard", () => {
    expect(selectFields(object, ["spec.containers[*].image"])).toEqual({
      spec: { containers: [{ image: "nginx:1" }, { image: "nginx:2" }] },
    });
  });

  it("supports the .* wildcard over the keys of an object", () => {
    expect(selectFields(object, ["metadata.*"])).toEqual({ metadata: object.metadata });
    expect(selectFields(object, ["$.*.labels"])).toEqual({ metadata: { labels: object.metadata.labels } });
    expect(selectFields(object, ["metadata[*]"])).toEqual({ metadata: object.metadata });
    expect(selectFields(object, ["metadata.*.missing", "metadata.name.*"])).toEqual({});
  });

  it("supports the .* wildcard over the elements of an array", () => {
    expect(selectFields(object, ["spec.containers.*.name"])).toEqual({
      spec: { containers: [{ name: "c1" }, { name: "c2" }] },
    });
  });

  it("leaves no null for the array elements that .* passes over", () => {
    const deployment = {
      spec: { initContainers: [{ name: "i1" }], containers: [{ name: "c1" }, { name: "c2", image: "nginx:2" }] },
    };
    expect(selectFields(deployment, ["spec.*[1].name"])).toEqual({ spec: { containers: [{ name: "c2" }] } });
    const out = selectFields(deployment, ["spec.*[*].image"]) as typeof deployment;
    expect(out).toEqual({ spec: { containers: [{ image: "nginx:2" }] } });
    expect(out.spec.containers).toHaveLength(1);
  });

  it("supports numeric and negative indexes", () => {
    expect(selectFields(object, ["spec.containers[0].name"])).toEqual({ spec: { containers: [{ name: "c1" }] } });
    expect(selectFields(object, ["status.conditions[-1].type"])).toEqual({
      status: { conditions: [{ type: "Ready" }] },
    });
  });

  it("supports bracketed quoted keys for dotted labels", () => {
    expect(selectFields(object, ["metadata.labels['app.kubernetes.io/name']"])).toEqual({
      metadata: { labels: { "app.kubernetes.io/name": "nginx" } },
    });
  });

  it("tolerates a leading $. and a {...} wrapper", () => {
    expect(selectFields(object, ["$.metadata.name"])).toEqual({ metadata: { name: "web" } });
    expect(selectFields(object, ["{.metadata.name}"])).toEqual({ metadata: { name: "web" } });
  });

  it("throws a readable error on a malformed selector", () => {
    expect(() => selectFields(object, ["metadata[oops"])).toThrow(/Invalid field selector "metadata\[oops"/);
    expect(() => selectFields(object, ["status.conditions[?(@.type=~'R')]"])).toThrow(/unsupported filter/);
    expect(() => selectFields(object, ["status.conditions[?(@.type==Ready)]"])).toThrow(/invalid filter value/);
  });

  it("supports filters of kubectl's JSONPath", () => {
    const kustomization = {
      metadata: { name: "apps" },
      status: {
        conditions: [
          { type: "Reconciling", status: "False", reason: "Progressing", observedGeneration: 3 },
          { type: "Ready", status: "True", reason: "Succeeded", message: "a]b", observedGeneration: 4 },
        ],
      },
    };
    expect(selectFields(kustomization, ["status.conditions[?(@.type=='Ready')].reason"])).toEqual({
      status: { conditions: [{ reason: "Succeeded" }] },
    });
    expect(selectFields(kustomization, ['status.conditions[?(@.type == "Ready")]'])).toEqual({
      status: { conditions: [kustomization.status.conditions[1]] },
    });
    expect(selectFields(kustomization, ["status.conditions[?(@.message=='a]b')].type"])).toEqual({
      status: { conditions: [{ type: "Ready" }] },
    });
    expect(selectFields(kustomization, ["status.conditions[?(@.type!='Ready')].type"])).toEqual({
      status: { conditions: [{ type: "Reconciling" }] },
    });
    expect(selectFields(kustomization, ["status.conditions[?(@.observedGeneration>=4)].type"])).toEqual({
      status: { conditions: [{ type: "Ready" }] },
    });
    expect(selectFields(kustomization, ["status.conditions[?(@.message)].type"])).toEqual({
      status: { conditions: [{ type: "Ready" }] },
    });
    expect(selectFields(kustomization, ["status.conditions[?(@.type=='Stalled')]"])).toEqual({});
  });

  it("merges selectors on one array element by element", () => {
    expect(selectFields(object, ["status.conditions[-1].type", "status.conditions[0].type"])).toEqual({
      status: { conditions: [{ type: "Initialized" }, { type: "Ready" }] },
    });
    const pod = {
      spec: { containers: [{ name: "c1" }, { name: "c2", ports: [{ containerPort: 80 }] }] },
    };
    expect(selectFields(pod, ["spec.containers[*].ports", "spec.containers[*].name"])).toEqual({
      spec: { containers: [{ name: "c1" }, { name: "c2", ports: [{ containerPort: 80 }] }] },
    });
    const kustomization = {
      status: {
        conditions: [
          { type: "Reconciling", status: "False", reason: "Progressing" },
          { type: "Ready", status: "True", reason: "Succeeded", message: "Applied" },
        ],
      },
    };
    expect(
      selectFields(kustomization, [
        "status.conditions[?(@.type=='Ready')]",
        "status.conditions[*].type",
        "status.conditions[*].status",
      ]),
    ).toEqual({
      status: {
        conditions: [{ type: "Reconciling", status: "False" }, kustomization.status.conditions[1]],
      },
    });
  });
});

describe("runResources", () => {
  it("reads a single named resource as YAML with managedFields stripped", async () => {
    const read = vi.fn(async () => ({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "web", managedFields: [{ manager: "kubelet" }] },
    }));
    const yaml = await runResources(resourcesClient({ read, list: vi.fn() }), {
      apiVersion: "v1",
      kind: "Pod",
      namespace: "default",
      name: "web",
    });
    expect(read).toHaveBeenCalledWith({ apiVersion: "v1", kind: "Pod", namespace: "default", name: "web" });
    expect(yaml).toContain("name: web");
    expect(yaml).not.toContain("managedFields");
  });

  it("truncates lists to the limit and notes more exist", async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ metadata: { name: `p${i}` } }));
    const list = vi.fn(async () => ({ items }));
    const out = await runResources(resourcesClient({ read: vi.fn(), list }), {
      apiVersion: "v1",
      kind: "Pod",
      limit: 2,
    });
    // limit+1 requested to detect overflow
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ apiVersion: "v1", kind: "Pod", limit: 3 }));
    expect(out).toContain("truncated to 2 items");
  });

  it("forwards the namespace and label selector of a list", async () => {
    const list = vi.fn(async () => ({ items: [{ metadata: { name: "web" } }] }));
    await runResources(resourcesClient({ read: vi.fn(), list }), {
      apiVersion: "apps/v1",
      kind: "Deployment",
      namespace: "default",
      labelSelector: "app=web",
    });
    expect(list).toHaveBeenCalledWith({
      apiVersion: "apps/v1",
      kind: "Deployment",
      namespace: "default",
      labelSelector: "app=web",
      limit: 51,
    });
  });

  describe("for Secrets", () => {
    const secret = {
      apiVersion: "v1",
      kind: "Secret",
      metadata: { name: "db", namespace: "web", annotations: { note: "aHVudGVyMg==" } },
      type: "Opaque",
      data: { password: "aHVudGVyMg==" },
    };
    const client = resourcesClient({ read: vi.fn(async () => secret), list: vi.fn(async () => ({ items: [secret] })) });

    it("lists names, types and keys without a value", async () => {
      const out = await runResources(client, { apiVersion: "v1", kind: "Secret" });
      expect(out).toBe(
        "items:\n  - metadata:\n      name: db\n      namespace: web\n    type: Opaque\n    keys:\n      - password\n\n" +
          "# Only the metadata.name, metadata.namespace, type and keys of a Secret are listed; get it by name for its other metadata.",
      );
    });

    it("lists no value for a field selector or with the managed fields either", async () => {
      const out = await runResources(client, {
        apiVersion: "v1",
        kind: "Secret",
        fields: ["metadata.name", "metadata.annotations", "data.*", "keys"],
        includeManagedFields: true,
      });
      expect(out).toContain("- password");
      expect(out).not.toContain("aHVudGVyMg==");
    });

    it("returns one Secret with its keys and metadata, and tells where the values are", async () => {
      const input = { apiVersion: "v1", kind: "Secret", namespace: "web", name: "db" };
      const out = await runResources(client, input);
      expect(out).toContain("note: ");
      expect(out).toContain("keys:\n  - password\n");
      expect(out).toContain("freelens_secret_values");
      expect(out).not.toContain("password: ");
      expect(await runResources(client, { ...input, fields: ["data", "data.password", "*"] })).not.toContain(
        "password: ",
      );
    });
  });

  it("reports when no resources are found", async () => {
    const out = await runResources(resourcesClient({ read: vi.fn(), list: vi.fn(async () => ({ items: [] })) }), {
      apiVersion: "v1",
      kind: "Pod",
    });
    expect(out).toContain("No Pod resources found");
  });

  it("projects a single resource to the requested fields", async () => {
    const read = vi.fn(async () => ({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "web", namespace: "default", labels: { app: "nginx" } },
      spec: { nodeName: "node-1" },
    }));
    const out = await runResources(resourcesClient({ read, list: vi.fn() }), {
      apiVersion: "v1",
      kind: "Pod",
      name: "web",
      fields: ["metadata.name"],
    });
    expect(out).toContain("name: web");
    expect(out).not.toContain("nodeName");
    expect(out).not.toContain("namespace");
  });

  it("keeps managedFields when includeManagedFields is set", async () => {
    const read = vi.fn(async () => ({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "web", managedFields: [{ manager: "kubelet" }] },
    }));
    const out = await runResources(resourcesClient({ read, list: vi.fn() }), {
      apiVersion: "v1",
      kind: "Pod",
      name: "web",
      includeManagedFields: true,
    });
    expect(out).toContain("managedFields");
  });

  it("writes the timestamps of a resource as the API server sent them", async () => {
    const read = vi.fn(async () => ({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "web", creationTimestamp: "2026-01-01T00:00:00Z" },
    }));
    const out = await runResources(resourcesClient({ read, list: vi.fn() }), {
      apiVersion: "v1",
      kind: "Pod",
      name: "web",
    });
    expect(out).toContain("creationTimestamp: 2026-01-01T00:00:00Z");
  });
});

describe("runCreateResource", () => {
  it("strips managedFields and creates the resource", async () => {
    const create = vi.fn(async (spec: Record<string, unknown>) => spec);
    const out = await runCreateResource(createResourceClient(create), {
      manifest: {
        apiVersion: "v1",
        kind: "ConfigMap",
        metadata: { name: "cfg", namespace: "default", managedFields: [{ manager: "kubectl" }] },
      },
    });
    const created = create.mock.calls[0][0] as { metadata: Record<string, unknown> };
    expect(created.metadata).not.toHaveProperty("managedFields");
    expect(out).toContain('Created ConfigMap "cfg"');
  });

  it("rejects a manifest missing required fields", async () => {
    await expect(runCreateResource(createResourceClient(vi.fn()), { manifest: { kind: "ConfigMap" } })).rejects.toThrow(
      /apiVersion is required/,
    );
  });
});

describe("runUpdateResource", () => {
  it("carries over resourceVersion from the live object when omitted", async () => {
    const read = vi.fn(async () => ({ metadata: { resourceVersion: "99" } }));
    const replace = vi.fn(async (spec: Record<string, unknown>) => spec);
    await runUpdateResource(updateResourceClient({ read, replace }), {
      manifest: { apiVersion: "v1", kind: "Service", metadata: { name: "web", namespace: "default" } },
    });
    expect(read).toHaveBeenCalledWith({ apiVersion: "v1", kind: "Service", namespace: "default", name: "web" });
    const replaced = replace.mock.calls[0][0] as { metadata: Record<string, unknown> };
    expect(replaced.metadata.resourceVersion).toBe("99");
  });

  it("does not re-read when the manifest already has a resourceVersion", async () => {
    const read = vi.fn();
    const replace = vi.fn(async (spec: Record<string, unknown>) => spec);
    await runUpdateResource(updateResourceClient({ read, replace }), {
      manifest: { apiVersion: "v1", kind: "Service", metadata: { name: "web", resourceVersion: "5" } },
    });
    expect(read).not.toHaveBeenCalled();
  });
});

describe("runUpdateResource for a Secret", () => {
  const live = { kind: "Secret", metadata: { resourceVersion: "9" }, data: { user: "eA==", password: "eA==" } };
  const metadata = { name: "db", namespace: "web", resourceVersion: "9" };

  it("refuses to delete a key that the manifest does not have, also with a resourceVersion", async () => {
    const replace = vi.fn();
    const client = updateResourceClient({ read: vi.fn(async () => live), replace });
    const manifest = { apiVersion: "v1", kind: "Secret", metadata, data: { user: "eA==" } };
    await expect(runUpdateResource(client, { manifest })).rejects.toThrow("password");
    expect(replace).not.toHaveBeenCalled();
  });

  it("replaces a Secret with all its keys", async () => {
    const replace = vi.fn(async (spec: unknown) => spec);
    const client = updateResourceClient({ read: vi.fn(async () => live), replace });
    const manifest = { apiVersion: "v1", kind: "Secret", metadata, stringData: { user: "a", password: "b" } };
    await runUpdateResource(client, { manifest });
    expect(replace).toHaveBeenCalledWith(manifest);
  });
});

describe("runSecretValues", () => {
  const data = {
    user: Buffer.from("admin").toString("base64"),
    text: Buffer.from("zażółć\n").toString("base64"),
    store: Buffer.from([0xff, 0xfe, 0x00, 0x01]).toString("base64"),
  };
  const read = vi.fn(async () => ({ metadata: { name: "db" }, data }));
  const client = { read } as unknown as SecretValuesClient;
  const run = (...keys: string[]) => runSecretValues(client, { namespace: "web", name: "db", keys });

  it("decodes the values of the given keys only", async () => {
    expect(await run("text")).toBe("text: |\n  zażółć\n");
    expect(await run("user", "user")).toBe("user: admin\n");
    expect(read).toHaveBeenCalledWith({ apiVersion: "v1", kind: "Secret", namespace: "web", name: "db" });
  });

  it("leaves a value that is not text in base64, and says so", async () => {
    expect(await run("store")).toBe(`store: ${data.store}\n\n# Not text, so left in base64: "store".`);
  });

  it("names the keys that there are when one is missing", async () => {
    const note = 'Secret "db" in namespace "web" has no key "nope". Its keys: "user", "text", "store".';
    expect(await run("user", "nope")).toBe(`user: admin\n\n# ${note}`);
    await expect(run("nope")).rejects.toThrow(note);
    await expect(run("constructor")).rejects.toThrow('no key "constructor"');
  });
});

describe("runPatchResource", () => {
  it("uses a JSON merge patch for the resource itself", async () => {
    const patch = vi.fn(async (..._args: unknown[]) => ({}));
    await runPatchResource(patchResourceClient(patch), {
      apiVersion: "apps/v1",
      kind: "Deployment",
      namespace: "default",
      name: "nginx",
      patch: { spec: { replicas: 2 } },
    });
    expect(patch).toHaveBeenCalledWith(
      { apiVersion: "apps/v1", kind: "Deployment", namespace: "default", name: "nginx" },
      { spec: { replicas: 2 } },
      "merge",
    );
  });

  it("routes to a strategic-merge subresource patch for scale", async () => {
    const patch = vi.fn(async (..._args: unknown[]) => ({}));
    await runPatchResource(patchResourceClient(patch), {
      apiVersion: "apps/v1",
      kind: "Deployment",
      namespace: "default",
      name: "nginx",
      patch: { spec: { replicas: 3 } },
      subresource: "Scale",
    });
    expect(patch).toHaveBeenCalledWith(
      expect.objectContaining({ subresource: "scale", name: "nginx" }),
      { spec: { replicas: 3 } },
      "strategic",
    );
  });
});

describe("runDeleteResource", () => {
  it("does a normal delete with background propagation by default", async () => {
    const del = vi.fn(async (..._args: unknown[]) => ({}));
    const patch = vi.fn();
    await runDeleteResource(deleteResourceClient({ delete: del, patch }), {
      apiVersion: "batch/v1",
      kind: "Job",
      namespace: "default",
      name: "backup",
    });
    expect(del).toHaveBeenCalledExactlyOnceWith(
      { apiVersion: "batch/v1", kind: "Job", namespace: "default", name: "backup" },
      { propagationPolicy: "Background" },
    );
    expect(patch).not.toHaveBeenCalled();
  });

  it("force-deletes with grace period 0 and background propagation", async () => {
    const del = vi.fn(async (..._args: unknown[]) => ({}));
    await runDeleteResource(deleteResourceClient({ delete: del, patch: vi.fn() }), {
      apiVersion: "v1",
      kind: "Pod",
      namespace: "default",
      name: "web",
      mode: "force_delete",
    });
    expect(del).toHaveBeenCalledWith(expect.anything(), { gracePeriodSeconds: 0, propagationPolicy: "Background" });
  });

  it("force-finalizes by clearing finalizers with a merge patch", async () => {
    const patch = vi.fn(async (..._args: unknown[]) => ({}));
    await runDeleteResource(deleteResourceClient({ delete: vi.fn(), patch }), {
      apiVersion: "v1",
      kind: "PersistentVolume",
      name: "pv",
      mode: "force_finalize",
    });
    expect(patch).toHaveBeenCalledWith(
      { apiVersion: "v1", kind: "PersistentVolume", namespace: undefined, name: "pv" },
      { metadata: { finalizers: [] } },
      "merge",
    );
  });
});

describe("runDeletePod", () => {
  it("requires a mode", () => {
    expect(z.object(deletePodSchema).safeParse({ namespace: "default", name: "web" }).success).toBe(false);
  });

  it("creates an Eviction for evict mode", async () => {
    const evictPod = vi.fn(async (..._args: unknown[]) => ({}));
    await runDeletePod(deletePodClient({ evictPod, delete: vi.fn(), patch: vi.fn() }), {
      namespace: "default",
      name: "web",
      mode: "evict",
    });
    expect(evictPod).toHaveBeenCalledWith("default", "web");
  });

  it("force-deletes with grace period 0 and background propagation", async () => {
    const del = vi.fn(async (..._args: unknown[]) => ({}));
    await runDeletePod(deletePodClient({ evictPod: vi.fn(), delete: del, patch: vi.fn() }), {
      namespace: "default",
      name: "web",
      mode: "force_delete",
    });
    expect(del).toHaveBeenCalledWith(expect.objectContaining({ kind: "Pod", name: "web" }), {
      gracePeriodSeconds: 0,
      propagationPolicy: "Background",
    });
  });

  describe("delete_with_finalizers", () => {
    const ref = { apiVersion: "v1", kind: "Pod", namespace: "default", name: "web" };
    const pod = (uid: string, metadata = {}) => ({ metadata: { name: "web", uid, ...metadata } });
    const notFound = () => new KubeRequestError('pods "web" not found', 404);

    /** A client whose reads answer with `reads` in turn; an error is thrown. */
    const cluster = (...reads: unknown[]) => {
      const patch = vi.fn(async (..._args: unknown[]): Promise<unknown> => pod("uid-1"));
      const del = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({}));
      const read = vi.fn(async (..._args: unknown[]) => {
        const answer = reads.shift();
        if (answer instanceof Error) throw answer;
        return answer;
      });
      const client = deletePodClient({ evictPod: vi.fn(), delete: del, patch, read });
      const run = () => runDeletePod(client, { namespace: "default", name: "web", mode: "delete_with_finalizers" });
      return { patch, del, read, run };
    };

    it("clears the finalizers with a merge patch, deletes the pod and checks that it is gone", async () => {
      const { patch, del, read, run } = cluster(pod("uid-1"), notFound());
      expect(await run()).toBe('Cleared finalizers and deleted pod "web" in namespace "default".');
      expect(patch).toHaveBeenCalledExactlyOnceWith(ref, { metadata: { finalizers: [] } }, "merge");
      expect(del).toHaveBeenCalledExactlyOnceWith(ref, { gracePeriodSeconds: 0, propagationPolicy: "Background" });
      expect(patch.mock.invocationCallOrder[0]).toBeLessThan(del.mock.invocationCallOrder[0]);
      expect(del.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[1]);
    });

    it("reports a terminating pod as deleted when it is gone with its finalizers", async () => {
      const { del, run } = cluster(notFound(), notFound());
      expect(await run()).toBe('Cleared finalizers and deleted pod "web" in namespace "default".');
      expect(del).not.toHaveBeenCalled();
    });

    it("takes a pod that is gone before the delete reaches it for deleted", async () => {
      const { del, run } = cluster(pod("uid-1"), notFound());
      del.mockRejectedValueOnce(notFound());
      expect(await run()).toBe('Cleared finalizers and deleted pod "web" in namespace "default".');
    });

    it("does not delete a new pod with the same name", async () => {
      const { del, run } = cluster(pod("uid-2"), pod("uid-2"));
      expect(await run()).toMatch(/deleted pod "web" .* A new pod with the same name has been created in its place\.$/);
      expect(del).not.toHaveBeenCalled();
    });

    it("fails when the pod is still there", async () => {
      const left = pod("uid-1", { deletionTimestamp: "2026-01-01T00:00:00Z", finalizers: ["example.com/a"] });
      await expect(cluster(pod("uid-1"), left).run()).rejects.toThrow(
        "still there after it was deleted: it is terminating since 2026-01-01T00:00:00Z, and its finalizers are: example.com/a.",
      );
    });

    it("tells that the finalizers are cleared when the delete fails", async () => {
      const { del, run } = cluster(pod("uid-1"));
      del.mockRejectedValueOnce(new KubeRequestError("pods is forbidden", 403));
      await expect(run()).rejects.toThrow(
        'Cleared finalizers of pod "web" in namespace "default", but did not delete it: pods is forbidden',
      );
    });

    it("tells when it could not check whether the pod is gone", async () => {
      const out = await cluster(pod("uid-1"), new Error("timed out")).run();
      expect(out).toContain("could not check whether it is gone: timed out");
    });

    it("deletes nothing when the finalizers cannot be cleared", async () => {
      const { patch, del, run } = cluster();
      patch.mockRejectedValueOnce(notFound());
      await expect(run()).rejects.toThrow('pods "web" not found');
      expect(del).not.toHaveBeenCalled();
    });
  });
});

describe("runRolloutRestart", () => {
  it("rejects a non-restartable kind", () => {
    expect(z.object(rolloutRestartSchema).safeParse({ kind: "Job", namespace: "default", name: "x" }).success).toBe(
      false,
    );
  });

  it("stamps the restartedAt annotation with a strategic-merge patch", async () => {
    const patch = vi.fn(async (..._args: unknown[]) => ({}));
    await runRolloutRestart(
      rolloutRestartClient(patch),
      { kind: "Deployment", namespace: "default", name: "nginx" },
      () => "2026-01-01T00:00:00Z",
    );
    const annotations = { "kubectl.kubernetes.io/restartedAt": "2026-01-01T00:00:00Z" };
    expect(patch).toHaveBeenCalledWith(
      { apiVersion: "apps/v1", kind: "Deployment", namespace: "default", name: "nginx" },
      { spec: { template: { metadata: { annotations } } } },
      "strategic",
    );
  });
});

describe("runClusterVersion", () => {
  it("summarizes the API server version", async () => {
    const version = vi.fn(async () => ({
      major: "1",
      minor: "30",
      gitVersion: "v1.30.2",
      platform: "linux/amd64",
      buildDate: "2024-06-11T00:00:00Z",
    }));
    const out = await runClusterVersion(clusterVersionClient(version));
    expect(version).toHaveBeenCalled();
    expect(out).toContain("v1.30.2");
    expect(out).toContain("major/minor: 1.30");
    expect(out).toContain("linux/amd64");
  });
});

describe("runPodLogs", () => {
  it("filters lines by the grep pattern", async () => {
    const podLog = vi.fn(async () => "info: ok\nerror: boom\ninfo: fine\n");
    const out = await runPodLogs(podLogsClient(podLog), {
      namespace: "default",
      name: "web",
      grep: "error",
    });
    expect(out).toBe("error: boom");
  });

  it("keeps the newest lines of a log over the cap", async () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `line ${index} of the log`);
    const podLog = vi.fn(async () => lines.join("\n"));
    const out = await runPodLogs(podLogsClient(podLog), { namespace: "default", name: "web" });
    expect(out).toMatch(/^\[output truncated: /);
    expect(out).toContain("line 5998 of the log\nline 5999 of the log");
    expect(out).not.toContain("line 0 of the log");
    expect(Buffer.byteLength(out)).toBeLessThan(LOG_BYTE_CAP + 200);
  });

  it("reports an invalid grep pattern", async () => {
    const out = await runPodLogs(podLogsClient(vi.fn(async () => "x")), {
      namespace: "default",
      name: "web",
      grep: "(",
    });
    expect(out).toContain("Invalid grep pattern");
  });

  it("does not block the thread while it searches with a slow grep pattern", async () => {
    let ticks = 0;
    const interval = setInterval(() => ticks++, 5);
    try {
      const podLog = vi.fn(async () => `${"a".repeat(24)}!`);
      const out = await runPodLogs(podLogsClient(podLog), { namespace: "default", name: "web", grep: "^(a+)+$" });
      expect(out).toContain("No log lines matched");
    } finally {
      clearInterval(interval);
    }
    expect(ticks).toBeGreaterThan(0);
  });

  it("forwards the container, previous and timestamps to the API", async () => {
    const podLog = vi.fn(async (..._args: unknown[]) => "line");
    await runPodLogs(podLogsClient(podLog), {
      namespace: "default",
      name: "web",
      container: "app",
      previous: true,
      timestamps: true,
    });
    expect(podLog).toHaveBeenCalledWith(
      "default",
      "web",
      expect.objectContaining({ container: "app", previous: true, timestamps: true }),
    );
  });

  it("uses the configurable default tail lines when the model does not request an amount", async () => {
    const podLog = vi.fn(async (..._args: unknown[]) => "line");
    await runPodLogs(podLogsClient(podLog), { namespace: "default", name: "web" }, 500);
    expect(podLog).toHaveBeenCalledWith("default", "web", expect.objectContaining({ tailLines: 500 }));
  });

  it("prefers an explicit tailLines argument over the configured default", async () => {
    const podLog = vi.fn(async (..._args: unknown[]) => "line");
    await runPodLogs(podLogsClient(podLog), { namespace: "default", name: "web", tailLines: 42 }, 500);
    expect(podLog).toHaveBeenCalledWith("default", "web", expect.objectContaining({ tailLines: 42 }));
  });

  it("returns a friendly message when there is no previous container instance", async () => {
    const podLog = vi.fn(async () => {
      throw new Error('previous terminated container "web" in pod "web" not found');
    });
    const out = await runPodLogs(podLogsClient(podLog), {
      namespace: "default",
      name: "web",
      previous: true,
    });
    expect(out).toContain("No previous (terminated) container instance");
  });
});

describe("runWarningEvents", () => {
  it("sorts warning events most-recent-first and scopes all namespaces", async () => {
    const list = vi.fn(async (..._args: unknown[]) => ({
      items: [
        {
          metadata: { namespace: "a" },
          involvedObject: { kind: "Pod", name: "old" },
          reason: "BackOff",
          message: "older",
          lastTimestamp: "2020-01-01T00:00:00Z",
        },
        {
          metadata: { namespace: "b" },
          involvedObject: { kind: "Pod", name: "new" },
          reason: "Failed",
          message: "newer",
          lastTimestamp: "2020-01-02T00:00:00Z",
        },
      ],
    }));
    const out = await runWarningEvents(warningEventsClient(list), {});
    expect(list).toHaveBeenCalledWith({
      apiVersion: "v1",
      kind: "Event",
      namespace: undefined,
      fieldSelector: "type=Warning",
    });
    expect(out).toBe(
      "2 warning event(s) across all namespaces, by the time each was last seen:\n" +
        "- 2020-01-02T00:00:00Z [b] Pod/new: Failed - newer\n" +
        "- 2020-01-01T00:00:00Z [a] Pod/old: BackOff - older",
    );
  });

  it("gives the time an event was last seen, whichever field has it", async () => {
    const event = (name: string, fields: object) => ({ involvedObject: { kind: "Pod", name }, ...fields });
    const items = [
      event("none", {}),
      event("created", { metadata: { creationTimestamp: "2020-01-01T00:00:00Z" } }),
      event("first", { lastTimestamp: null, eventTime: null, firstTimestamp: "2020-01-02T00:00:00Z" }),
      event("single", { lastTimestamp: null, eventTime: "2020-01-03T00:00:00.000000Z" }),
      event("series", {
        lastTimestamp: null,
        eventTime: "2020-01-01T00:00:00.000000Z",
        series: { count: 7, lastObservedTime: "2020-01-04T00:00:00.000000Z" },
      }),
      event("last", { count: 3, firstTimestamp: "2020-01-01T00:00:00Z", lastTimestamp: "2020-01-05T00:00:00Z" }),
    ];
    const out = await runWarningEvents(warningEventsClient(vi.fn(async () => ({ items }))), {});
    expect(out.split("\n").slice(1)).toEqual([
      "- 2020-01-05T00:00:00Z [-] Pod/last: - (x3) - ",
      "- 2020-01-04T00:00:00.000000Z [-] Pod/series: - (x7) - ",
      "- 2020-01-03T00:00:00.000000Z [-] Pod/single: - - ",
      "- 2020-01-02T00:00:00Z [-] Pod/first: - - ",
      "- 2020-01-01T00:00:00Z [-] Pod/created: - - ",
      "- unknown time [-] Pod/none: - - ",
    ]);
  });

  it("scopes to a namespace when provided", async () => {
    const list = vi.fn(async (..._args: unknown[]) => ({ items: [] }));
    const out = await runWarningEvents(warningEventsClient(list), { namespace: "kube-system" });
    expect(list).toHaveBeenCalledWith({
      apiVersion: "v1",
      kind: "Event",
      namespace: "kube-system",
      fieldSelector: "type=Warning",
    });
    expect(out).toContain("No warning events");
  });
});
