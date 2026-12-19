"use client";

import * as React from "react";
import { Check, ChevronDown, Palette } from "lucide-react";
import { APP_THEMES, type AppThemeId } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useAppTheme } from "./ThemeProvider";

export interface ThemeSwitcherProps {
  variant?: "dropdown" | "compact" | "cards";
  className?: string;
}

export function ThemeSwitcher({
  variant = "dropdown",
  className,
}: ThemeSwitcherProps) {
  const { theme, setTheme } = useAppTheme();
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const activeOption =
    APP_THEMES.find((option) => option.id === theme) ?? APP_THEMES[0];

  React.useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (variant === "cards") {
    return (
      <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-3", className)}>
        {APP_THEMES.map((option) => {
          const active = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setTheme(option.id)}
              aria-pressed={active}
              className={cn(
                "flex items-start gap-3 border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                active
                  ? "border-primary bg-accent/60"
                  : "border-border bg-card hover:bg-muted/50"
              )}
              style={{ borderRadius: "var(--modal-radius)" }}
            >
              <div
                className="mt-0.5 flex shrink-0 overflow-hidden border border-border"
                style={{ borderRadius: option.previewRadius }}
              >
                <span
                  className="h-7 w-2.5"
                  style={{ backgroundColor: option.sidebarHex }}
                  aria-hidden="true"
                />
                <span
                  className="h-7 w-4"
                  style={{ backgroundColor: option.swatchHex }}
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    {option.label}
                  </p>
                  {active ? (
                    <Check className="h-4 w-4 shrink-0 text-primary" />
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  {option.description}
                </p>
                <p className="mt-1 text-[10px] font-medium text-muted-foreground/80">
                  {option.styleSummary}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1",
          className
        )}
        role="group"
        aria-label="Pilih tema tampilan"
      >
        <Palette className="mx-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        {APP_THEMES.map((option) => {
          const active = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setTheme(option.id as AppThemeId)}
              aria-pressed={active}
              title={`${option.label} — ${option.styleSummary}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                active
                  ? "bg-muted text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/10"
                style={{ backgroundColor: option.swatchHex }}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{option.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tema tampilan: ${activeOption.label}`}
        title={`Ganti Tema (${activeOption.label} — ${activeOption.styleSummary})`}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
          open && "border-primary/40 bg-muted"
        )}
        style={{ borderRadius: "var(--btn-radius)" }}
      >
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
          style={{ backgroundColor: activeOption.swatchHex }}
          aria-hidden="true"
        />
        <span className="hidden sm:inline">{activeOption.label}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180"
          )}
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Pilih tema tampilan"
          className="crm-modal-panel absolute end-0 top-[calc(100%+8px)] z-50 w-72 border border-border bg-popover p-1.5 text-popover-foreground animate-fade-in"
        >
          <div className="flex items-center gap-1.5 px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Palette className="h-3.5 w-3.5" />
            <span>Tema & Gaya UI</span>
          </div>
          <div className="space-y-0.5">
            {APP_THEMES.map((option) => {
              const active = theme === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setTheme(option.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-start gap-2.5 px-2.5 py-2 text-left transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-muted"
                  )}
                  style={{ borderRadius: "var(--btn-radius)" }}
                >
                  <div
                    className="mt-0.5 flex shrink-0 overflow-hidden border border-border"
                    style={{ borderRadius: option.previewRadius }}
                    aria-hidden="true"
                  >
                    <span
                      className="h-7 w-2.5"
                      style={{ backgroundColor: option.sidebarHex }}
                    />
                    <span
                      className="h-7 w-4"
                      style={{ backgroundColor: option.swatchHex }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">
                        {option.label}
                      </span>
                      {active ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                      ) : null}
                    </div>
                    <p
                      className={cn(
                        "truncate text-[11px]",
                        active
                          ? "text-accent-foreground/80"
                          : "text-muted-foreground"
                      )}
                    >
                      {option.description}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 text-[10px] font-medium",
                        active
                          ? "text-accent-foreground/75"
                          : "text-muted-foreground/80"
                      )}
                    >
                      {option.styleSummary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}