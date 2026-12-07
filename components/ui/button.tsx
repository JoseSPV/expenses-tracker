import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";

const VARIANTS = {
  primary: "border-primary bg-primary text-primary-fg hover:brightness-110",
  outline: "border-border bg-surface text-fg hover:bg-surface-2",
  ghost: "border-transparent bg-transparent text-fg hover:bg-surface-2",
  danger: "border-transparent bg-transparent text-danger hover:bg-danger/10",
} as const;

const SIZES = {
  md: "h-10 px-4 text-sm",
  sm: "h-8 px-3 text-[13px]",
  icon: "size-10 text-base",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Shows a spinner, marks the button busy and blocks a second press. */
  pending?: boolean;
}

export function Button({
  className,
  type = "button",
  variant = "outline",
  size = "md",
  pending = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border font-semibold transition active:translate-y-px",
        pending ? "opacity-75 disabled:cursor-progress" : "disabled:cursor-not-allowed disabled:opacity-40",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}
