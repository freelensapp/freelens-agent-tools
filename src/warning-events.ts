/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { z } from "zod";

import type { KubeRequests } from "./kube-client.js";

const EVENT_CAP = 50;

export const warningEventsSchema = {
  namespace: z.string().optional().describe("Namespace to scope the query. Omit to scan all namespaces."),
};

const warningEventsInput = z.object(warningEventsSchema);
export type WarningEventsInput = z.infer<typeof warningEventsInput>;

/** The slice of the Kubernetes client the warning-events tool needs. */
export type WarningEventsClient = Pick<KubeRequests, "list">;

/** The fields of a core/v1 Event the tool reads. */
interface CoreV1Event {
  metadata?: { namespace?: string; creationTimestamp?: string };
  involvedObject?: { kind?: string; name?: string; namespace?: string };
  reason?: string;
  message?: string;
  count?: number;
  lastTimestamp?: string | null;
  /** The repetitions of an event of the newer events API, which has no `count` and no `lastTimestamp`. */
  series?: { count?: number; lastObservedTime?: string };
  eventTime?: string | null;
  firstTimestamp?: string | null;
}

/** When an event was last seen, as the API server wrote it. */
function lastSeen(event: CoreV1Event): string | undefined {
  return (
    event.lastTimestamp ||
    event.series?.lastObservedTime ||
    event.eventTime ||
    event.firstTimestamp ||
    event.metadata?.creationTimestamp
  );
}

/** The same as a number, used for recency sorting. */
function eventTime(event: CoreV1Event): number {
  const value = lastSeen(event);
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatEvent(event: CoreV1Event): string {
  const namespace = event.metadata?.namespace ?? event.involvedObject?.namespace ?? "-";
  const object = [event.involvedObject?.kind, event.involvedObject?.name].filter(Boolean).join("/") || "-";
  const reason = event.reason ?? "-";
  const total = event.count ?? event.series?.count;
  const count = total && total > 1 ? ` (x${total})` : "";
  const message = (event.message ?? "").trim();
  return `- ${lastSeen(event) ?? "unknown time"} [${namespace}] ${object}: ${reason}${count} - ${message}`;
}

/**
 * List `type=Warning` events with the time each was last seen, most recent
 * first, capped to {@link EVENT_CAP}.
 * A cluster health signal for questions like "what pods are failing and why?".
 */
export async function runWarningEvents(client: WarningEventsClient, input: WarningEventsInput): Promise<string> {
  const { namespace } = input;
  const fieldSelector = "type=Warning";

  const list = await client.list({ apiVersion: "v1", kind: "Event", namespace, fieldSelector });

  const items = (Array.isArray(list.items) ? list.items : []) as CoreV1Event[];
  if (items.length === 0) {
    return `No warning events found${namespace ? ` in namespace "${namespace}"` : ""}.`;
  }

  const sorted = [...items].sort((a, b) => eventTime(b) - eventTime(a));
  const truncated = sorted.length > EVENT_CAP;
  const page = truncated ? sorted.slice(0, EVENT_CAP) : sorted;

  const header = `${sorted.length} warning event(s)${namespace ? ` in namespace "${namespace}"` : " across all namespaces"}, by the time each was last seen:`;
  const body = page.map(formatEvent).join("\n");
  const note = truncated ? `\n... showing the ${EVENT_CAP} most recent of ${sorted.length}.` : "";
  return `${header}\n${body}${note}`;
}
