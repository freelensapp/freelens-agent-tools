/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Minimal stub of `@freelensapp/extensions` for unit tests.
//
// The published package is a shim that reads `Common`, `Main` and `Renderer`
// off `globalThis.FreelensExtensionApi`, which only the Freelens host sets, so
// importing it in a Vitest process throws. `vitest.config.ts` aliases the
// import to this file.
//
// Only what the tests reach is stubbed, and only at runtime: the tests are
// type-checked against the real declaration of the package.
import { vi } from "vitest";

export const Common = {
  App: {
    appName: "Freelens",
    version: "2.2.0",
    isMac: false,
    isWindows: false,
    isFlatpak: false,
    isSnap: false,
    issuesTrackerUrl: "https://github.com/freelensapp/freelens/issues",
    getEnabledExtensions: vi.fn<() => string[]>(() => []),
  },
  Clusters: {
    ClusterConnectionStatus: {
      CONNECTING: "connecting",
      CONNECTED: "connected",
      DISCONNECTED: "disconnected",
      DISCONNECTING: "disconnecting",
    },
  },
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
  },
};

export const Main = {
  Catalog: {
    getClusterById: vi.fn(),
  },
  K8sApi: {
    KubeJsonApi: {
      forCluster: vi.fn(),
    },
  },
  Shell: {
    getKubectlPath: vi.fn(),
    getHelmPath: vi.fn(),
    getEnvironment: vi.fn(),
  },
};
