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
  Clusters: {
    ClusterConnectionStatus: {
      CONNECTING: "connecting",
      CONNECTED: "connected",
      DISCONNECTED: "disconnected",
      DISCONNECTING: "disconnecting",
    },
  },
};

export const Main = {
  Catalog: {
    getClusterById: vi.fn(),
  },
};
