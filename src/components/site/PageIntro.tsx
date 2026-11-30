import type { ReactNode } from "react";

export function PageIntro({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-5xl px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <p className="animate-fade-up text-xs font-bold uppercase tracking-[0.4em] text-gold">
        {eyebrow}
      </p>
      <h1
        className="animate-fade-up hero-title mt-3 text-balance font-display text-5xl font-black uppercase leading-[0.9] md:text-7xl"
        style={{ animationDelay: "80ms" }}
      >
        {title}
      </h1>
      <div className="animate-fade-up mt-10" style={{ animationDelay: "160ms" }}>
        {children}
      </div>
    </section>
  );
}

export function ComingSoonPanel({ text }: { text: string }) {
  return (
    <div className="glass-obsidian rounded-2xl border border-white/12 p-6 md:p-8">
      <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-electric">Coming soon</p>
      <p className="mt-3 text-base leading-relaxed text-muted-foreground md:text-lg">{text}</p>
    </div>
  );
}
