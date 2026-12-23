# @freelensapp/agent-tools

[![Home](https://img.shields.io/badge/%F0%9F%8F%A0-freelens.app-02a7a0)](https://freelens.app)
[![GitHub](https://img.shields.io/github/stars/freelensapp/freelens?style=flat&label=GitHub%20%E2%AD%90)](https://github.com/freelensapp/freelens)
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

## Installation

```sh
pnpm add -D @freelensapp/agent-tools
```

Bundle it into the main entry of the extension, as any other library.

## Usage

```ts
import { ensureClusterConnected, stripManagedFields, toYaml } from "@freelensapp/agent-tools";

ensureClusterConnected(clusterId);

const text = toYaml(stripManagedFields(resource));
```

- `ensureClusterConnected(clusterId)` throws an error with a message for the
  model when the cluster is not registered in Freelens or not connected.
- `stripManagedFields(resource)` returns a resource, or a list of them, without
  `metadata.managedFields`.
- `toYaml(value)` serializes a resource, or a list of them, to YAML.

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
