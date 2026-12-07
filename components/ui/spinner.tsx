import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/** Decorative spinner. Pair it with text or `aria-busy` so the wait is announced. */
export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <LoaderCircle aria-hidden size={size} className={cn("shrink-0 animate-spin motion-reduce:animate-none", className)} />;
}
