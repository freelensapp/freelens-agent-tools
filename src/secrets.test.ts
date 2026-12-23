/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { isSensitiveRead, maskSecretValues, summarizeSecret } from "./secrets.js";

const LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration";

const secret = {
  apiVersion: "v1",
  kind: "Secret",
  metadata: {
    name: "db",
    namespace: "web",
    labels: { app: "db" },
    annotations: { [LAST_APPLIED]: '{"data":{"password":"aHVudGVyMg=="}}', team: "a" },
  },
  type: "Opaque",
  data: { user: "YWRtaW4=", password: "aHVudGVyMg==" },
};

const kubectl = (line: string) => isSensitiveRead("freelens_kubectl", { args: line.split(" ") });

describe("isSensitiveRead", () => {
  it("marks a read of one Secret, but not a list, which has no values", () => {
    const input = { apiVersion: "v1", kind: "Secret", namespace: "web" };
    expect(isSensitiveRead("freelens_resources", { ...input, name: "db" })).toBe(true);
    expect(isSensitiveRead("freelens_resources", { ...input, name: "db", fields: ["type"] })).toBe(true);
    expect(isSensitiveRead("freelens_resources", { ...input, apiVersion: "../api/v1", name: "db" })).toBe(true);
    expect(isSensitiveRead("freelens_resources", input)).toBe(false);
    expect(isSensitiveRead("freelens_resources", { ...input, kind: "ConfigMap", name: "db" })).toBe(false);
  });

  it.each([
    "get secret",
    "get secret db -o yaml",
    "get secrets -A -o json",
    "get Secret db",
    "get secret/db -o jsonpath={.data.password}",
    "get secrets.v1. db",
    "get pods,secrets -o yaml",
    "get pod/web secret/db",
    "get -n web secret db",
    "-n web get secret db -o yaml",
    "--namespace=web get secret db -o yaml",
    "get secret db -o yaml -w",
    "get --raw /api/v1/namespaces/web/secrets/db",
    "get --raw=/api/v1/secrets?limit=500",
    "describe secret token",
  ])("marks kubectl %s", (line) => {
    expect(kubectl(line)).toBe(true);
  });

  it.each([
    "get pods -A",
    "get configmap secret-names",
    "get secretstores.external-secrets.io",
    "get pods -o jsonpath={.items[*].spec.volumes[*].secret.secretName}",
    "auth can-i get secrets",
    "explain secret.data",
    "delete secret db",
    "create secret generic db",
  ])("does not mark kubectl %s", (line) => {
    expect(kubectl(line)).toBe(false);
  });

  it("does not mark other tools or a malformed input", () => {
    expect(isSensitiveRead("freelens_kubectl", {})).toBe(false);
    expect(isSensitiveRead("freelens_kubectl", { args: [] })).toBe(false);
    expect(isSensitiveRead("freelens_kubectl", { args: "get secret" })).toBe(false);
    expect(isSensitiveRead("freelens_helm", { args: ["get", "values", "secret"] })).toBe(false);
    expect(isSensitiveRead("freelens_pod_logs", { name: "secret" })).toBe(false);
  });
});

describe("summarizeSecret", () => {
  it("keeps the name, the type and the keys only", () => {
    expect(summarizeSecret(secret)).toEqual({
      metadata: { name: "db", namespace: "web" },
      type: "Opaque",
      keys: ["user", "password"],
    });
    expect(summarizeSecret({ metadata: { name: "empty" }, type: "Opaque" })).toMatchObject({ keys: [] });
  });
});

describe("maskSecretValues", () => {
  it("masks every value, also in the annotation of kubectl apply, and keeps the rest", () => {
    const original = structuredClone(secret);
    expect(maskSecretValues({ ...secret, stringData: { token: "abc" } })).toEqual({
      ...secret,
      metadata: { ...secret.metadata, annotations: { [LAST_APPLIED]: "********", team: "a" } },
      data: { user: "********", password: "********" },
      stringData: { token: "********" },
    });
    expect(secret).toEqual(original);
  });

  it("masks a patch, where null removes a key", () => {
    expect(maskSecretValues({ stringData: { token: "abc", old: null } })).toEqual({
      stringData: { token: "********", old: null },
    });
    expect(maskSecretValues({ data: null })).toEqual({ data: null });
    expect(maskSecretValues({ metadata: { labels: { a: "b" } } })).toEqual({ metadata: { labels: { a: "b" } } });
  });

  it("masks a malformed value as a whole", () => {
    expect(maskSecretValues({ data: "abc", stringData: ["abc"] })).toEqual({
      data: "********",
      stringData: "********",
    });
  });
});
