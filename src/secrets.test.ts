/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { describeApproval } from "./approval.js";
import {
  assertKeepsSecretKeys,
  describeSecret,
  isSensitiveRead,
  maskSecretInput,
  maskSecretValues,
  summarizeSecret,
} from "./secrets.js";

const LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration";
const K3S_APPLIED = "objectset.rio.cattle.io/applied";
const OPENSHIFT_TOKEN = "openshift.io/token-secret.value";

const secret = {
  apiVersion: "v1",
  kind: "Secret",
  metadata: {
    name: "db",
    namespace: "web",
    labels: { app: "db" },
    annotations: {
      [LAST_APPLIED]: '{"data":{"password":"aHVudGVyMg=="}}',
      [K3S_APPLIED]: "H4sIAAAA",
      [OPENSHIFT_TOKEN]: "eyJhbGci",
      team: "a",
    },
  },
  type: "Opaque",
  data: { user: "YWRtaW4=", password: "aHVudGVyMg==" },
};

const kubectl = (line: string) => isSensitiveRead("freelens_kubectl", { args: line.split(" ") });

describe("isSensitiveRead", () => {
  it("marks the tool that reads values, but not the one that leaves them out", () => {
    expect(isSensitiveRead("freelens_secret_values", { namespace: "web", name: "db", keys: ["user"] })).toBe(true);
    expect(isSensitiveRead("freelens_secret_values", {})).toBe(true);
    expect(isSensitiveRead("freelens_resources", { apiVersion: "v1", kind: "Secret", name: "db" })).toBe(false);
  });

  it.each([
    "get secret db -o yaml",
    "get secrets -A -o json",
    "get secret/db -o jsonpath={.data.password}",
    "get pods,secrets -o yaml",
    "-n web get secret db -o yaml",
    "--namespace=web get secret db -o yaml",
    "get secret db -o yaml -w",
    "get --raw /api/v1/namespaces/web/secrets/db",
    "get --raw=/api/v1/secrets?limit=500",
    "describe secret token",
    "get secret db -ojson",
    "get secret db -Aojson",
    "get secret db --output=yaml",
    "get secret db --template={{.data}}",
    "get secret db -o custom-columns=V:.data.password",
    "get secrets.v1. db -o yaml",
    "label secret db a=b -o yaml",
    "patch secret/db -p {} --output=json",
    "apply view-last-applied secret/db",
    "label secrets --all -Aoyaml a=b",
    "label secret db a=b -v=9",
    "annotate secret db a=b --v 9",
  ])("marks kubectl %s", (line) => {
    expect(kubectl(line)).toBe(true);
  });

  it.each([
    "get secret",
    "get Secret db",
    "get secrets -A -o wide",
    "get secrets -o=name",
    "get -n web secret db --show-labels",
    "get pod/web secret/db",
    "delete secret db -nprod",
    "create secret generic db --from-literal=a=b --validate=false",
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
      metadata: {
        ...secret.metadata,
        annotations: {
          [LAST_APPLIED]: "********",
          [K3S_APPLIED]: "********",
          [OPENSHIFT_TOKEN]: "********",
          team: "a",
        },
      },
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

describe("describeSecret", () => {
  it("has the metadata and the keys, and no value anywhere", () => {
    const described = describeSecret({ ...secret, immutable: true, stringData: { a: "hunter2" }, spec: "hunter2" });
    expect(described).toEqual({
      apiVersion: "v1",
      kind: "Secret",
      metadata: { name: "db", namespace: "web", labels: { app: "db" }, annotations: { team: "a" } },
      type: "Opaque",
      immutable: true,
      keys: ["user", "password"],
    });
    expect(secret.metadata.annotations).toHaveProperty([LAST_APPLIED]);
  });
});

describe("assertKeepsSecretKeys", () => {
  it("refuses a manifest without a key that the Secret has, and names it", () => {
    expect(() => assertKeepsSecretKeys({ metadata: {} }, secret)).toThrow(/user, password.*freelens_patch_resource/);
    expect(() => assertKeepsSecretKeys({ data: { user: "eA==" } }, secret)).toThrow(/delete them: password\./);
  });

  it("takes a key of data or stringData, and new ones", () => {
    const manifest = { data: { user: "eA==", more: "eA==" }, stringData: { password: "x" } };
    expect(() => assertKeepsSecretKeys(manifest, secret)).not.toThrow();
    expect(() => assertKeepsSecretKeys({}, { metadata: {} })).not.toThrow();
  });
});

describe("maskSecretInput", () => {
  const args = (...words: string[]) => maskSecretInput("freelens_kubectl", { args: words }).args;

  it("masks the manifest of a Secret, alone or in a list, and leaves the input as it is", () => {
    const input = { manifest: { kind: "List", items: [secret, { kind: "ConfigMap", data: { a: "b" } }] } };
    const original = structuredClone(input);
    const masked = maskSecretInput("freelens_create_resource", input);
    expect(JSON.stringify(masked)).not.toContain("aHVudGVyMg==");
    expect(masked.manifest.items[1]).toEqual({ kind: "ConfigMap", data: { a: "b" } });
    expect(input).toEqual(original);
    expect(maskSecretInput("freelens_update_resource", { manifest: secret }).manifest.data).toEqual({
      user: "********",
      password: "********",
    });
  });

  it("masks the patch of a Secret only", () => {
    const patch = { stringData: { password: "hunter2" } };
    expect(maskSecretInput("freelens_patch_resource", { kind: "Secret", name: "db", patch })).toEqual({
      kind: "Secret",
      name: "db",
      patch: { stringData: { password: "********" } },
    });
    expect(maskSecretInput("freelens_patch_resource", { kind: "Widget", patch })).toEqual({ kind: "Widget", patch });
  });

  it("masks the values in the arguments of kubectl, and keeps the keys", () => {
    expect(args("create", "secret", "generic", "db", "--from-literal=password=hunter=2")).toEqual([
      "create",
      "secret",
      "generic",
      "db",
      "--from-literal=password=********",
    ]);
    expect(args("create", "secret", "generic", "db", "--from-literal", "password=hunter2").at(-1)).toBe(
      "password=********",
    );
    expect(args("create", "secret", "docker-registry", "r", "--docker-password=hunter2").at(-1)).toBe(
      "--docker-password=********",
    );
  });

  it.each([
    [["-p", '{"data":{"a":"hunter2"},"type":"Opaque"}'], '{"data":{"a":"********"},"type":"Opaque"}'],
    [['-p={"data":{"a":"hunter2"}}'], '-p={"data":{"a":"********"}}'],
    [['-p{"data":{"a":"hunter2"}}'], '-p{"data":{"a":"********"}}'],
    [["--patch=data: {a: hunter2}"], '--patch={"data":{"a":"********"}}'],
    [
      ["--type=json", '--patch=[{"op":"replace","path":"/data/a","value":"hunter2"},{"op":"remove","path":"/data/b"}]'],
      '--patch=[{"op":"replace","path":"/data/a","value":"********"},{"op":"remove","path":"/data/b"}]',
    ],
    [["-p", "{hunter2"], "********"],
  ])("masks the patch of kubectl %j", (flags, expected) => {
    expect(args("patch", "secret", "db", ...flags).at(-1)).toBe(expected);
  });

  it("leaves the calls that name no Secret", () => {
    const words = ["create", "configmap", "c", "--from-literal=a=b"];
    expect(args(...words)).toEqual(words);
    expect(args("logs", "-p", "secret/db")).toEqual(["logs", "-p", "secret/db"]);
    expect(maskSecretInput("freelens_kubectl", undefined)).toBeUndefined();
  });

  it("gives a masked description of the call for the approval", () => {
    const input = { args: ["create", "secret", "generic", "db", "--from-literal=a=hunter2"] };
    expect(
      describeApproval("freelens_kubectl", maskSecretInput("freelens_kubectl", input)).proposedValue,
    ).not.toContain("hunter2");
    expect(describeApproval("freelens_secret_values", { name: "db", keys: ["a"] })).toEqual({
      actionTitle: "READ SECRET VALUES",
      proposedValue: { name: "db", keys: ["a"] },
    });
  });
});
