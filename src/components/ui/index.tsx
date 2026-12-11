/** Grundbausteine im shadcn/ui-Stil (Radix darunter), auf Mortels Farben abgestimmt. */
import { cva, type VariantProps } from "class-variance-authority";
import { Check, ChevronDown, X } from "lucide-react";
import { Dialog as D, DropdownMenu as M, Popover as P, Select as S, Switch as Sw, Tooltip as T } from "radix-ui";
import { forwardRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/* Button */
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-[0.93rem] font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-default select-none",
  {
    variants: {
      variant: {
        primary: "bg-acc text-[#1f1e1d] hover:brightness-110",
        secondary: "bg-hover text-ink border border-line hover:bg-press",
        ghost: "text-mute hover:text-ink hover:bg-hover",
        danger: "text-bad hover:bg-[#3a2a28]",
      },
      size: { sm: "h-7 px-2.5 text-[0.86rem]", md: "h-9 px-3.5", icon: "h-8 w-8 p-0", iconSm: "h-7 w-7 p-0" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);
export const Button = forwardRef<HTMLButtonElement, ComponentProps<"button"> & VariantProps<typeof buttonVariants>>(
  ({ className, variant, size, ...p }, ref) => <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...p} />,
);

/* Eingabefelder */
export const Input = forwardRef<HTMLInputElement, ComponentProps<"input">>(({ className, ...p }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-9 w-full rounded-[10px] bg-side border border-line px-3 text-ink placeholder:text-dim outline-none focus:border-[color-mix(in_srgb,var(--acc)_60%,#3a3936)]",
      className,
    )}
    {...p}
  />
));
export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<"textarea">>(({ className, ...p }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-[10px] bg-side border border-line px-3 py-2 text-ink placeholder:text-dim outline-none resize-none focus:border-[color-mix(in_srgb,var(--acc)_60%,#3a3936)]",
      className,
    )}
    {...p}
  />
));

/* Schalter */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <Sw.Root
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      className="relative h-[22px] w-[38px] shrink-0 rounded-full bg-line data-[state=checked]:bg-acc transition-colors"
    >
      <Sw.Thumb className="block h-4 w-4 translate-x-[3px] rounded-full bg-ink transition-transform data-[state=checked]:translate-x-[19px]" />
    </Sw.Root>
  );
}

/* Dialog */
export function Dialog({
  open,
  onOpenChange,
  children,
  className,
  title,
  hideClose,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  children: ReactNode;
  className?: string;
  title: string;
  hideClose?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <D.Content
          aria-describedby={undefined}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-bg shadow-[0_30px_80px_#000c] outline-none animate-pop",
            className,
          )}
        >
          <D.Title className="sr-only">{title}</D.Title>
          {children}
          {!hideClose && (
            <D.Close className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-mute hover:bg-hover hover:text-ink" aria-label="Schließen">
              <X size={18} />
            </D.Close>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/* Popover */
export function Popover({ trigger, children, align = "start", className }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" | "center"; className?: string }) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content align={align} sideOffset={6} className={cn("z-50 rounded-xl border border-line bg-pop p-2 shadow-[0_14px_40px_#0008] animate-pop", className)}>
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

/* Auswahl */
export function Select<V extends string>({
  value,
  onChange,
  options,
  placeholder,
  className,
}: {
  value: V | "";
  onChange: (v: V) => void;
  options: { value: V; label: ReactNode }[];
  placeholder?: string;
  className?: string;
}) {
  return (
    <S.Root value={value || undefined} onValueChange={(v) => onChange(v as V)}>
      <S.Trigger className={cn("inline-flex h-8 min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border border-line bg-side px-2.5 text-[0.9rem] text-ink outline-none data-[placeholder]:text-dim", className)}>
        <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">
          <S.Value placeholder={placeholder} />
        </span>
        <S.Icon className="shrink-0">
          <ChevronDown size={14} className="text-dim" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="z-[60] min-w-[var(--radix-select-trigger-width)] rounded-xl border border-line bg-pop p-1 shadow-[0_14px_40px_#0008]">
          <S.Viewport>
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className="relative flex cursor-default items-center rounded-lg py-1.5 pl-7 pr-3 text-[0.9rem] text-mute outline-none data-[highlighted]:bg-hover data-[highlighted]:text-ink">
                <S.ItemIndicator className="absolute left-2">
                  <Check size={13} />
                </S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

/* Menü */
export function Menu({ trigger, items, footer }: { trigger: ReactNode; items: ({ label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode } | "sep")[]; footer?: ReactNode }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align="end" sideOffset={4} className="z-50 min-w-[180px] rounded-xl border border-line bg-pop p-1 shadow-[0_14px_40px_#0008] animate-pop">
          {items.map((it, i) =>
            it === "sep" ? (
              <M.Separator key={i} className="my-1 h-px bg-line" />
            ) : (
              <M.Item
                key={i}
                onSelect={it.onSelect}
                className={cn(
                  "flex cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-[0.9rem] outline-none data-[highlighted]:bg-hover",
                  it.danger ? "text-bad" : "text-mute data-[highlighted]:text-ink",
                )}
              >
                {it.icon}
                {it.label}
              </M.Item>
            ),
          )}
          {footer}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

/* Tooltip */
export function Tip({ text, children, side = "top" }: { text: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <T.Root delayDuration={250}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="z-[70] max-w-[260px] rounded-lg border border-line bg-pop px-2.5 py-1.5 text-[0.82rem] text-ink shadow-[0_8px_24px_#0008]">
          {text}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
export const TipProvider = T.Provider;

/* Kleinkram */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[5px] bg-line px-1.5 py-px font-sans text-[0.78rem] text-mute">{children}</kbd>;
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "grid h-[17px] w-[17px] shrink-0 place-items-center rounded-[5px] border-[1.5px] transition-colors",
        checked ? "border-acc bg-acc text-[#1f1e1d]" : "border-dim hover:border-mute",
      )}
    >
      {checked && <Check size={12} strokeWidth={3} />}
    </button>
  );
}
