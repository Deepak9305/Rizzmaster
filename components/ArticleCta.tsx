interface ArticleCtaProps {
  compact?: boolean;
  webOnly?: boolean;
}

export default function ArticleCta({ compact = false, webOnly = false }: ArticleCtaProps) {
  const logo = (
    <img
      src="/rizz-master-logo.webp"
      alt="Rizz Master"
      width="256"
      height="256"
      loading="lazy"
      decoding="async"
      className="aspect-square w-full rounded-2xl ring-1 ring-pink-200/30 shadow-[0_6px_32px_rgba(236,72,153,0.3)]"
    />
  );
  const button = (
    <a href="/" className="inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-gradient-to-r from-pink-600 to-rose-500 px-6 py-3 text-base font-bold text-white shadow-[0_5px_20px_rgba(236,72,153,0.25)] transition-shadow hover:shadow-[0_5px_26px_rgba(236,72,153,0.5)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pink-200">
      Try Rizz Master free
      <span aria-hidden="true" className="text-xl leading-none">→</span>
    </a>
  );

  if (webOnly) {
    return (
      <div className="mt-8 flex items-center gap-4">
        <div className="w-14 shrink-0">{logo}</div>
        {button}
      </div>
    );
  }

  return (
    <section
      className={`grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-4 rounded-3xl border border-pink-300/25 sm:gap-x-7 ${compact ? 'my-2 p-5 sm:p-6' : 'mt-16 p-5 sm:p-8'}`}
      style={{ background: 'radial-gradient(ellipse at top left, #521c46, transparent 65%), linear-gradient(120deg, #211021, #171128)' }}
    >
      <div className="w-16 sm:row-span-3 sm:w-28 md:w-32">{logo}</div>
      <h2 className="text-xl font-bold leading-tight tracking-tight text-white sm:text-2xl md:text-3xl">
        What should you text back?
      </h2>
      <p className="col-span-2 text-base leading-7 text-white/85 sm:col-span-1">
        Paste a message or upload a chat screenshot. Get three replies to choose from for free, no sign-up needed.
      </p>
      <div className="col-span-2 grid sm:col-span-1 sm:justify-start">{button}</div>
    </section>
  );
}
