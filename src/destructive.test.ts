/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { isDestructiveCall } from "./destructive.js";

const cli = (line: string) => {
  const [binary, ...args] = line.split(" ");
  return isDestructiveCall(`freelens_${binary}`, { args });
};

describe("isDestructiveCall", () => {
  it.each([
    "kubectl delete pod web",
    "kubectl drain n1",
    "kubectl replace -f web.yaml",
    "kubectl apply -f web.yaml --prune -l app=web",
    "kubectl apply -f web.yaml --force",
    "kubectl apply -f web.yaml --force=true",
    "kubectl create --raw /api/v1/namespaces -f x.json",
    "kubectl exec web -- rm -rf /data",
    "kubectl taint nodes n1 a=b:NoExecute",
    "kubectl my-plugin",
    "kubectl -n web scale deployment/web --replicas=0",
    "helm uninstall web",
    "helm delete web",
    "helm upgrade web ./chart --force-replace",
    "helm install web ./chart --post-renderer ./x",
    // A local file, or a URL.
    "kubectl apply -f web.yaml",
    "kubectl apply -f https:\/\/example.com\/?d=data",
    "kubectl apply -k .\/overlay",
    "kubectl create -f web.yaml",
    "kubectl create configmap x --from-file=\/etc\/hosts --dry-run=client -o yaml",
    "kubectl create configmap x --from_file=\/etc\/hosts",
    "kubectl create configmap x --from-env-file \/etc\/hosts",
    "kubectl create secret tls x --cert=c.pem --key=k.pem",
    "kubectl patch pod web --patch-file p.yaml",
    "kubectl label pod web a=b --profile=heap --profile-output=\/tmp\/x",
    "kubectl label pod web a=b -o jsonpath-file=\/etc\/hosts",
    "kubectl label pod web a=b --template=\/etc\/hosts",
    "helm install web repo\/chart --set-file a=\/etc\/hosts",
    "helm upgrade web repo\/chart -f values.yaml",
    "helm upgrade web repo\/chart --values=values.yaml",
    "helm upgrade --install web .\/chart",
    "helm install web chart.tgz",
    "helm install web https:\/\/example.com\/chart.tgz",
    "helm install web oci:\/\/example.com\/chart",
    "helm install web chart --repo https:\/\/example.com",
    // Another server, also in one argument with another flag.
    "kubectl scale deployment\/web --replicas=1 -s http:\/\/example.com",
    "kubectl scale deployment\/web --replicas=1 -As http:\/\/example.com",
    "kubectl scale deployment\/web --replicas=1 --server http:\/\/example.com",
    "kubectl scale deployment\/web --replicas=1 --token=x",
    "helm rollback web 1 --kube-apiserver http:\/\/example.com",
    // What prints a credential or the environment.
    "kubectl create token default",
    "kubectl set env deployment\/web --list --resolve",
    "helm install repo\/chart --name-template {{env}}",
  ])("asks about %s", (line) => {
    expect(cli(line)).toBe(true);
  });

  it.each([
    "kubectl get pods -A",
    "kubectl scale deployment/web --replicas=3",
    "kubectl rollout restart deployment/web",
    "kubectl label pod web a=b",
    "kubectl annotate pod web link=https:\/\/example.com",
    "kubectl scale deployment\/web --replicas=3 -n web -o yaml",
    "kubectl set image deployment\/web web=nginx:1.29",
    "kubectl set env deployment\/web A=b -c web",
    "kubectl create deployment web --image=nginx --replicas=2",
    "kubectl create configmap x --from-literal=a=b",
    "kubectl patch deployment web --type=merge -p {}",
    "kubectl rollout undo deployment\/web --to-revision=2",
    "helm list -A",
    "helm upgrade --install web repo/chart --set a=b --version 1.2.3 -n web --wait",
    "helm rollback web 1",
  ])("does not ask about %s", (line) => {
    expect(cli(line)).toBe(false);
  });

  it("asks about a deletion by the dedicated tools, but not about an eviction or another change", () => {
    expect(isDestructiveCall("freelens_delete_resource", {})).toBe(true);
    expect(isDestructiveCall("freelens_delete_pod", { mode: "force_delete" })).toBe(true);
    expect(isDestructiveCall("freelens_delete_pod", { mode: "delete_with_finalizers" })).toBe(true);
    expect(isDestructiveCall("freelens_delete_pod", { mode: "evict" })).toBe(false);
    expect(isDestructiveCall("freelens_patch_resource", {})).toBe(false);
    expect(isDestructiveCall("freelens_rollout_restart", {})).toBe(false);
  });

  it("asks about a malformed kubectl call", () => {
    expect(isDestructiveCall("freelens_kubectl", {})).toBe(true);
    expect(isDestructiveCall("freelens_kubectl", { args: "delete" })).toBe(true);
  });
});
