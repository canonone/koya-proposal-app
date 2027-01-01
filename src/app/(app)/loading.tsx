import { Skeleton } from "@/components/ui/Skeleton";

/** Shown while any signed-in page loads. Pages with their own Suspense fallbacks show those instead. */
export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-11" />
      <Skeleton className="h-64" />
    </div>
  );
}
