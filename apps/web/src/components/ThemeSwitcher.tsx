"use client";

import * as React from "react";
import { Palette } from "lucide-react";
import { APP_THEMES, type AppThemeId } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useAppTheme } from "./ThemeProvider";

export interface ThemeSwitcherProps {
  variant?: "compact" | "cards";
  className?: string;
}

export function ThemeSwitcher({
  variant = "compact",
  className,
}: ThemeSwitcherProps) {
  const { theme, setTheme } = useAppTheme();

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
                "flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                active
                  ? "border-primary bg-accent/60"
                  : "border-border bg-card hover:bg-muted/50"
              )}
            >
              <div className="mt-0.5 flex shrink-0 overflow-hidden rounded-md border border-border">
                <span
                  className="h-6 w-2.5"
                  style={{ backgroundColor: option.sidebarHex }}
                  aria-hidden="true"
                />
                <span
                  className="h-6 w-4"
                  style={{ backgroundColor: option.swatchHex }}
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {option.label}
                </p>
                <p className="text-xs text-muted-foreground">
                  {option.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1",
        className
      )}
      role="group"
      aria-label="Pilih tema tampilan"
    >
      <Palette
        className="mx-1 h-3.5 w-3.5 shrink-0 text-muted-foreground"
        strokeWidth={1.75}
      />
      {APP_THEMES.map((option) => {
        const active = theme === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => setTheme(option.id as AppThemeId)}
            aria-pressed={active}
            title={`${option.label} — ${option.description}`}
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