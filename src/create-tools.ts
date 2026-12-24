/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { z } from "zod";
import { type AppContext, appInfoSchema, runAppInfo } from "./app-info.js";
import { clusterVersionSchema, runClusterVersion } from "./cluster-version.js";
import { createResourceSchema, runCreateResource } from "./create-resource.js";
import { deletePodSchema, runDeletePod } from "./delete-pod.js";
import { deleteResourceSchema, runDeleteResource } from "./delete-resource.js";
import { helmSchema, runHelm } from "./helm.js";
import { kubectlSchema, runKubectl } from "./kubectl.js";
import { patchResourceSchema, runPatchResource } from "./patch-resource.js";
import { podLogsSchema, runPodLogs } from "./pod-logs.js";
import { resourcesSchema, runResources } from "./resources.js";
import { rolloutRestartSchema, runRolloutRestart } from "./rollout-restart.js";
import { runSecretValues, secretValuesSchema } from "./secret-values.js";
import {
  type MUTATING_TOOL_NAMES,
  type READ_ONLY_TOOL_NAMES,
  type SENSITIVE_TOOL_NAMES,
  TOOL_DESCRIPTIONS,
} from "./tool-names.js";
import { runUpdateResource, updateResourceSchema } from "./update-resource.js";
import { runWarningEvents, warningEventsSchema } from "./warning-events.js";

import type { PreparationReports, ProcessRegistry } from "./cli-exec.js";
import type { KubeClient } from "./kube-client.js";

export type ToolName =
  (typeof READ_ONLY_TOOL_NAMES)[number] | (typeof SENSITIVE_TOOL_NAMES)[number] | (typeof MUTATING_TOOL_NAMES)[number];

/** What the SDK of the agent knows about one call. */
export interface ToolCall {
  /** The id under which the preparation of a `kubectl` or `helm` call is reported. */
  id?: string;
  /**
   * Aborted when the agent cancels the call. No tool starts after that. A running
   * `kubectl` or `helm` is ended, and the other tools finish.
   */
  signal?: AbortSignal;
}

/** One tool, bound to a cluster, in no shape of any SDK. */
export interface Tool {
  name: ToolName;
  /** For the model. */
  description: string;
  /** The fields of the input, for `z.object`. */
  schema: z.ZodRawShape;
  /**
   * Run the tool without asking for approval, and return the text for the
   * model. Rejects with an error whose message is for the model, also when the
   * input does not match the schema.
   */
  run(input: unknown, call?: ToolCall): Promise<string>;
}

export interface ToolsConfig {
  client: KubeClient;
  /** Read on every call of `freelens_app_info`, as the namespace filter changes. */
  appContext: () => AppContext;
  /** The lines of a log when the model does not say how many. Read on every call, so a setting applies at once. */
  podLogsTailLines?: () => number;
  /** Holds the running `kubectl` and `helm`, for the extension to end them. */
  registry: ProcessRegistry;
  /** Where the preparation of the `kubectl` and `helm` calls with an id is reported. */
  preparations?: PreparationReports;
}

function parseInput<Shape extends z.ZodRawShape>(schema: z.ZodObject<Shape>, input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const problems = result.error.issues.map(({ path, message }) =>
    path.length > 0 ? `${path.join(".")}: ${message}` : message,
  );
  throw new Error(problems.join("; "));
}

function defineTool<Shape extends z.ZodRawShape>(
  name: ToolName,
  schema: Shape,
  run: (input: z.output<z.ZodObject<Shape>>, call: ToolCall) => Promise<string>,
): Tool {
  const inputSchema = z.object(schema);
  return {
    name,
    description: TOOL_DESCRIPTIONS[name],
    schema,
    run: async (input, call = {}) => {
      const parsed = parseInput(inputSchema, input);
      if (call.signal?.aborted) throw new Error(`${name} was not started: the call was cancelled.`);
      return run(parsed, call);
    },
  };
}

/**
 * All tools of the library, bound to the cluster of the client. The extension
 * wraps each for the SDK of its agent, leaves out those it does not want, and
 * decides on the approval before it calls `run`.
 */
export function createTools({ client, appContext, podLogsTailLines, registry, preparations }: ToolsConfig): Tool[] {
  const cli = {
    clusterId: client.clusterId,
    ensureConnected: () => client.ensureConnected(),
    registry,
    preparations,
  };
  return [
    defineTool("freelens_resources", resourcesSchema, (input) => runResources(client, input)),
    defineTool("freelens_pod_logs", podLogsSchema, (input) => runPodLogs(client, input, podLogsTailLines?.())),
    defineTool("freelens_warning_events", warningEventsSchema, (input) => runWarningEvents(client, input)),
    defineTool("freelens_cluster_version", clusterVersionSchema, () => runClusterVersion(client)),
    defineTool("freelens_app_info", appInfoSchema, () => runAppInfo(client.clusterId, appContext())),
    defineTool("freelens_secret_values", secretValuesSchema, (input) => runSecretValues(client, input)),
    defineTool("freelens_create_resource", createResourceSchema, (input) => runCreateResource(client, input)),
    defineTool("freelens_update_resource", updateResourceSchema, (input) => runUpdateResource(client, input)),
    defineTool("freelens_patch_resource", patchResourceSchema, (input) => runPatchResource(client, input)),
    defineTool("freelens_delete_resource", deleteResourceSchema, (input) => runDeleteResource(client, input)),
    defineTool("freelens_delete_pod", deletePodSchema, (input) => runDeletePod(client, input)),
    defineTool("freelens_rollout_restart", rolloutRestartSchema, (input) => runRolloutRestart(client, input)),
    defineTool("freelens_kubectl", kubectlSchema, (input, { id, signal }) => runKubectl(cli, input, id, signal)),
    defineTool("freelens_helm", helmSchema, (input, { id, signal }) => runHelm(cli, input, id, signal)),
  ];
}
