import * as React from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Label + control + optional hint. The shape every settings row needs. */
function Field({ label, hint, htmlFor, className, children }) {
  return (
    <div className={cn("flex-1 space-y-1.5", className)}>
      {label && <Label htmlFor={htmlFor}>{label}</Label>}
      {children}
      {hint && <p className="text-[11.5px] leading-snug text-faint">{hint}</p>}
    </div>
  );
}

/** Title + description on the left, control on the right. */
function SettingRow({ title, description, children, className }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 border-b border-border/60 py-3", className)}>
      <div className="min-w-0">
        <div className="text-sm font-semibold">{title}</div>
        {description && <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>}
      </div>
      {children}
    </div>
  );
}

function SectionHeading({ children, className }) {
  return (
    <div className={cn("mb-2 text-[11px] font-bold uppercase tracking-wider text-faint", className)}>{children}</div>
  );
}

export { Field, SettingRow, SectionHeading };
