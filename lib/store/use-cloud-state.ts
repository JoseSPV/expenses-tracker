"use client";

import { useSyncExternalStore } from "react";
import type { CloudState } from "@/lib/books/cloud-book";
import { getCloudState, getServerCloudState, subscribe } from "./app-store";

/** Loading and saving state of the signed-in book. Null without a session. */
export function useCloudState(): CloudState | null {
  return useSyncExternalStore(subscribe, getCloudState, getServerCloudState);
}
