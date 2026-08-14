import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/**
 * Vertical sidebar tab, for the settings rail.
 *
 * Kept separate from the official tabs.tsx so that file stays byte-identical
 * to upstream and can be re-pulled without losing this variant.
 */
const TabsTriggerRail = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "halo-press flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium",
      "text-muted-foreground outline-none",
      "active:translate-y-[1.5px] active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-ring/50",
      "data-[state=active]:bg-card data-[state=active]:text-foreground",
      "[&_svg]:size-4 [&_svg]:shrink-0",
      className
    )}
    {...props}
  />
));
TabsTriggerRail.displayName = "TabsTriggerRail";

export { TabsTriggerRail };
