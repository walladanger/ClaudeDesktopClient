import * as React from "react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * Icon-only button with a real tooltip.
 *
 * Replaces the native `title=` attribute, which is slow to appear, unstyled,
 * and invisible to keyboard users.
 */
function IconButton({ label, side = "bottom", className, children, ...props }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "halo-press inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg",
            "text-muted-foreground",
            "active:translate-y-[1.5px] active:scale-[0.965]",
            "disabled:pointer-events-none disabled:opacity-40",
            "[&_svg]:size-4 [&_svg]:shrink-0",
            className
          )}
          {...props}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

export { IconButton };
