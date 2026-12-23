/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { stripManagedFields, toYaml } from "./format.js";

const configMap = {
  apiVersion: "v1",
  kind: "ConfigMap",
  metadata: { name: "settings", managedFields: [{ manager: "kubectl" }] },
  data: { key: "value" },
};

describe("stripManagedFields", () => {
  it("removes only the managed fields and keeps every other field", () => {
    expect(stripManagedFields(configMap)).toEqual({
      apiVersion: "v1",
      kind: "ConfigMap",
      metadata: { name: "settings" },
      data: { key: "value" },
    });
  });

  it("strips every item of an array", () => {
    expect(stripManagedFields([configMap, configMap]).map((item) => item.metadata)).toEqual([
      { name: "settings" },
      { name: "settings" },
    ]);
  });

  it("does not change its argument", () => {
    stripManagedFields(configMap);
    expect(configMap.metadata.managedFields).toHaveLength(1);
  });

  it.each([undefined, null, "text", {}, { metadata: null }])("returns %j as it is", (value) => {
    expect(stripManagedFields(value)).toBe(value);
  });
});

describe("toYaml", () => {
  it("serializes to YAML", () => {
    expect(toYaml({ items: [{ name: "a" }] })).toBe("items:\n  - name: a\n");
  });
});
