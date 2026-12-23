/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { z } from "zod";
import { isNotFoundError, type KubeObjectData, type KubeRequests, type ResourceRef } from "./kube-client.js";

export const deletePodSchema = {
  namespace: z.string().describe("Namespace of the pod."),
  name: z.string().describe("Pod name."),
  mode: z
    .enum(["evict", "force_delete", "delete_with_finalizers"])
    .describe(
      '"evict" creates a policy/v1 Eviction that honors PodDisruptionBudgets (preferred for voluntary disruption); ' +
        '"force_delete" deletes with grace period 0 (for pods on unreachable or NotReady nodes); ' +
        '"delete_with_finalizers" clears the pod finalizers, then deletes with grace period 0 and checks that the pod ' +
        "is gone (last resort for pods stuck Terminating).",
    ),
};

const deletePodInput = z.object(deletePodSchema);
export type DeletePodInput = z.infer<typeof deletePodInput>;

/** The slice of the Kubernetes client the delete-pod tool needs. */
export type DeletePodClient = Pick<KubeRequests, "evictPod" | "delete" | "patch" | "read">;

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The pod as it is now, or `undefined` when there is none. */
async function readPod(client: DeletePodClient, ref: ResourceRef): Promise<KubeObjectData | undefined> {
  try {
    return await client.read(ref);
  } catch (error) {
    if (isNotFoundError(error)) return undefined;
    throw error;
  }
}

/**
 * Clear the finalizers of a pod, delete it with grace period 0, and check that
 * it is gone. The API server removes a pod that was already terminating as
 * soon as it has no finalizers, so there may be nothing left to delete. A
 * controller such as a StatefulSet may then have created a new pod with the
 * same name, which must not be deleted: the uid tells the two apart.
 */
async function deleteWithFinalizers(client: DeletePodClient, namespace: string, name: string): Promise<string> {
  const ref = { apiVersion: "v1", kind: "Pod", namespace, name };
  const pod = `pod "${name}" in namespace "${namespace}"`;

  // The answer to the patch is the pod, also when the patch removed it.
  const patched = (await client.patch(ref, { metadata: { finalizers: [] } }, "merge")) as KubeObjectData;
  const isSamePod = (other: KubeObjectData): boolean => other.metadata?.uid === patched.metadata?.uid;

  let current: KubeObjectData | undefined;
  try {
    current = await readPod(client, ref);
    if (current && isSamePod(current)) {
      await client.delete(ref, { gracePeriodSeconds: 0, propagationPolicy: "Background" });
    }
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw new Error(`Cleared finalizers of ${pod}, but did not delete it: ${errorMessage(error)}`);
    }
  }

  try {
    current = await readPod(client, ref);
  } catch (error) {
    return `Cleared finalizers and deleted ${pod}, but could not check whether it is gone: ${errorMessage(error)}`;
  }
  if (!current) return `Cleared finalizers and deleted ${pod}.`;
  if (!isSamePod(current)) {
    return `Cleared finalizers and deleted ${pod}. A new pod with the same name has been created in its place.`;
  }
  const { deletionTimestamp, finalizers } = current.metadata ?? {};
  const state = deletionTimestamp ? `terminating since ${deletionTimestamp}` : "not terminating";
  const left = Array.isArray(finalizers) && finalizers.length > 0 ? finalizers.join(", ") : "none";
  throw new Error(`The ${pod} is still there after it was deleted: it is ${state}, and its finalizers are: ${left}.`);
}

/** Delete or evict a pod with the requested strategy. */
export async function runDeletePod(client: DeletePodClient, input: DeletePodInput): Promise<string> {
  const { namespace, name, mode } = input;
  const ref = { apiVersion: "v1", kind: "Pod", namespace, name };

  if (mode === "evict") {
    await client.evictPod(namespace, name);
    return `Evicted pod "${name}" in namespace "${namespace}".`;
  }

  if (mode === "force_delete") {
    await client.delete(ref, { gracePeriodSeconds: 0, propagationPolicy: "Background" });
    return `Force-deleted pod "${name}" in namespace "${namespace}".`;
  }

  return deleteWithFinalizers(client, namespace, name);
}
