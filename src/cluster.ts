/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Common, Main } from "@freelensapp/extensions";

/**
 * Throw when the cluster is not registered in Freelens or not connected, with a
 * message for the model. A request to a cluster that is not connected would make
 * Freelens start its proxy behind the back of the UI, so every tool checks first.
 * A caller that has seen the cluster registered passes its name as `knownName`,
 * for the message when it no longer is.
 */
export function ensureClusterConnected(clusterId: string, knownName?: string): void {
  const cluster = Main.Catalog.getClusterById(clusterId);
  if (!cluster) {
    throw new Error(
      knownName === undefined
        ? `Cluster "${clusterId}" is not registered in Freelens.`
        : `Cluster "${knownName}" is no longer registered in Freelens.`,
    );
  }
  if (cluster.status !== Common.Clusters.ClusterConnectionStatus.CONNECTED) {
    throw new Error(`Cluster "${cluster.name}" is not connected in Freelens. Connect to it in Freelens and try again.`);
  }
}
