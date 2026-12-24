/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Main } from "@freelensapp/extensions";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type PreparationReports, ProcessRegistry } from "./cli-exec.js";
import { createTools, type ToolName, type ToolsConfig } from "./create-tools.js";
import { MUTATING_TOOL_NAMES, READ_ONLY_TOOL_NAMES, SENSITIVE_TOOL_NAMES } from "./tool-names.js";

import type { KubeClient } from "./kube-client.js";

function toolsFor(client: Partial<KubeClient> = {}, config: Partial<ToolsConfig> = {}) {
  const tools = createTools({
    client: { clusterId: "c1", ensureConnected: () => {}, ...client } as KubeClient,
    appContext: () => ({ extension: { name: "test", version: "1.0.0" } }),
    registry: new ProcessRegistry(),
    ...config,
  });
  const run = (name: ToolName, ...args: Parameters<(typeof tools)[number]["run"]>) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`No tool ${name}`);
    return tool.run(...args);
  };
  return { tools, run };
}

describe("createTools", () => {
  afterEach(() => {
    vi.mocked(Main.Shell.getKubectlPath).mockReset();
    vi.mocked(Main.Shell.getHelmPath).mockReset();
    vi.mocked(Main.Shell.getEnvironment).mockReset();
  });

  it("has every tool of the library once, with a description", () => {
    const { tools } = toolsFor();
    expect(tools.map((tool) => tool.name)).toEqual([
      ...READ_ONLY_TOOL_NAMES,
      ...SENSITIVE_TOOL_NAMES,
      ...MUTATING_TOOL_NAMES,
    ]);
    expect(tools.filter((tool) => !tool.description)).toEqual([]);
  });

  it("passes the whole input to the tool, fields of a manifest that no schema names included", async () => {
    const create = vi.fn(async (manifest: unknown) => manifest);
    const manifest = {
      apiVersion: "example.com/v1",
      kind: "Widget",
      metadata: { name: "w", namespace: "d", labels: { a: "b" } },
      spec: { size: 3, nested: { deep: [1, null] } },
      extra: true,
    };
    await toolsFor({ create } as unknown as Partial<KubeClient>).run("freelens_create_resource", { manifest });
    expect(create.mock.calls[0]?.[0]).toEqual(manifest);
  });

  it("refuses an input that does not match the schema, and does not run the tool", async () => {
    const evictPod = vi.fn();
    const { run } = toolsFor({ evictPod });
    await expect(run("freelens_delete_pod", { namespace: "d", name: 1, mode: "evict" })).rejects.toThrow(
      /^name: Invalid input/,
    );
    await expect(run("freelens_delete_pod", undefined)).rejects.toThrow(/^Invalid input/);
    expect(evictPod).not.toHaveBeenCalled();
  });

  it("reads the number of lines and the context of the app on every call", async () => {
    const podLog = vi.fn(async () => "line");
    let lines = 5;
    let version = "1.0.0";
    const { run } = toolsFor(
      { podLog },
      { podLogsTailLines: () => lines, appContext: () => ({ extension: { name: "test", version } }) },
    );
    await run("freelens_pod_logs", { namespace: "d", name: "web" });
    lines = 7;
    await run("freelens_pod_logs", { namespace: "d", name: "web" });
    expect(podLog.mock.calls.map((call: unknown[]) => (call[2] as { tailLines?: number }).tailLines)).toEqual([5, 7]);

    expect(await run("freelens_app_info", {})).toContain("test 1.0.0");
    version = "2.0.0";
    expect(await run("freelens_app_info", {})).toContain("test 2.0.0");
  });

  it.each(["freelens_kubectl", "freelens_helm"] as const)("reports the preparation of %s by the id", async (name) => {
    vi.mocked(Main.Shell.getKubectlPath).mockRejectedValue(new Error("no binary"));
    vi.mocked(Main.Shell.getHelmPath).mockRejectedValue(new Error("no binary"));
    vi.mocked(Main.Shell.getEnvironment).mockRejectedValue(new Error("no binary"));
    const failed = vi.fn();
    const begin = vi.fn<PreparationReports["begin"]>(() => ({
      phase: () => {},
      progress: () => {},
      problem: () => {},
      done: () => {},
      failed,
    }));
    const { run } = toolsFor({}, { preparations: { begin } });
    await expect(run(name, { args: ["version"] }, { id: "call-1" })).rejects.toThrow("no binary");
    expect(begin.mock.calls).toEqual([["call-1"]]);
    expect(failed).toHaveBeenCalledWith("no binary");
  });

  it("does not change the cluster for a cancelled call", async () => {
    const remove = vi.fn(async () => ({}));
    const { run } = toolsFor({ delete: remove } as unknown as Partial<KubeClient>);
    const input = { apiVersion: "v1", kind: "ConfigMap", namespace: "d", name: "web" };
    await expect(run("freelens_delete_resource", input, { signal: AbortSignal.abort() })).rejects.toThrow(
      "freelens_delete_resource was not started: the call was cancelled.",
    );
    expect(remove).not.toHaveBeenCalled();
    await run("freelens_delete_resource", input, { signal: new AbortController().signal });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it.each(["freelens_kubectl", "freelens_helm"] as const)("does not prepare %s for a cancelled call", async (name) => {
    const { run } = toolsFor();
    await expect(run(name, { args: ["version"] }, { signal: AbortSignal.abort() })).rejects.toThrow("was not started");
    expect(Main.Shell.getEnvironment).not.toHaveBeenCalled();
  });

  it.each(["freelens_kubectl", "freelens_helm"] as const)(
    "does not start %s for a call cancelled during its preparation",
    async (name) => {
      const controller = new AbortController();
      vi.mocked(Main.Shell.getKubectlPath).mockResolvedValue("/nowhere/kubectl");
      vi.mocked(Main.Shell.getHelmPath).mockResolvedValue("/nowhere/helm");
      vi.mocked(Main.Shell.getEnvironment).mockImplementation(async () => {
        controller.abort();
        return {};
      });
      const registry = new ProcessRegistry();
      const add = vi.spyOn(registry, "add");
      const { run } = toolsFor({}, { registry });
      expect(await run(name, { args: ["version"] }, { signal: controller.signal })).toContain("was not started");
      expect(add).not.toHaveBeenCalled();
    },
  );

  it.each(["freelens_kubectl", "freelens_helm"] as const)("refuses %s on a disconnected cluster", async (name) => {
    const ensureConnected = () => {
      throw new Error("not connected");
    };
    await expect(toolsFor({ ensureConnected }).run(name, { args: ["version"] })).rejects.toThrow("not connected");
    expect(Main.Shell.getEnvironment).not.toHaveBeenCalled();
  });
});
