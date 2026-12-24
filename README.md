# @freelensapp/agent-tools

[![Home](https://img.shields.io/badge/%F0%9F%8F%A0-freelens.app-02a7a0)](https://freelens.app)
[![GitHub](https://img.shields.io/github/stars/freelensapp/freelens-agent-tools?style=flat&label=GitHub%20%E2%AD%90)](https://github.com/freelensapp/freelens-agent-tools)
[![Release](https://img.shields.io/github/v/release/freelensapp/freelens-agent-tools?display_name=tag&sort=semver)](https://github.com/freelensapp/freelens-agent-tools/releases)
[![npm](https://img.shields.io/npm/v/@freelensapp/agent-tools.svg)](https://www.npmjs.com/package/@freelensapp/agent-tools)
[![Unit tests](https://github.com/freelensapp/freelens-agent-tools/actions/workflows/unit-tests.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-agent-tools/actions/workflows/unit-tests.yaml)
[![Trunk Check](https://github.com/freelensapp/freelens-agent-tools/actions/workflows/trunk-check.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-agent-tools/actions/workflows/trunk-check.yaml)

Kubernetes tools for the AI agents of [Freelens](https://freelens.app)
extensions.

The library is for the authors of extensions. It is not an extension itself and
cannot be installed in Freelens. It works in the main process of an extension,
with the clusters that Freelens is connected to, and does not depend on the SDK
of any AI vendor.

The library is in early development: a minor version may change its API until
version 1.0.0.

## Requirements

- An extension for Freelens 2.0.0 or newer, with `@freelensapp/extensions`
- `zod` 4, of which the extension and the library share one copy

## Installation

```sh
pnpm add -D @freelensapp/agent-tools zod
```

Bundle it into the main entry of the extension, as any other library.

## Tools

| Name                       | Schema                 | Function            | What it does                                        |
| -------------------------- | ---------------------- | ------------------- | --------------------------------------------------- |
| `freelens_resources`       | `resourcesSchema`      | `runResources`      | Lists or gets resources of any kind, as YAML        |
| `freelens_pod_logs`        | `podLogsSchema`        | `runPodLogs`        | Reads the log of a pod                              |
| `freelens_warning_events`  | `warningEventsSchema`  | `runWarningEvents`  | Lists the warning events                            |
| `freelens_cluster_version` | `clusterVersionSchema` | `runClusterVersion` | Reports the version of the API server               |
| `freelens_app_info`        | `appInfoSchema`        | `runAppInfo`        | Describes Freelens, the extension and the cluster   |
| `freelens_secret_values`   | `secretValuesSchema`   | `runSecretValues`   | Reads the values of keys of one Secret              |
| `freelens_create_resource` | `createResourceSchema` | `runCreateResource` | Creates a resource from a manifest                  |
| `freelens_update_resource` | `updateResourceSchema` | `runUpdateResource` | Replaces a resource with a manifest                 |
| `freelens_patch_resource`  | `patchResourceSchema`  | `runPatchResource`  | Patches a resource or its subresource               |
| `freelens_delete_resource` | `deleteResourceSchema` | `runDeleteResource` | Deletes a resource or clears its finalizers         |
| `freelens_delete_pod`      | `deletePodSchema`      | `runDeletePod`      | Evicts or deletes a pod                             |
| `freelens_rollout_restart` | `rolloutRestartSchema` | `runRolloutRestart` | Restarts a Deployment, a DaemonSet or a StatefulSet |
| `freelens_kubectl`         | `kubectlSchema`        | `runKubectl`        | Runs `kubectl` with the arguments, without a shell  |
| `freelens_helm`            | `helmSchema`           | `runHelm`           | Runs `helm` with the arguments, without a shell     |

The descriptions for the model are in `TOOL_DESCRIPTIONS`, by the name of the
tool. `READ_ONLY_TOOL_NAMES`, `SENSITIVE_TOOL_NAMES` and `MUTATING_TOOL_NAMES`
list the names. An extension offers the tools it wants.

## Usage

`createTools` returns the tools bound to one cluster, as plain objects that no
SDK of an agent is needed for:

```ts
import { createTools, getKubeClient, ProcessRegistry } from "@freelensapp/agent-tools";

const registry = new ProcessRegistry();

const tools = createTools({
  client: getKubeClient(clusterId),
  appContext: () => ({ extension: { name, version } }),
  registry,
});
```

Each tool has its `name`, its `description` for the model, the `schema` of its
input, an object of zod types, and `run`. The extension wraps them for the SDK of
its agent, and leaves out those it does not want:

```ts
import { z } from "zod";

const wrapped = tools.map((tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: z.object(tool.schema),
  execute: (input: unknown, signal?: AbortSignal) => tool.run(input, { signal }),
}));
```

`run(input, call)` checks the input against the schema and returns the text for
the model, or rejects with an error whose message is meant for the model. The
optional `call` has the `signal`, which keeps a cancelled call from starting and
ends a running `kubectl` or `helm`, and the `id` under which the preparation of
those two is reported.

What `createTools` takes:

- `client`: the client of the cluster. `getKubeClient(clusterId)` returns one that
  refuses every request while the cluster is not connected in Freelens, and
  `disposeKubeClient` drops it when the extension no longer needs it.
- `appContext`: what only the extension knows, for `freelens_app_info`: its own
  name and version, those of its agent if the model should know them, and the
  namespaces selected in the filter of Freelens, which its renderer has to pass to
  the main process.
- `registry`: `registry.killAll()` ends the running commands, for when the user
  stops the agent.
- `podLogsTailLines`, optional: how many lines of a log to read when the model
  does not say.
- `preparations`, optional: gets the progress of the preparation of `kubectl` and
  `helm`, such as a download.

The functions of the table do the same one by one: `runResources(client, input)`,
and `runKubectl` and `runHelm`, which take the cluster and the registry instead of
the client.

### Approvals

**A tool never asks for approval.** It runs as soon as it is called,
so the extension has to decide before that. The library tells what a call does:

- `isMutatingToolName(name)` tells whether a tool can change the cluster.
- `isReadOnlyCliCall(name, input)` tells whether a call of `kubectl` or `helm`
  only reads.
- `isEditCall(name)` tells whether a call creates, updates or patches a
  resource.
- `isDestructiveCall(name, input)` tells whether a call of a mutating tool
  deletes something, or cannot be told from one that does. A call of `kubectl` or
  `helm` that names a local file or a URL counts as one, such as
  `kubectl apply -f`, and so does any flag the library does not know.
- `isSensitiveRead(name, input)` tells whether a call reads the values of a
  Secret, and `maskSecretInput(name, input)` hides those it writes, see below.
- `describeApproval(name, input)` describes a call for the user: its title, the
  proposed manifest or command, and the resource to back up.

All of them take the name of a tool as in the table, so an extension removes a
prefix that the SDK of its agent adds. They know the tools of the library only:
an extension that offers others, such as those of an MCP server the user
configured, classifies and describes them itself.

### Secrets

A read by an agent sends what it reads to the provider of the model, and may
store it in the transcript. The tools therefore treat the values of Secrets as
follows, and the extension does the rest:

- `freelens_resources` returns a Secret without its values: one with its metadata,
  its type and the names of its keys, and a list with less.
- `freelens_secret_values` reads the values of the keys that the model names, of
  one Secret, decoded from base64. It is in `SENSITIVE_TOOL_NAMES` and not in
  `READ_ONLY_TOOL_NAMES`, so an extension that allows the reads does not allow it.
- `freelens_update_resource` refuses a manifest of a Secret that leaves out a key
  the Secret has, as the model may not know that there is one.
- `isSensitiveRead(name, input)` marks a call of `freelens_secret_values`, and a
  call of `kubectl` that names Secrets and can print their values. The tool runs
  such a call as any other, and `isReadOnlyCliCall` still takes `kubectl get` for a
  read, so the extension checks the mark first and asks the user. The text that
  such a call returns is not for the chat either.
- `maskSecretInput(name, input)` returns a copy of the input of a call with a mask
  in place of the values that the model writes to a Secret. It is for what the
  user sees, such as the call in the chat, and `describeApproval` takes it as well.
  Run the tool with the input itself: the masked one would write the mask to the
  cluster.
- `maskSecretValues(secret)` does the same for a Secret, or a patch of one.

**The mark does not protect Secrets.** It covers the obvious reads only, and the
same values can come out of calls it does not mark:

- `helm get values`, `helm get manifest` and `helm get all`
- `kubectl exec`, and whatever else runs in a container that has the Secret
- the log of a pod, a ConfigMap, or any other resource that holds a copy

These go through the approval of their own commands, if they have one. Only a
user of the cluster without the right to read Secrets keeps an agent from them.

### Other functions

- `ensureClusterConnected(clusterId)` throws an error with a message for the
  model when the cluster is not registered in Freelens or not connected.
- `stripManagedFields(resource)` returns a resource, or a list of them, without
  `metadata.managedFields`.
- `toYaml(value)` serializes a resource, or a list of them, to YAML.

### Tests of an extension

Vitest loads a package from `node_modules` as it is, so an alias that replaces
`@freelensapp/extensions` with a stub does not reach the library, and importing
it throws. Let Vitest process the library too:

```ts
export default defineConfig({
  test: {
    server: { deps: { inline: ["@freelensapp/agent-tools"] } },
  },
});
```

### Debugging in an extension

The package carries its TypeScript sources too. To see them in a debugger, let
Vite bundle them in place of the JavaScript, in the build of the main entry:

```js
import { defaultServerConditions, defineConfig } from "vite";

export default defineConfig({
  resolve: { conditions: ["freelens-source", ...defaultServerConditions] },
});
```

## Build from the source

Install the Node.js version of `.nvmrc` and [pnpm](https://pnpm.io/installation),
or both with [mise](https://mise.jdx.dev/):

```sh
mise install
```

Then build the library into `dist/` and run its checks:

```sh
pnpm install
pnpm build
pnpm type:check
pnpm test:unit
pnpm lint:check
```

To try a change in an extension, pack the library and add the tarball there:

```sh
pnpm pack:dev
```

## License

Copyright (c) 2025-2026 Freelens Authors.

[MIT License](https://opensource.org/licenses/MIT)
