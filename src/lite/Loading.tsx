import { Loader2 } from "lucide-react";

export function Loading() {
  return (
    <div className="flex h-full items-center justify-center text-zinc-500">
      <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
    </div>
  );
}
