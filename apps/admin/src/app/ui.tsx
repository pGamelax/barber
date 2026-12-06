"use client";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className={`mx-auto w-full px-6 py-10 ${wide ? "max-w-5xl" : "max-w-md"}`}>
      <div className="mb-8 flex items-center gap-2">
        <span className="flex gap-[3px]" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="block h-4 w-1 -skew-x-[20deg] rounded-[1px] bg-accent" />
          ))}
        </span>
        <span className="text-xs font-bold uppercase tracking-[0.16em] text-cream">Barber · Admin</span>
      </div>
      {children}
    </main>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <h1 className="font-display text-3xl text-cream">{children}</h1>;
}

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-cream">{label}</span>
      <input
        {...props}
        className="h-12 rounded-[10px] border border-line-strong bg-surface px-4 text-base text-cream outline-none focus:border-2 focus:border-accent focus:px-[15px]"
      />
    </label>
  );
}

export function Button({ variant = "primary", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" }) {
  const styles =
    variant === "primary"
      ? "bg-accent text-on-accent border-accent hover:opacity-90"
      : "bg-transparent text-cream border-line-strong hover:border-accent";
  return (
    <button
      {...props}
      className={`h-12 rounded-[10px] border px-6 text-[15px] font-semibold disabled:opacity-50 ${styles} ${props.className ?? ""}`}
    />
  );
}

export function Alert({ tone = "error", children }: { tone?: "error" | "info"; children: ReactNode }) {
  const c = tone === "error" ? "bg-danger-soft text-danger" : "bg-raised text-soft";
  return (
    <p role="alert" className={`rounded-[10px] px-4 py-3 text-sm ${c}`}>
      {children}
    </p>
  );
}
