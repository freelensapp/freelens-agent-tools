/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { stringify } from "yaml";

/**
 * Remove `metadata.managedFields` from an object, or from every item of an
 * array: it is large and of no use to a model. The argument is not changed.
 */
export function stripManagedFields<T>(resource: T): T {
  if (Array.isArray(resource)) {
    return resource.map((item) => stripManagedFields(item)) as T;
  }
  if (resource && typeof resource === "object" && "metadata" in resource) {
    const { metadata } = resource;
    if (metadata && typeof metadata === "object" && "managedFields" in metadata) {
      const { managedFields: _managedFields, ...rest } = metadata;
      return { ...resource, metadata: rest };
    }
  }
  return resource;
}

/** Serialize an object, or a list of objects, to YAML. */
export function toYaml(value: unknown): string {
  return stringify(value);
}
