interface ArticleCtaProps {
  compact?: boolean;
  webOnly?: boolean;
}

export default function ArticleCta({ compact = false, webOnly = false }: ArticleCtaProps) {
  const button = (
    <a href="/" className="inline-flex rounded-full bg-pink-500 px-6 py-3 text-sm font-bold text-white hover:bg-pink-400">
      Try Rizz Master free
    </a>
  );

  if (webOnly) return <div className="mt-8">{button}</div>;

  return (
    <section className={`rounded-3xl border border-pink-300/15 bg-gradient-to-br from-pink-500/15 to-purple-500/10 ${compact ? 'my-2 p-6' : 'mt-16 p-7 md:p-9'}`}>
      <h2 className="text-2xl font-bold text-white">What should you text back?</h2>
      <p className="mt-3 mb-5 max-w-xl text-base leading-7 text-white/80">
        Paste a message or upload a chat screenshot. Get three replies to choose from for free, no sign-up needed.
      </p>
      {button}
    </section>
  );
}
