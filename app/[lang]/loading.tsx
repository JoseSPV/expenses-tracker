import { ViewSkeleton } from "@/components/ui/view-skeleton";

/** Shown at once on every section change while the server prepares the next screen. */
export default function Loading() {
  return <ViewSkeleton />;
}
