/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Common, Main } from "@freelensapp/extensions";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureClusterConnected } from "./cluster.js";

const { ClusterConnectionStatus } = Common.Clusters;
const getClusterById = vi.mocked(Main.Catalog.getClusterById);
type Cluster = NonNullable<ReturnType<typeof Main.Catalog.getClusterById>>;

beforeEach(() => {
  getClusterById.mockReset();
});

describe("ensureClusterConnected", () => {
  it("accepts a connected cluster", () => {
    getClusterById.mockReturnValue({ name: "dev", status: ClusterConnectionStatus.CONNECTED } as Cluster);
    expect(() => ensureClusterConnected("id")).not.toThrow();
    expect(getClusterById).toHaveBeenCalledWith("id");
  });

  it("refuses an unknown cluster", () => {
    getClusterById.mockReturnValue(undefined);
    expect(() => ensureClusterConnected("id")).toThrow('Cluster "id" is not registered in Freelens.');
  });

  it("refuses a cluster that is no longer registered by its known name", () => {
    getClusterById.mockReturnValue(undefined);
    expect(() => ensureClusterConnected("id", "dev")).toThrow('Cluster "dev" is no longer registered in Freelens.');
  });

  it.each([
    ClusterConnectionStatus.CONNECTING,
    ClusterConnectionStatus.DISCONNECTED,
    ClusterConnectionStatus.DISCONNECTING,
  ])("refuses a cluster that is %s", (status) => {
    getClusterById.mockReturnValue({ name: "dev", status } as Cluster);
    expect(() => ensureClusterConnected("id")).toThrow('Cluster "dev" is not connected in Freelens.');
  });
});
