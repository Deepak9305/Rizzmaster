import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { RIZZLINE_SCHEMA, RIZZLINE_SEO } from './rizzline/pageContent';

import { LEGAL_LINKS } from '../services/legalLinks';
import { BLOG_POSTS, EDITORIAL_AUTHORS, getBlogPost, PLAY_STORE_URL, type BlogPost } from '../services/marketingContent';
import { MARKETING_LEGAL_PAGES, type MarketingLegalPageKey } from '../services/marketingLegal';
import { MARKETING_HOME_PATH, normalizeMarketingPath } from '../services/marketingRoutes';
import { getRelatedGuideSlugs, PICKUP_LINE_GUIDE_SLUGS, getArticlePromotionLayout } from '../services/editorialDiscovery';

const RizzlinePage = lazy(() => import('./rizzline/RizzlinePage'));

type MarketingRoute =
  | { kind: 'home' | 'blog' | 'privacy' | 'terms' | 'support' | 'rizzline' }
  | { kind: 'article'; slug: string }
  | { kind: 'not-found' };

const getRoute = (pathname: string): MarketingRoute => {
  const path = normalizeMarketingPath(pathname).toLowerCase();

  if (path === MARKETING_HOME_PATH) return { kind: 'home' };
  if (path === '/blog') return { kind: 'blog' };
  if (path === '/rizzline-pickup-lines') return { kind: 'rizzline' };
  if (path === '/privacy') return { kind: 'privacy' };
  if (path === '/terms') return { kind: 'terms' };
  if (path === '/support') return { kind: 'support' };
  if (path.startsWith('/blog/')) {
    const slug = path.slice('/blog/'.length);
    return slug ? { kind: 'article', slug } : { kind: 'blog' };
  }

  return { kind: 'not-found' };
};

const setMeta = (name: string, content: string, property = false) => {
  const selector = property ? `meta[property="${name}"]` : `meta[name="${name}"]`;
  let tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!tag) {
    tag = document.createElement('meta');
    if (property) tag.setAttribute('property', name);
    else tag.setAttribute('name', name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
};

const ADSENSE_CLIENT = 'ca-pub-7381421031784616';
const ADSENSE_SCRIPT_ID = 'rizzmaster-adsense-script';

const useEditorialAds = (enabled: boolean) => {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    if (!enabled) {
      document.getElementById(ADSENSE_SCRIPT_ID)?.remove();
      return undefined;
    }

    let script = document.getElementById(ADSENSE_SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = ADSENSE_SCRIPT_ID;
      script.async = true;
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
      script.crossOrigin = 'anonymous';
      document.head.appendChild(script);
    }

    return () => document.getElementById(ADSENSE_SCRIPT_ID)?.remove();
  }, [enabled]);
};

const updateSeo = (route: MarketingRoute) => {
  const post = route.kind === 'article' ? getBlogPost(route.slug) : undefined;
  const editorialAuthor = post?.author ? EDITORIAL_AUTHORS[post.author] : undefined;
  const legalPage = route.kind === 'privacy' || route.kind === 'terms' || route.kind === 'support'
    ? MARKETING_LEGAL_PAGES[route.kind]
    : undefined;
  const title = route.kind === 'rizzline' ? RIZZLINE_SEO.title : post
    ? `${post.seoTitle || post.title} | Rizz Master`
    : route.kind === 'blog'
      ? 'Rizz Master Blog | Better texts, better dates'
      : route.kind === 'privacy'
        ? 'Privacy Policy | Rizz Master'
        : route.kind === 'terms'
          ? 'Terms of Service | Rizz Master'
          : route.kind === 'support'
            ? 'Support | Rizz Master'
            : 'Rizz Master | Never run out of replies again';
  const description = (route.kind === 'rizzline' ? RIZZLINE_SEO.description : post?.description)
    || legalPage?.intro
    || (route.kind === 'blog'
      ? 'Practical texting, dating app, opener, and profile advice for better conversations.'
      : route.kind === 'privacy'
        ? 'Read the Rizz Master privacy policy and learn how account and product data are handled.'
        : route.kind === 'terms'
          ? 'Read the Rizz Master terms of service for using the AI dating assistant.'
          : route.kind === 'support'
            ? 'Get help with Rizz Master, subscriptions, credits, account deletion, and feature requests.'
            : 'Rizz Master helps you create flirty replies, dating bios, openers, and conversation starters in seconds.');
  const keywords = route.kind === 'rizzline' ? 'pickup lines, rizz lines, funny pickup lines, smooth pickup lines, romantic pickup lines, cheesy pickup lines, nerdy pickup lines' : post?.keywords.join(', ') || 'dating advice, texting advice, dating app openers, dating bios, AI dating assistant';
  const isIndexableRoute = route.kind === 'home' || route.kind === 'blog' || route.kind === 'rizzline' || Boolean(post) || Boolean(legalPage);

  document.title = title;
  if (route.kind === 'rizzline') setMeta('viewport', 'width=device-width, initial-scale=1.0');
  setMeta('robots', isIndexableRoute ? 'index,follow' : 'noindex,nofollow');
  setMeta('description', description);
  setMeta('keywords', keywords);
  setMeta('og:title', title, true);
  setMeta('og:description', description, true);
  setMeta('og:type', post ? 'article' : 'website', true);
  const canonicalUrl = `${LEGAL_LINKS.baseUrl}${normalizeMarketingPath(window.location.pathname)}`;
  setMeta('og:url', canonicalUrl, true);
  const socialImage = post?.image ? `${LEGAL_LINKS.baseUrl}${post.image}` : `${LEGAL_LINKS.baseUrl}/logo.png`;
  setMeta('og:image', socialImage, true);
  setMeta('twitter:card', 'summary_large_image');
  setMeta('twitter:title', title);
  setMeta('twitter:description', description);
  setMeta('twitter:image', socialImage);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = canonicalUrl;

  const existingSchema = document.head.querySelector('#rizzmaster-seo-schema');
  existingSchema?.remove();
  const schema = document.createElement('script');
  schema.id = 'rizzmaster-seo-schema';
  schema.type = 'application/ld+json';
  schema.textContent = JSON.stringify(route.kind === 'rizzline' ? RIZZLINE_SCHEMA : post ? {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updatedAt,
    keywords: post.keywords.join(', '),
    articleSection: post.category,
    ...(post.image ? { image: `${LEGAL_LINKS.baseUrl}${post.image}` } : {}),
    author: editorialAuthor
      ? { '@type': 'Organization', name: `${editorialAuthor.name} - ${editorialAuthor.role}`, description: editorialAuthor.bio }
      : { '@type': 'Organization', name: 'Rizz Master' },
    publisher: { '@type': 'Organization', name: 'Rizz Master' },
    mainEntityOfPage: `${LEGAL_LINKS.baseUrl}/blog/${post.slug}`
  } : {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Rizz Master',
    applicationCategory: 'LifestyleApplication',
    operatingSystem: 'Android',
    description: 'AI-powered dating replies, bios, openers, and conversation starters.',
    url: LEGAL_LINKS.baseUrl,
    downloadUrl: PLAY_STORE_URL,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
  });
  document.head.appendChild(schema);
};

const PlayStoreButton: React.FC<{
  variant?: 'primary' | 'secondary';
  label?: string;
  supportText?: string;
  compact?: boolean;
  className?: string;
}> = ({
  variant = 'primary',
  label = 'Get it on Google Play',
  supportText = 'Free daily credits - Android app',
  compact = false,
  className = ''
}) => (
  <a
    href={PLAY_STORE_URL}
    target="_blank"
    rel="noreferrer"
    aria-label={label}
    className={`group inline-flex items-center justify-center gap-3 rounded-2xl px-4 py-3 transition-all duration-300 active:scale-[0.98] ${compact ? 'min-w-[158px]' : 'min-w-[214px]'} ${variant === 'primary'
      ? 'marketing-cta-primary text-white shadow-[0_16px_50px_rgba(236,72,153,0.24)] hover:-translate-y-0.5 hover:shadow-[0_20px_60px_rgba(236,72,153,0.34)]'
      : 'border border-white/15 bg-white/[0.06] text-white/80 hover:-translate-y-0.5 hover:border-white/30 hover:bg-white/10 hover:text-white'
      } ${className}`}
  >
    <span className={`flex shrink-0 items-center justify-center rounded-xl border border-white/20 bg-black/15 ${compact ? 'h-8 w-8' : 'h-10 w-10'}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className={compact ? 'h-5 w-5' : 'h-6 w-6'} fill="none">
        <path d="M3.5 3.7 13.1 12 3.5 20.3V3.7Z" fill="#4ADE80" />
        <path d="m13.1 12 2.6-2.25 3.55 2.04c.74.43.74 1.5 0 1.93l-3.55 2.04L13.1 12Z" fill="#FACC15" />
        <path d="m3.5 3.7 12.2 6.05L13.1 12 3.5 3.7Z" fill="#F472B6" />
        <path d="m3.5 20.3 12.2-6.05L13.1 12l-9.6 8.3Z" fill="#C084FC" />
      </svg>
    </span>
    <span className="min-w-0 text-left">
      <span className={`block truncate font-black leading-tight ${compact ? 'text-xs' : 'text-sm'}`}>{label}</span>
      {supportText && <span className={`mt-1 block truncate font-medium leading-tight text-white/60 ${compact ? 'text-[9px]' : 'text-[10px]'}`}>{supportText}</span>}
    </span>
    <span className="text-white/60 transition-transform group-hover:translate-x-1" aria-hidden="true">→</span>
  </a>
);

const MarketingNav: React.FC<{ navigate: (path: string) => void; webOnly?: boolean }> = ({ navigate, webOnly }) => (
  <header className="relative z-20 border-b border-white/[0.07] bg-black/30 backdrop-blur-xl">
    <div className="marketing-container flex h-20 items-center justify-between gap-6">
      <button onClick={() => navigate(MARKETING_HOME_PATH)} className="flex items-center gap-3 text-left" aria-label="Rizz Master home">
        <span className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-pink-300/25 bg-gradient-to-br from-pink-500/25 to-purple-500/25 shadow-[0_0_30px_rgba(236,72,153,0.2)]">
          <img src="/logo.png" alt="" className="h-8 w-8 object-contain" />
        </span>
        <span className="font-bold tracking-tight text-white">Rizz <span className="text-pink-300">Master</span></span>
      </button>

      <nav className="hidden items-center gap-7 text-sm text-white/55 md:flex" aria-label="Marketing navigation">
        <a href="/landing#features" onClick={(event) => { event.preventDefault(); navigate('/landing#features'); }} className="transition-colors hover:text-white">Features</a>
        <a href="/landing#how-it-works" onClick={(event) => { event.preventDefault(); navigate('/landing#how-it-works'); }} className="transition-colors hover:text-white">How it works</a>
        <a href="/blog" onClick={(event) => { event.preventDefault(); navigate('/blog'); }} className="transition-colors hover:text-white">Blog</a>
        <a href="/rizzline-pickup-lines" onClick={(event) => { event.preventDefault(); navigate('/rizzline-pickup-lines'); }} className="transition-colors hover:text-white">Rizzline</a>
      </nav>

      {webOnly ? <a href="/" className="rounded-full bg-pink-500 px-4 py-2 text-sm font-bold text-white">Try Rizz Master</a> : <PlayStoreButton compact supportText="Free Android app" />}
    </div>
    <nav className="marketing-container flex gap-6 pb-4 text-xs font-semibold text-white/70 md:hidden" aria-label="Web tools and guides">
      <a href="/" className="py-2 hover:text-white">Chat Reply</a>
      <a href="/rizzline-pickup-lines" onClick={event => { event.preventDefault(); navigate('/rizzline-pickup-lines'); }} className="py-2 hover:text-white">Rizzline · Pickup lines</a>
      <a href="/blog" onClick={event => { event.preventDefault(); navigate('/blog'); }} className="py-2 hover:text-white">Blog</a>
    </nav>
  </header>
);

const OFFICIAL_LEGAL_LINKS = [
  { label: 'Google Play Terms', href: 'https://play.google.com/intl/en_us/about/play-terms/index.html' },
  { label: 'Google Play User Data policy', href: 'https://support.google.com/googleplay/android-developer/answer/10144311?hl=en' },
  { label: 'Google Play Data safety', href: 'https://support.google.com/googleplay/android-developer/answer/10787469?hl=en' },
  { label: 'Google Play refunds', href: 'https://support.google.com/googleplay/answer/2479637' }
] as const;

const MarketingFooter: React.FC<{ navigate: (path: string) => void; webOnly?: boolean }> = ({ navigate, webOnly }) => (
  <footer className="border-t border-white/[0.08] bg-black/50">
    <div className="marketing-container flex flex-col gap-8 py-10 md:flex-row md:items-center md:justify-between">
      <div>
        <button onClick={() => navigate(MARKETING_HOME_PATH)} className="font-bold tracking-tight text-white">Rizz <span className="text-pink-300">Master</span></button>
        <p className="mt-2 text-xs text-white/35">Built for people who overthink every text.</p>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-white/45">
        <a href="/rizzline-pickup-lines" onClick={(event) => { event.preventDefault(); navigate('/rizzline-pickup-lines'); }} className="transition-colors hover:text-white">Rizzline · Pickup lines</a>
        <a href="/blog" onClick={(event) => { event.preventDefault(); navigate('/blog'); }} className="transition-colors hover:text-white">Blog</a>
        <a href="/privacy" onClick={(event) => { event.preventDefault(); navigate('/privacy'); }} className="transition-colors hover:text-white">Privacy</a>
        <a href="/terms" onClick={(event) => { event.preventDefault(); navigate('/terms'); }} className="transition-colors hover:text-white">Terms</a>
        <a href="/support" onClick={(event) => { event.preventDefault(); navigate('/support'); }} className="transition-colors hover:text-white">Support</a>
      </div>
      {!webOnly && <div className="flex max-w-md flex-wrap gap-x-4 gap-y-2 text-[11px] font-medium text-white/30">
        {OFFICIAL_LEGAL_LINKS.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noreferrer" className="transition-colors hover:text-white/70">{link.label}</a>)}
      </div>}
      <p className="text-xs text-white/25">© {new Date().getFullYear()} Rizz Master</p>
    </div>
  </footer>
);

const SectionHeading: React.FC<{ eyebrow: string; title: string; description?: string; align?: 'center' | 'left' }> = ({ eyebrow, title, description, align = 'center' }) => (
  <div className={`${align === 'center' ? 'mx-auto text-center' : 'text-left'} max-w-2xl`}>
    <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">{eyebrow}</p>
    <h2 className="text-3xl font-black tracking-tight text-white sm:text-4xl md:text-5xl">{title}</h2>
    {description && <p className="mt-5 text-base leading-7 text-white/55">{description}</p>}
  </div>
);

const BlogCard: React.FC<{ post: BlogPost; navigate: (path: string) => void; featured?: boolean }> = ({ post, navigate, featured = false }) => (
  <article className={`marketing-card group relative flex h-full flex-col overflow-hidden p-6 ${featured ? 'md:col-span-2 md:p-8' : ''}`}>
    <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-pink-400/80 via-fuchsia-400/45 to-purple-400/80 opacity-70" />
    {post.image && <picture><source type="image/webp" srcSet={post.imageWebp} /> <img src={post.image} alt={post.imageAlt || post.title} className={`mb-6 w-full rounded-2xl border border-pink-300/15 ${post.webOnly ? 'object-contain' : 'object-cover'} opacity-90 transition-transform duration-500 group-hover:scale-[1.02] ${featured ? 'aspect-[2.7/1] max-h-64 md:max-h-72' : 'aspect-[16/9]'}`} loading="lazy" decoding="async" /></picture>}
    <div className="mb-7 flex items-center justify-between gap-4 text-[11px] font-bold uppercase tracking-[0.18em] text-white/35">
      <span className="rounded-full border border-pink-300/15 bg-pink-300/[0.07] px-2.5 py-1 text-pink-200/85">{post.category}</span>
      <span>{post.readingTime}</span>
    </div>
    <h3 className={`font-bold leading-tight text-white transition-colors group-hover:text-pink-200 ${featured ? 'text-2xl md:text-3xl' : 'text-xl'}`}>{post.title}</h3>
    <p className="mt-4 flex-1 text-sm leading-6 text-white/50">{post.excerpt}</p>
    <a href={`/blog/${post.slug}`} onClick={(event) => { event.preventDefault(); navigate(`/blog/${post.slug}`); }} className="mt-7 inline-flex items-center gap-2 self-start rounded-full border border-pink-300/15 bg-pink-300/[0.06] px-3 py-2 text-sm font-bold text-pink-200 transition-all group-hover:gap-3">
      Read the guide <span>→</span>
    </a>
  </article>
);

type MessageExample = {
  before: string;
  after: string;
  context: string;
};

const MESSAGE_EXAMPLES: MessageExample[] = [
  {
    before: 'haha',
    after: "Careful, if you keep laughing like that, I'll start thinking I'm charming.",
    context: 'When the chat gives you almost nothing to work with.'
  },
  {
    before: 'what are you doing?',
    after: "Trying to look busy, but clearly getting distracted by you.",
    context: 'A playful answer that keeps the door open.'
  },
  {
    before: 'tell me about yourself',
    after: "I'm the kind of person who says one coffee and somehow turns it into a whole personality.",
    context: 'A profile answer with an easy hook for the next message.'
  }
];

const FEATURE_HIGHLIGHTS = [
  { icon: '✦', title: 'AI Reply Generator', copy: 'Paste the message, choose the vibe, and get thoughtful options that sound ready to send.', accent: 'from-pink-500/20 to-purple-500/10' },
  { icon: '◉', title: 'AI Chat Coach', copy: 'Talk through the whole situation with Rizz AI. Share the context or a screenshot, get the vibe decoded, and find your next move.', accent: 'from-purple-500/20 to-fuchsia-500/10' },
  { icon: '⌁', title: 'Dating Bio Generator', copy: 'Turn your interests, energy, and sense of humor into a profile that sounds like you.', accent: 'from-fuchsia-500/20 to-pink-500/10' }
];

const SECONDARY_FEATURES = ['Pickup lines', 'Tone selection', 'Custom personas', 'Save favorites', 'Daily free credits', 'Premium modes'];

const USE_CASES = [
  ['Tinder replies', 'Turn dry matches into actual conversations.'],
  ['Bumble openers', "Start with something better than 'hey'."],
  ['Instagram DMs', 'Reply without sounding forced.'],
  ['Dating bios', 'Sound confident without sounding fake.'],
  ['First-date follow-ups', 'Keep the energy alive after meeting.'],
  ['What should I text back?', 'Get unstuck when your mind goes blank.']
];

const FloatingHeroChip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="marketing-floating-chip inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#110b16]/90 px-3 py-2 text-[11px] font-bold text-white/80 shadow-[0_14px_34px_rgba(0,0,0,0.3)] backdrop-blur-xl">
    <span className="h-1.5 w-1.5 rounded-full bg-pink-300 shadow-[0_0_10px_rgba(244,114,182,0.95)]" />
    {children}
  </span>
);

const HeroPoster: React.FC = () => (
  <div className="relative mx-auto w-full max-w-[390px] sm:px-8">
    <div className="absolute -inset-8 rounded-[4rem] bg-pink-500/20 blur-3xl" />
    <div className="pointer-events-none absolute -left-8 top-12 z-10 hidden sm:block"><FloatingHeroChip>Flirty</FloatingHeroChip></div>
    <div className="pointer-events-none absolute -right-8 top-28 z-10 hidden sm:block"><FloatingHeroChip>Funny</FloatingHeroChip></div>
    <div className="pointer-events-none absolute -left-12 bottom-32 z-10 hidden sm:block"><FloatingHeroChip>Screenshot analysis</FloatingHeroChip></div>
    <div className="pointer-events-none absolute -right-8 bottom-20 z-10 hidden sm:block"><FloatingHeroChip>Send-ready replies</FloatingHeroChip></div>
    <div className="pointer-events-none absolute -bottom-3 left-0 z-10 hidden max-w-[220px] rounded-2xl border border-pink-300/15 bg-[#110b16]/95 p-3 text-xs leading-5 text-white/70 shadow-[0_18px_45px_rgba(0,0,0,0.4)] backdrop-blur-xl sm:block">
      <p><span className="font-bold text-pink-200">Her:</span> haha</p>
      <p><span className="font-bold text-purple-200">You:</span> Don't laugh too much, I'm trying to look mysterious here.</p>
    </div>
    <img
      src="/rizzmaster-hero-poster.png"
      alt="Rizz Master app poster showing smart replies, custom vibes, and AI-powered dating tools"
      className="marketing-phone relative mx-auto block w-full rounded-[2rem] border border-pink-300/25 shadow-[0_30px_100px_rgba(0,0,0,0.65)]"
      loading="eager"
      decoding="async"
    />
  </div>
);

const MessageExampleCard: React.FC<MessageExample> = ({ before, after, context }) => (
  <article className="marketing-card group relative overflow-hidden p-5 sm:p-6">
    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-pink-300/60 to-transparent" />
    <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/35">{context}</p>
    <div className="mt-6 space-y-3">
      <div className="flex items-start gap-3">
        <span className="mt-1 shrink-0 text-[10px] font-black uppercase tracking-[0.16em] text-white/35">Before</span>
        <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-white/60">{before}</div>
      </div>
      <div className="flex items-start gap-3">
        <span className="mt-1 shrink-0 text-[10px] font-black uppercase tracking-[0.16em] text-pink-200/75">After</span>
        <div className="rounded-2xl rounded-tl-sm border border-pink-300/20 bg-gradient-to-br from-pink-500/15 to-purple-500/10 px-4 py-3 text-sm leading-6 text-white">{after}</div>
      </div>
    </div>
  </article>
);

const FeatureHighlightCard: React.FC<{ icon: string; title: string; copy: string; accent: string }> = ({ icon, title, copy, accent }) => (
  <article className={`marketing-card group relative overflow-hidden bg-gradient-to-br ${accent} p-6 md:p-7`}>
    <div className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-pink-300/10 blur-3xl" />
    <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-pink-300/20 bg-black/20 text-xl text-pink-100 transition-transform group-hover:scale-110">{icon}</span>
    <h3 className="relative mt-7 text-xl font-black text-white">{title}</h3>
    <p className="relative mt-3 text-sm leading-6 text-white/60">{copy}</p>
    <span className="relative mt-6 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-pink-200/75">Built for the moment <span aria-hidden="true">→</span></span>
  </article>
);

const StickyMobileCta: React.FC = () => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const updateVisibility = () => setVisible(window.scrollY > Math.min(window.innerHeight * 0.72, 520));
    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });
    return () => window.removeEventListener('scroll', updateVisibility);
  }, []);

  if (!visible) return null;

  return (
    <div className="marketing-sticky-cta fixed inset-x-3 bottom-3 z-40 md:hidden">
      <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className="marketing-cta-primary flex items-center justify-between gap-4 rounded-2xl border border-pink-200/20 px-4 py-3 text-white shadow-[0_14px_40px_rgba(236,72,153,0.35)]" aria-label="Download Rizz Master from Google Play">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/20 text-lg" aria-hidden="true">↓</span>
          <span className="min-w-0 text-left"><span className="block truncate text-sm font-black">Download Rizz Master</span><span className="mt-0.5 block text-[10px] font-medium text-white/65">Free daily credits · Android app</span></span>
        </span>
        <span className="shrink-0 text-sm font-black" aria-hidden="true">→</span>
      </a>
    </div>
  );
};

const HomePage: React.FC<{ navigate: (path: string) => void }> = ({ navigate }) => (
  <>
    <main>
      <section className="marketing-hero relative overflow-hidden">
        <div className="marketing-grid absolute inset-0 opacity-60" />
        <div className="marketing-container relative grid items-center gap-16 pb-20 pt-16 md:grid-cols-[1.05fr_0.95fr] md:pb-28 md:pt-24">
          <div className="relative z-10 max-w-2xl">
            <div className="marketing-kicker mb-6 inline-flex items-center gap-2 rounded-full border border-pink-300/15 bg-pink-300/[0.06] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-pink-100/75">
              <span className="h-1.5 w-1.5 rounded-full bg-pink-300 shadow-[0_0_12px_rgba(244,114,182,0.9)]" /> AI dating assistant
            </div>
            <h1 className="max-w-xl text-5xl font-black leading-[0.98] tracking-[-0.06em] text-white sm:text-6xl md:text-7xl">Never run out of <span className="marketing-text-gradient">replies</span> again.</h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-white/58 md:text-xl">Rizz Master helps you create flirty replies, dating bios, openers, and conversation starters in seconds.</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <PlayStoreButton />
              <a href="/blog" onClick={(event) => { event.preventDefault(); navigate('/blog'); }} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-3.5 text-sm font-bold text-white/75 transition-all hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.08] hover:text-white">Read texting tips <span>→</span></a>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/35">
              <span className="flex items-center gap-2"><span className="text-pink-300">✦</span> Daily free credits</span>
              <span className="flex items-center gap-2"><span className="text-pink-300">✦</span> Your tone, your choice</span>
              <span className="flex items-center gap-2"><span className="text-pink-300">✦</span> Android app</span>
            </div>
          </div>
          <HeroPoster />
        </div>
      </section>

      <section className="marketing-section marketing-container">
        <SectionHeading eyebrow="The blank screen problem" title="You have the feeling. Not the words." description="When the moment matters, a blank typing box can turn one simple text into a full spiral." />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['01', 'She replied with “haha” and now you’re stuck.', 'Turn a dead-end reply into a natural next move.'],
            ['02', 'Your dating bio sounds boring.', 'Find a sharper way to show your personality.'],
            ['03', 'You do not know how to start the conversation.', 'Get openers that give them something to answer.'],
            ['04', 'You overthink every message before sending it.', 'Choose a tone, get options, and hit send.']
          ].map(([number, title, copy]) => <div key={number} className="marketing-card p-6"><span className="text-xs font-black tracking-[0.2em] text-pink-300/60">{number}</span><h3 className="mt-10 text-lg font-bold leading-snug text-white">{title}</h3><p className="mt-3 text-sm leading-6 text-white/45">{copy}</p></div>)}
        </div>
      </section>

      <section className="marketing-section marketing-container">
        <SectionHeading eyebrow="See the difference in seconds" title="Less staring. More send-ready." description="A small nudge can turn a flat prompt into a reply that sounds like you and gives the conversation somewhere to go." />
        <div className="mt-12 grid gap-4 lg:grid-cols-3">{MESSAGE_EXAMPLES.map((example) => <MessageExampleCard key={example.before} {...example} />)}</div>
      </section>

      <section id="features" className="marketing-section marketing-container scroll-mt-8">
        <SectionHeading eyebrow="More than a one-liner" title="A better way to find your next move" description="From one perfect reply to a full conversation coach, Rizz Master gives you the right kind of help for the moment." />
        <div className="mt-12 grid gap-4 lg:grid-cols-3">{FEATURE_HIGHLIGHTS.map((feature) => <FeatureHighlightCard key={feature.title} {...feature} />)}</div>
        <div className="mt-5 flex flex-wrap gap-3">{SECONDARY_FEATURES.map((feature) => <span key={feature} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-4 py-2.5 text-sm font-semibold text-white/65"><span className="h-1.5 w-1.5 rounded-full bg-pink-300/80" />{feature}</span>)}</div>
        <div className="hidden">
          {[
            ['✦', 'AI reply generator', 'Paste the message, choose the vibe, and get thoughtful options in seconds.'],
            ['⌁', 'Dating bio generator', 'Turn your interests, energy, and sense of humor into a profile that sounds like you.'],
            ['♡', 'Pickup line generator', 'Start with playful openers that make the next message easier.'],
            ['◌', 'Your tone, your choice', 'Go flirty, funny, wholesome, confident, savage, or romantic.'],
            ['▢', 'Save your favorites', 'Keep the replies that feel right so your best ideas are always close.'],
            ['∞', 'Daily free credits', 'Get useful help every day, with premium modes when you want more range.'],
            ['◎', 'AI Chat Coach', 'Talk through the whole situation with Rizz AI. Share the context or a screenshot, get the vibe decoded, and find your next move.'],
            ['✧', 'Custom personas', 'Create your own advisors with custom instructions—a playful wingman, a direct friend, or the exact voice you need.'],
            ['♛', 'Premium coaching modes', 'Unlock deeper coaching, more tone range, and extra persona space when you want your personal dating assistant to go further.']
          ].map(([icon, title, copy]) => <div key={title} className="marketing-card group p-7"><span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-pink-300/15 bg-pink-300/[0.07] text-xl text-pink-200 transition-transform group-hover:scale-110">{icon}</span><h3 className="mt-6 text-lg font-bold text-white">{title}</h3><p className="mt-3 text-sm leading-6 text-white/48">{copy}</p></div>)}
        </div>
      </section>

      <section id="how-it-works" className="marketing-section marketing-container scroll-mt-8">
        <SectionHeading eyebrow="Three easy steps" title="From overthinking to send-ready" />
        <div className="relative mt-12 grid gap-4 md:grid-cols-3">
          <div className="absolute left-[16%] right-[16%] top-12 hidden h-px bg-gradient-to-r from-pink-500/0 via-pink-300/35 to-purple-500/0 md:block" />
          {[
            ['1', 'Choose what you need', 'Reply, bio, opener, pickup line, or a fresh conversation starter.'],
            ['2', 'Add your situation or message', 'Give Rizz Master the context, even if it is just a few words.'],
            ['3', 'Get better replies instantly', 'Pick the line that feels most like you and make your move.']
          ].map(([number, title, copy]) => <div key={number} className="relative z-10 text-center"><div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border border-pink-300/25 bg-[#120d17] text-3xl font-black text-pink-200 shadow-[0_0_40px_rgba(236,72,153,0.15)]">{number}</div><h3 className="mt-7 text-lg font-bold text-white">{title}</h3><p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-white/45">{copy}</p></div>)}
        </div>
      </section>

      <section className="marketing-section marketing-container">
        <div className="grid gap-8 rounded-[2rem] border border-white/[0.08] bg-gradient-to-br from-pink-500/[0.08] via-white/[0.02] to-purple-500/[0.07] p-6 md:grid-cols-[0.85fr_1.15fr] md:p-10">
          <div><p className="text-xs font-bold uppercase tracking-[0.25em] text-pink-300/80">Built for real moments</p><h2 className="mt-4 text-3xl font-black tracking-tight text-white md:text-4xl">Your conversation does not need to be perfect.</h2><p className="mt-5 max-w-md text-sm leading-7 text-white/50">It just needs a little momentum. Use Rizz Master when you want a second opinion that is quick, personal, and actually fun to send.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">{USE_CASES.map(([useCase, copy], index) => <div key={useCase} className="rounded-2xl border border-white/10 bg-black/20 px-4 py-4"><div className="flex items-center gap-3 text-sm font-semibold text-white/80"><span className="text-xs font-black text-pink-300/80">0{index + 1}</span>{useCase}</div><p className="mt-2 pl-7 text-xs leading-5 text-white/45">{copy}</p></div>)}</div>
          <div className="hidden">
            {['Tinder replies', 'Bumble openers', 'Instagram DM replies', 'Dating app bios', 'First-date follow-ups', '“What should I text back?”'].map((useCase, index) => <div key={useCase} className="rounded-2xl border border-white/10 bg-black/20 px-4 py-4 text-sm font-semibold text-white/70"><span className="mr-3 text-pink-300/80">{['↗', '✦', '◎', '⌁', '♡', '?'][index]}</span>{useCase}</div>)}
          </div>
        </div>
      </section>

      <section className="marketing-container py-8 md:py-12">
        <div className="marketing-trust-band mx-auto flex max-w-4xl flex-col gap-5 rounded-3xl px-6 py-6 md:flex-row md:items-center md:justify-between md:px-8">
          <div className="flex items-start gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-pink-300/20 bg-pink-300/[0.08] text-pink-200">✦</span>
            <div>
              <h2 className="text-lg font-bold leading-snug text-white md:text-xl">Designed for faster, better, more confident replies.</h2>
              <p className="mt-1.5 text-sm text-pink-100/45">Built for people who overthink every text.</p>
            </div>
          </div>
          <p className="max-w-sm text-sm leading-6 text-white/45 md:text-right">No fake numbers. No pressure to perform. Just a little help for the moments you want to show up well.</p>
        </div>
      </section>

      <section className="marketing-container pb-24 pt-8 md:pb-32 md:pt-12">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between"><SectionHeading align="left" eyebrow="From the blog" title="A little help for your next text" description="Practical advice for openers, dry replies, profiles, and the moments you replay before hitting send." /><a href="/blog" onClick={(event) => { event.preventDefault(); navigate('/blog'); }} className="self-start whitespace-nowrap text-sm font-bold text-pink-200 transition-colors hover:text-white md:self-end">View all tips →</a></div>
        <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{BLOG_POSTS.slice(0, 6).map((post) => <BlogCard key={post.slug} post={post} navigate={navigate} />)}</div>
      </section>

      <section className="relative overflow-hidden border-y border-white/[0.08] bg-gradient-to-br from-pink-500/10 via-black to-purple-500/10">
        <div className="marketing-container relative py-20 text-center md:py-28"><div className="absolute left-1/2 top-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2 rounded-full bg-pink-500/20 blur-[100px]" /><div className="relative"><p className="text-xs font-bold uppercase tracking-[0.25em] text-pink-300/80">Your next message is closer than you think</p><h2 className="mx-auto mt-5 max-w-2xl text-4xl font-black tracking-tight text-white md:text-6xl">Stop staring at the typing box.</h2><p className="mx-auto mt-5 max-w-lg text-base text-white/50">Get better replies with Rizz Master.</p><div className="mt-8"><PlayStoreButton /></div></div></div>
      </section>
    </main>
    <StickyMobileCta />
    <MarketingFooter navigate={navigate} />
  </>
);

const BlogIndexPage: React.FC<{ navigate: (path: string) => void }> = ({ navigate }) => (
  <>
    <main className="marketing-container marketing-page-padding">
      <div className="max-w-3xl"><p className="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">The Rizz Master blog</p><h1 className="mt-5 text-5xl font-black tracking-[-0.04em] text-white md:text-7xl">Better texts start with a better next move.</h1><p className="mt-6 max-w-2xl text-lg leading-8 text-white/55">Practical texting and dating advice for the conversations you want to handle with a little more confidence.</p></div>
      <div className="mt-16 grid gap-5 md:grid-cols-2">{BLOG_POSTS.map((post, index) => <BlogCard key={post.slug} post={post} navigate={navigate} featured={index === 0} />)}</div>
    </main>
    <MarketingFooter navigate={navigate} />
  </>
);

const ARTICLE_EXAMPLES: Record<string, string[]> = {
  'what-to-say-when-someone-keeps-interrupting-you': [
    'Let me finish this thought, then I want to hear yours.',
    'Before we decide, there is one risk I need to finish explaining.',
    'I know we both get excited. I lose my place when we overlap. Can we take turns?'
  ],
  'why-you-overexplain-yourself': [
    'I appreciate the invite, but I cannot make tonight. Could we try Sunday?',
    'That came out longer than I meant. The short version is: I need more time to decide.',
    'I was defensive there. I am sorry. I can explain the impact without asking you to reassure me.'
  ],
  'why-you-say-yes-when-you-mean-no': [
    'Thanks for asking, but I cannot take that on this week. I hope you find someone who can.',
    'I would like to see you, but I am not available tonight. I can do Sunday afternoon if that works for you.',
    'I understand you are disappointed. My answer is still no, and I am not going to keep debating it.'
  ],
  'how-to-stop-comparing-your-life-to-everyone-else-online': [
    'I caught myself comparing my whole life to one post, so I am taking a break from scrolling and getting back to my own plan.',
    'That looks exciting. I am happy for you, and it also made me realise I want to make more room for travel this year.',
    'I have been feeling behind lately. I am going to focus on one thing I can actually change this week.'
  ],
  'how-to-make-friends-as-an-adult-when-life-feels-too-busy': [
    'I enjoyed talking with you after the meeting. Want to grab coffee next Tuesday before work?',
    'I am trying to make my week a little more social. Want to join me for a walk after work one day?',
    'You mentioned that café last week, and I finally tried it. Free Saturday morning to compare orders?'
  ],
  'how-to-make-small-talk-when-you-have-nothing-in-common': [
    'This place has a surprisingly serious coffee menu. Have you found a safe order yet?',
    'I came here knowing almost nobody, so I am starting with the important question: what brought you here?',
    'I keep asking people about the best thing they have found in their neighbourhood. What is yours?'
  ],
  'how-to-answer-what-do-you-do-for-fun': [
    'I have been trying one new recipe every Sunday. Last week was a great soup; the dessert was a disaster. What have you been enjoying lately?',
    'Most of my fun is low-key: long walks, good playlists, and finding cafés worth returning to. I am always open to a new recommendation.',
    'I do not have one impressive hobby, but I have been getting curious about street photography. I like noticing details I would normally miss.'
  ],
  'how-to-talk-about-your-ex-on-a-date': [
    'We ended a while ago and I learned that I want clearer communication now.',
    'We still share a friend group, so we are cordial, but I am not trying to restart it.',
    'I can answer that, but I would rather spend this date getting to know you.'
  ],
  'talk-about-sexual-health-before-sex': [
    'I am attracted to you, and I want us to talk about safer sex before we go further.',
    'I want to use a condom every time. Is that something you are comfortable with?',
    'I have changed my mind, and I am going to stop here. I need us both to feel free to choose.'
  ],
  'talk-about-money-while-dating': [
    'That restaurant looks great, but it is outside my budget this week. Would you be up for something simpler?',
    'I invited you, so I am happy to cover this one. Next time you can choose the place.',
    'I like spending time with you, but I do not want our dates to assume a price range I cannot sustain.'
  ],
  'recover-after-awkward-text': [
    'That came out more intense than I meant. I like talking with you, but I am not trying to rush anything.',
    'I sent a full thought dump there. You do not need to answer all of that.',
    'That joke was careless and I can see why it did not land. I am sorry.'
  ],
  'how-to-have-the-exclusive-conversation-without-pressure': [
    'I am enjoying getting to know you, and I would like to focus on dating each other exclusively. How does that feel to you?',
    'I like where this is going. Before I make assumptions, can we talk about whether we are seeing other people?',
    'Thanks for being honest. I am looking for exclusivity, so I am going to step back rather than keep building something that does not fit.'
  ],
  'what-to-say-when-dating-app-match-nearly-empty-profile': [
    'Your profile is keeping its secrets. What is something you have been enjoying lately?',
    'That trail looks beautiful. Was it a difficult hike, or mostly scenic?',
    'I am choosing one question before I make up a whole story about you: what are you usually excited to talk about?'
  ],
  'how-to-tell-if-someone-is-losing-interest-without-overthinking': [
    'I have noticed our conversations have become quieter. Are you still interested in getting to know each other?',
    'I enjoy talking with you, but I am getting mixed signals. Do you still want to make a plan?',
    'It feels like this connection has changed, so I am going to step back. I wish you well.'
  ],
  'dating-app-red-flags-before-first-date': ['I prefer to chat here a little longer before sharing my number.', 'I am happy to meet, but I would like to choose a public place and make my own way there.', 'I do not think this is a fit, so I am going to leave the conversation here. Take care.'],
  'how-to-stop-overthinking-while-dating': ['I have enjoyed getting to know you. Are you still interested in making a plan this week?', 'I am taking dating slowly and prefer clear plans. Would Thursday or Saturday work for you?', 'I am going to step back from guessing here. If you would like to continue, feel free to reach out.'],
  'talk-about-what-you-want-in-dating': ['I’m enjoying getting to know you, and I’m open to a relationship if we’re a good fit. What are you hoping to find?', 'I’m looking for something casual and clear right now. I wanted to say that early so we can see if we’re on the same page.', 'I’m still figuring out what fits me. I like being honest about that and checking in as we get to know each other.'],
  'what-to-text-when-they-stop-replying': ['I am guessing your week got busy. No pressure - how is it going?', 'I enjoyed talking with you. If you are still interested, I would be happy to pick this up later.', 'I am going to stop double-texting, but I enjoyed meeting you. Take care.'],
  'reply-to-dry-texts': ['That was the diplomatic answer. What is the honest version?', 'I am choosing to believe you are saving the good story for later.'],
  'best-tinder-openers-for-guys': ['Important question: was that hike worth the view or the snack break?', 'You seem like you have a strong coffee order. What am I judging?'],
  'reply-when-she-says-haha': ['I will accept that laugh, but I am keeping score.', 'Okay, your turn - make me laugh.'],
  'funny-pickup-lines-that-work': ['I had a clever opener ready, but your profile distracted me. What is your best recommendation around here?'],
  'best-dating-app-bio-ideas-for-guys': ['Ideal Sunday: long walk, new coffee shop, and pretending I will meal prep.'],
  'what-to-text-after-a-first-date': ['I had a great time tonight - your story about the failed cooking class still has me laughing.'],
  'how-to-say-no-to-a-date-without-overexplaining': ['Thanks for asking, but I am not interested in going on a date. I wish you well.', 'I have enjoyed chatting, but I do not feel a romantic connection, so I am going to pass on meeting up.', 'I understand you want more detail, but my decision is final.'],
  'how-to-ask-for-clarity-in-a-situationship': ['I am enjoying this, but I want to understand what we are building. How do you see it?', 'I am interested in dating you exclusively. Is that something you want to explore?', 'I am not asking you to change your mind. I need to know what you can honestly offer so I can choose what works for me.'],
  'what-to-text-when-someone-needs-space': ['I hear you. I will give you some room and pause the daily messages. Reach out when you have a better sense of what you need.', 'I can give you space, but I am not comfortable leaving this open indefinitely. If I do not hear from you by next week, I will assume you want to end things.', 'I respect your request for space. I need more clarity than this arrangement gives me, so I am going to move on.'],
  'respond-to-last-minute-date-cancellation': ['Thanks for letting me know. I am open to rescheduling - send me a day that works when you have checked your schedule.', 'We have had to cancel twice, and I am looking for plans that are more consistent. I am going to leave this here, but I wish you well.', 'I am open to meeting when the timing is genuinely workable for you. I am going to stop trying to arrange it for now.'],
  'follow-up-after-awkward-first-date': ['I had a good time getting to know you. I think we were both a little nervous at first - want to try again over coffee next week?', 'I liked talking with you, especially the part about your travel story. I would be up for a second date if you are.', 'Thanks for meeting up. I did not feel the connection I am looking for, so I am going to leave it there. I wish you well.'],
  'signs-texting-conversation-losing-momentum': ['You mentioned wanting a quiet weekend. Did you actually get one?', 'I passed a place that reminded me of your terrible food ranking. Still defending that opinion?', 'I have enjoyed talking with you. Want to continue this over coffee this week?'],
  'signs-texting-conversation-becoming-one-sided': ['I have enjoyed our chats. Want to continue this over coffee this week?', 'I have noticed I am usually starting our conversations. Are you still interested in keeping in touch?', 'I do not want to keep carrying the conversation, so I am going to step back. Wishing you well.'],
  'how-to-tell-if-someone-is-flirting-over-text': ['You are making a strong case for yourself. What is your best argument in person?', 'I cannot tell if you are teasing me or flirting with me. Either way, I am enjoying it.', 'I like this energy. Want to continue it over coffee this week?'],
  'texting-boundaries-while-dating': ['I like talking with you, but I am usually offline during work. I will reply when I am free.', 'I am not comfortable sharing that yet. I would rather get to know each other first.', 'I am enjoying this, but I want to keep the pace slower. Is that something you are comfortable with?'],
  'how-to-connect-emotionally-while-dating': ['I have enjoyed getting to know you. What has been on your mind lately?', 'I like how easy it feels to talk with you. What helps you feel cared for in a relationship?', 'I want to keep getting to know you. Want to do something low-key together this weekend?'],
  'texting-mistakes-new-conversation-feel-forced': ['You mentioned you are trying every ramen place in town. Which one is winning so far?', 'I finally tried that restaurant near my office and the dessert was better than the main course. What is your reliable bad-day meal?', 'I have enjoyed talking with you. Want to continue this over coffee this week?'],
  'how-to-ask-someone-out-over-text': ['I have enjoyed talking with you. Want to grab coffee at that place you mentioned this Saturday?', 'You have made three strong opinions about noodles, so I think you owe me a food tour. Free Thursday?', 'I like talking with you and would like to take you on a date. Are you free next week?'],
  'how-long-should-you-text-before-asking-someone-out': ['I am enjoying this conversation. Want to continue it over coffee this week?', 'You have made a strong case for that bakery. Want to test it together Saturday?', 'This has been fun. Are you free for a drink next week?'],
  'what-to-text-after-getting-someones-number': ['Hey, it is Alex from the bookstore. What should I read next?', 'Good meeting you at the concert. I listened to the band you recommended and I understand the obsession now.', 'I enjoyed talking with you last night. Want to continue it over coffee this week?'],
  'how-to-know-if-you-are-ready-to-date-again': ['I am enjoying getting to know people again, so I would be up for coffee next week.', 'I am taking dating slowly right now, but I would like to see you again.', 'I am not ready to date seriously yet, but I appreciate the connection and want to be honest about that.'],
  'build-real-connection-first-date': ['I have enjoyed talking with you. Want to continue this over coffee next week?', 'You mentioned that bookstore earlier. I would like to see your favourite section sometime.', 'I liked getting to know you, but I do not think the connection is right for me. I wanted to be clear rather than disappear.'],
  'keep-dating-fun-when-you-want-something-serious': ['I am enjoying getting to know you. Want to try that market you mentioned this weekend?', 'I am looking for something meaningful, but I also want dating to feel easy and fun. How are you feeling about the pace?', 'I have had a good time with you. Want to make a simple plan for next week?'],
  'how-to-build-trust-in-a-new-relationship': ['I am enjoying getting to know you, and I like letting trust grow through consistency rather than rushing it.', 'I like talking with you. What helps you feel comfortable and cared for when you are getting to know someone?', 'I am enjoying this pace, and I would like to keep building it with clear plans and honest communication.'],
  'how-to-handle-jealousy-in-a-new-relationship': ['I noticed I felt insecure when that happened, and I want to ask about it instead of making assumptions. Can we talk?', 'I trust you, and I would like us to be clear about what respectful boundaries look like for both of us.', 'I am feeling activated, so I am going to take a little time and come back to this conversation when I can be fair and specific.'],
  'why-you-feel-awkward-in-groups': ['I am thinking about that. What made you ask?', 'That happened to me last week too. The surprising part was...', 'That came out strangely. I mean that I was surprised, not criticising you.'],
  'how-to-be-interesting-without-trying-too-hard': ['I keep making playlists for imaginary road trips. What is something you have become weirdly particular about?', 'I tried to cook for six people, forgot the main ingredient, and discovered that everyone is loyal to takeaway. What is your most confident kitchen mistake?', 'That sounds unexpectedly wholesome. What happened next?']
};

const ARTICLE_DO_DONT: Record<string, { do: string; doNot: string }> = {
  'what-to-say-when-someone-keeps-interrupting-you': { do: 'Ask for your turn briefly, finish one point, and invite a response. Address repeated patterns privately when practical.', doNot: 'Assume every overlap is hostile, compete for volume, diagnose the other person, or keep arguing in an intimidating exchange.' },
  'why-you-overexplain-yourself': { do: 'Lead with the point, add only context that changes the meaning, and let the other person have their own reaction.', doNot: 'Predict every objection, repeat apologies, prove your intentions, or turn a clear boundary into a request for permission.' },
  'why-you-say-yes-when-you-mean-no': { do: 'Pause, check your actual capacity, answer clearly, and offer an alternative only when you genuinely want to.', doNot: 'Agree to stop the discomfort, invent a long excuse, reopen a clear no because someone is disappointed, or confuse guilt with wrongdoing.' },
  'how-to-have-a-difficult-conversation-without-getting-defensive': { do: 'Name one specific issue, listen for the other person’s meaning, make a workable request, and follow through on your boundary.', doNot: 'Build a character case, interrupt to win the point, demand instant agreement, or stay in a conversation that has become unsafe.' },
  'how-to-stop-comparing-your-life-to-everyone-else-online': { do: 'Name the exact comparison, decide what value is underneath it, and return to an action you control.', doNot: 'Treat a selected post as a complete life story, punish yourself for having the feeling, or copy someone else’s timeline.' },
  'how-to-make-friends-as-an-adult-when-life-feels-too-busy': { do: 'Create a repeatable rhythm, make specific invitations, and watch for effort coming back.', doNot: 'Wait for a perfect free week, force instant closeness, or keep organising every plan alone.' },
  'how-to-make-small-talk-when-you-have-nothing-in-common': { do: 'Use the shared setting, add one honest detail, and ask a question that leaves room for a real answer.', doNot: 'Search for a perfect common interest, stack questions, or keep carrying a conversation after the other person stops participating.' },
  'how-to-answer-what-do-you-do-for-fun': { do: 'Give one specific detail, say why you enjoy it, and leave the other person an easy opening.', doNot: 'List vague hobbies, apologise for your life, or turn the answer into a performance.' },
  'how-to-talk-about-your-ex-on-a-date': { do: 'Give honest relevant context, take responsibility for your part, and return your attention to the person in front of you.', doNot: 'Compare people, use “crazy ex” as a complete explanation, or make a new date manage unresolved feelings.' },
  'talk-about-sexual-health-before-sex': { do: 'Share your position, ask relevant questions, agree on protection and consent, and slow down when anything is unclear.', doNot: 'Treat health questions as an accusation, assume previous intimacy is permission, or negotiate past a clear boundary.' },
  'talk-about-money-while-dating': { do: 'Name the practical choice, say what feels comfortable, and look for a fair arrangement you can both sustain.', doNot: 'Hide your budget, treat payment as a test of attraction, or let generosity become a way to control access or decisions.' },
  'recover-after-awkward-text': { do: 'Identify the actual mistake, make one proportionate repair, and give the other person room to choose what happens next.', doNot: 'Stack explanations, ask them to soothe your embarrassment, or keep contacting them after they ask for space.' },
  'how-to-have-the-exclusive-conversation-without-pressure': { do: 'Say what you want, ask a clear question, and listen for an agreement you can both describe in practical terms.', doNot: 'Treat closeness as an unspoken contract, negotiate against your own needs, or keep waiting indefinitely for a clearer answer.' },
  'what-to-say-when-dating-app-match-nearly-empty-profile': { do: 'Notice one real detail, ask an easy question, share a little of yourself, and watch for mutual curiosity.', doNot: 'Invent a personality from a photo, comment on someone’s body, or keep performing after the conversation stays one-sided.' },
  'dating-app-red-flags-before-first-date': { do: 'Slow down, protect your information, choose public plans, and let consistent behavior earn trust.', doNot: 'Ignore pressure, send money or private details, or keep explaining away the same uneasy pattern.' },
  'how-to-stop-overthinking-while-dating': { do: 'Separate facts from assumptions, regulate before reacting, and choose one clear next step.', doNot: 'Decode every pause, send messages to relieve anxiety, or ignore a repeated mismatch.' },
  'chemistry-vs-compatibility': { do: 'Enjoy the attraction while observing mutual effort, shared direction, everyday fit, and respectful repair over time.', doNot: 'Treat an intense spark as proof of compatibility or wait indefinitely for someone to become a better fit.' },
  'talk-about-what-you-want-in-dating': { do: 'Share your current intentions, ask openly, and clarify what labels mean in practice.', doNot: 'Demand an instant commitment, hide a mismatch, or agree to a setup you do not want.' },
  'what-to-text-when-they-stop-replying': { do: 'Send one calm, specific follow-up, then give the other person room to choose.', doNot: 'Stack messages, guilt-trip them, or treat silence as a challenge to overcome.' },
  'reply-to-dry-texts': { do: 'Offer one specific hook, then give the conversation room.', doNot: 'Stack questions or send three follow-ups to force momentum.' },
  'best-tinder-openers-for-guys': { do: 'Notice one real detail and ask a question with a point of view.', doNot: 'Lead with a generic compliment or an interview question.' },
  'reply-when-she-says-haha': { do: 'Stay playful and pivot toward a topic with personality.', doNot: 'Ask whether the joke was funny or chase validation.' },
  'funny-pickup-lines-that-work': { do: 'Use the line as a soft launch into a real conversation.', doNot: 'Treat the opener like a performance that needs a sequel.' },
  'best-dating-app-bio-ideas-for-guys': { do: 'Share specific details that make the next message obvious.', doNot: 'Fill the bio with broad labels, rules, or complaints.' },
  'what-to-text-after-a-first-date': { do: 'Be timely, specific, and clear about enjoying the date.', doNot: 'Wait for a perfect paragraph or edit your personality away.' },
  'how-to-say-no-to-a-date-without-overexplaining': { do: 'Decide what you mean, say it clearly once, and protect your safety when the other person does not respect the answer.', doNot: 'Invent a temporary excuse, write a case they can argue with, or keep replying to pressure.' },
  'how-to-ask-for-clarity-in-a-situationship': { do: 'Name what you want, ask a specific question, and judge the answer alongside the follow-through.', doNot: 'Hide your needs, treat uncertainty as a promise, or keep waiting indefinitely for someone to choose you.' },
  'what-to-text-when-someone-needs-space': { do: 'Acknowledge the request, clarify the contact you can both expect, and set a limit you can actually follow.', doNot: 'Send repeated check-ins, use another platform to get around the request, or wait indefinitely without deciding what you need.' },
  'respond-to-last-minute-date-cancellation': { do: 'Look at the pattern, say what you want, and let the other person take responsibility for the next concrete plan.', doNot: 'Chase explanations, pretend you are fine when you are not, or keep rearranging your time without shared effort.' },
  'follow-up-after-awkward-first-date': { do: 'Name what you actually want, send one clear message, and leave room for an honest answer.', doNot: 'Force a second date, over-explain the awkward moment, or ignore pressure because you feel obligated to be polite.' },
  'signs-texting-conversation-losing-momentum': { do: 'Make one specific, low-pressure move and watch for shared effort.', doNot: 'Stack messages, test their interest, or carry the whole conversation alone.' },
  'signs-texting-conversation-becoming-one-sided': { do: 'Look at the pattern, communicate clearly once, and leave room for shared effort.', doNot: 'Keep rescuing the chat, run silent tests, or treat every quiet patch as a personal verdict.' },
  'how-to-tell-if-someone-is-flirting-over-text': { do: 'Respond to the energy you actually feel and communicate clearly when the tone matters.', doNot: 'Treat one emoji as proof, escalate pressure, or ignore a boundary because the attention feels flattering.' },
  'texting-boundaries-while-dating': { do: 'Name your limit clearly, explain only what is useful, and follow through with the action you control.', doNot: 'Use silent tests, apologise for having needs, or keep negotiating after a clear no.' },
  'how-to-connect-emotionally-while-dating': { do: 'Offer genuine curiosity, share in layers, and look for consistent mutual effort.', doNot: 'Force vulnerability, treat intensity as intimacy, or carry the entire emotional connection alone.' },
  'texting-mistakes-new-conversation-feel-forced': { do: 'Share one real detail, ask one natural question, and give the other person room to participate.', doNot: 'Perform constantly, stack questions, or fill every pause to prevent the chat from going quiet.' },
  'how-to-ask-someone-out-over-text': { do: 'Show interest, suggest a real plan, and make the answer easy.', doNot: 'Hide the invitation behind disclaimers, pressure, or a vague "sometime".' },
  'how-long-should-you-text-before-asking-someone-out': { do: 'Watch for shared effort, then make a clear invitation when there is a natural bridge.', doNot: 'Use a rigid day count or keep texting forever to avoid a real answer.' },
  'what-to-text-after-getting-someones-number': { do: 'Identify yourself, mention a real connection, and give them an easy opening.', doNot: 'Lead with pressure, a generic hello, or repeated messages across platforms.' },
  'how-to-know-if-you-are-ready-to-date-again': { do: 'Check your reasons, choose a pace you can sustain, and communicate honestly.', doNot: 'Use a new person as proof you have healed or ignore discomfort because you fear starting over.' },
  'build-real-connection-first-date': { do: 'Stay curious, share the conversation, and communicate interest without rushing the pace.', doNot: 'Perform for approval, interrogate the other person, or treat intensity as proof of compatibility.' },
  'keep-dating-fun-when-you-want-something-serious': { do: 'Know what you want, choose shared experiences, and let clarity grow from mutual effort.', doNot: 'Turn every date into an interview, force certainty early, or abandon your life to prove interest.' },
  'how-to-build-trust-in-a-new-relationship': { do: 'Build consistency, communicate honestly, respect boundaries, and let repeated actions create confidence.', doNot: 'Rush vulnerability, use surveillance as reassurance, or ignore a pattern that makes you feel unsafe.' },
  'how-to-handle-jealousy-in-a-new-relationship': { do: 'Separate facts from fear, ask for clarity, and make requests that leave both people their freedom.', doNot: 'Check phones, set loyalty tests, or call control proof of love.' },
  'why-socializing-leaves-you-drained': { do: 'Treat your energy as information, choose a sustainable format, and communicate limits before resentment takes over.', doNot: 'Label yourself antisocial, force a yes to avoid disappointing people, or disappear without explaining a change in plans.' },
  'why-you-feel-awkward-in-groups': { do: 'Return your attention to the room, make one relevant contribution, and review the interaction using facts instead of a harsh verdict.', doNot: 'Wait for perfect confidence, explain every pause, or treat one awkward moment as proof that you do not belong.' },
  'how-to-be-interesting-without-trying-too-hard': { do: 'Share specific details, show a point of view, respond to what the other person actually says, and leave room for mutual curiosity.', doNot: 'Brag, overshare, stack questions like an interview, or keep performing after the other person stops participating.' }
};

const ArticleQuickAnswer: React.FC<{ post: BlogPost }> = ({ post }) => (
  <aside className="relative overflow-hidden rounded-3xl border border-pink-300/20 bg-gradient-to-br from-pink-500/12 via-white/[0.03] to-purple-500/10 p-6 md:p-7">
    <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-pink-400/15 blur-3xl" />
    <p className="relative text-xs font-black uppercase tracking-[0.2em] text-pink-200/80">Quick answer</p>
    <p className="relative mt-3 text-base leading-7 text-white/75">{post.excerpt}</p>
  </aside>
);

const ArticleExampleBox: React.FC<{ examples?: string[] }> = ({ examples }) => {
  if (!examples?.length) return null;

  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 md:p-6">
      <p className="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Try a reply like this</p>
      <div className="mt-4 space-y-3">
        {examples.map((example) => <div key={example} className="rounded-2xl rounded-tl-sm border border-pink-300/15 bg-pink-300/[0.06] px-4 py-3 text-sm leading-6 text-white/80">{example}</div>)}
      </div>
    </div>
  );
};

const ArticleDoDont: React.FC<{ post: BlogPost }> = ({ post }) => {
  const tips = ARTICLE_DO_DONT[post.slug];
  if (!tips) return null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.05] p-5"><p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-200/80">Do</p><p className="mt-3 text-sm leading-6 text-white/70">{tips.do}</p></div>
      <div className="rounded-2xl border border-rose-300/15 bg-rose-300/[0.05] p-5"><p className="text-xs font-black uppercase tracking-[0.2em] text-rose-200/80">Don't</p><p className="mt-3 text-sm leading-6 text-white/70">{tips.doNot}</p></div>
    </div>
  );
};

const RelatedPosts: React.FC<{ post: BlogPost; navigate: (path: string) => void }> = ({ post, navigate }) => {
  const preferred = getRelatedGuideSlugs(post.slug);
  const candidates = BLOG_POSTS.filter(candidate => candidate.slug !== post.slug);
  const relatedPosts = [
    ...preferred.flatMap(slug => candidates.filter(candidate => candidate.slug === slug)),
    ...candidates.filter(candidate => !preferred.includes(candidate.slug))
  ].slice(0, 3);

  return (
    <section className="mt-20 border-t border-white/10 pt-12">
      <p className="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Keep reading</p>
      <h2 className="mt-3 text-2xl font-black text-white md:text-3xl">More help for your next conversation</h2>
      <div className="mt-7 grid gap-4 md:grid-cols-3">{relatedPosts.map((related) => <BlogCard key={related.slug} post={related} navigate={navigate} />)}</div>
      {PICKUP_LINE_GUIDE_SLUGS.includes(post.slug) && <p className="mt-6 text-sm text-white/70">Want to try an opener? <a href="/rizzline-pickup-lines" className="font-bold text-pink-200 underline underline-offset-4">Browse Rizzline pickup lines by vibe</a>, then adapt your choice to the person and the conversation.</p>}
    </section>
  );
};

const ARTICLE_INTERNAL_LINKS: Record<string, Array<{ slug: string; label: string }>> = {
  'how-to-be-interesting-without-trying-too-hard': [
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk feel more natural' },
    { slug: 'why-group-conversations-feel-invisible', label: 'Find your place in group conversations' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Answer everyday questions with detail' },
    { slug: 'why-you-feel-awkward-in-groups', label: 'Feel less awkward in groups' }
  ],
  'why-you-feel-awkward-in-groups': [
    { slug: 'why-group-conversations-feel-invisible', label: 'Find your place in a group conversation' },
    { slug: 'why-socializing-leaves-you-drained', label: 'Understand social exhaustion' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Keep small talk moving naturally' },
    { slug: 'why-you-overexplain-yourself', label: 'Stop explaining every pause' }
  ],
  'what-to-say-when-someone-keeps-interrupting-you': [
    { slug: 'why-group-conversations-feel-invisible', label: 'Find your place in a group conversation' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Discuss a recurring problem without a fight' },
    { slug: 'why-you-overexplain-yourself', label: 'Keep the point clear and concise' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Hold a boundary without guilt' }
  ],
  'why-you-feel-guilty-when-you-rest': [
    { slug: 'why-you-feel-behind-in-life-when-everyone-else-seems-ahead', label: 'Step outside someone else’s timeline' },
    { slug: 'why-socializing-leaves-you-drained', label: 'Understand social exhaustion' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Protect your time without guilt' },
    { slug: 'why-you-overexplain-yourself', label: 'Communicate your limits clearly' }
  ],
  'why-compliments-make-you-uncomfortable': [
    { slug: 'why-you-overexplain-yourself', label: 'Be clear without overexplaining' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Say no without agreeing from guilt' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Keep everyday conversations flowing' },
    { slug: 'how-to-flirt-without-coming-on-too-strong', label: 'Flirt at a comfortable pace' }
  ],
  'when-venting-becomes-emotional-dumping': [
    { slug: 'why-socializing-leaves-you-drained', label: 'Understand feeling drained after socialising' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Say no before resentment builds' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Discuss a recurring problem calmly' },
    { slug: 'how-to-reconnect-with-an-old-friend-after-months-of-silence', label: 'Reconnect with a friend' }
  ],
  'why-you-overexplain-yourself': [
    { slug: 'what-to-say-when-someone-keeps-interrupting-you', label: 'Finish your point when someone talks over you' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Stop treating rest like a reward' },
    { slug: 'why-compliments-make-you-uncomfortable', label: 'Accept a compliment without putting yourself down' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Have a difficult conversation without a fight' },
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Stop people-pleasing without guilt' },
    { slug: 'how-to-say-no-to-a-date-without-overexplaining', label: 'Say no without overexplaining' },
    { slug: 'texting-boundaries-while-dating', label: 'Set clearer texting boundaries' }
  ],
  'why-you-say-yes-when-you-mean-no': [
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Stop people-pleasing without losing yourself' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Have a difficult conversation without a fight' },
    { slug: 'how-to-say-no-to-a-date-without-overexplaining', label: 'Say no without overexplaining' },
    { slug: 'texting-boundaries-while-dating', label: 'Set clearer communication boundaries' },
    { slug: 'how-to-talk-about-money-while-dating', label: 'Talk about money without pressure' }
  ],
  'why-group-conversations-feel-invisible': [
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk when you have nothing in common' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build a social life that fits your week' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Handle difficult conversations better' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Talk about what you enjoy' },
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Set boundaries without losing yourself' }
  ],
  'how-to-stop-people-pleasing-without-feeling-selfish': [
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Have a difficult conversation without a fight' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build a social life that fits your week' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make everyday conversations easier' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' },
    { slug: 'texting-boundaries-while-dating', label: 'Set communication boundaries' }
  ],
  'how-to-have-a-difficult-conversation-without-getting-defensive': [
    { slug: 'what-to-say-when-someone-keeps-interrupting-you', label: 'Handle repeated interruptions' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Build confidence in everyday conversations' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Make room for better friendships' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' },
    { slug: 'texting-boundaries-while-dating', label: 'Set boundaries without sounding rude' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Separate facts from anxious stories' }
  ],
  'how-to-stop-comparing-your-life-to-everyone-else-online': [
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Have a hard conversation without a fight' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build a social life that fits your week' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk with more confidence' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Talk about what you enjoy' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking your next move' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' }
  ],
  'how-to-make-friends-as-an-adult-when-life-feels-too-busy': [
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk when you have nothing in common' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Answer what you do for fun' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Handle difficult conversations better' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Listen for real connection' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' },
    { slug: 'texting-boundaries-while-dating', label: 'Keep communication healthy' }
  ],
  'how-to-make-small-talk-when-you-have-nothing-in-common': [
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Answer what you do for fun' },
    { slug: 'texting-mistakes-new-conversation-feel-forced', label: 'Avoid forced conversation habits' },
    { slug: 'build-real-connection-first-date', label: 'Build a real connection' },
    { slug: 'best-tinder-openers-for-guys', label: 'Start with a better opener' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Listen for real connection' }
  ],
  'how-to-answer-what-do-you-do-for-fun': [
    { slug: 'build-real-connection-first-date', label: 'Build a real connection on a first date' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Connect emotionally while dating' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out clearly' },
    { slug: 'texting-mistakes-new-conversation-feel-forced', label: 'Avoid forced conversation habits' },
    { slug: 'keep-dating-fun-when-you-want-something-serious', label: 'Keep dating fun while staying intentional' }
  ],
  'how-to-talk-about-your-ex-on-a-date': [
    { slug: 'should-you-go-on-a-second-date-if-there-was-no-spark', label: 'Decide whether a second date is worth it' },
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Recognize emotional availability' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust without rushing' },
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'how-to-handle-jealousy-in-a-new-relationship', label: 'Handle jealousy without control' }
  ],
  'talk-about-sexual-health-before-sex': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'how-to-have-the-exclusive-conversation-without-pressure', label: 'Have a clear relationship conversation' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust without rushing' },
    { slug: 'talk-about-money-while-dating', label: 'Talk about money while dating' }
  ],
  'talk-about-money-while-dating': [
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'how-to-have-the-exclusive-conversation-without-pressure', label: 'Have a clear relationship conversation' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust without rushing' }
  ],
  'recover-after-awkward-text': [
    { slug: 'texting-mistakes-new-conversation-feel-forced', label: 'Avoid forced conversation habits' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'Choose a calm follow-up' },
    { slug: 'reply-to-dry-texts', label: 'Reply to dry texts without chasing' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking the next move' }
  ],
  'should-you-go-on-a-second-date-if-there-was-no-spark': [
    { slug: 'follow-up-after-awkward-first-date', label: 'Follow up after an awkward first date' },
    { slug: 'signs-a-first-date-went-well', label: 'Read the signs a first date went well' },
    { slug: 'build-real-connection-first-date', label: 'Build a real connection on a first date' },
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out clearly' }
  ],
  'how-to-have-the-exclusive-conversation-without-pressure': [
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'how-to-ask-for-clarity-in-a-situationship', label: 'Ask for clarity in a situationship' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust without rushing' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Find a healthy relationship pace' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' }
  ],
  'what-to-say-when-dating-app-match-nearly-empty-profile': [
    { slug: 'best-dating-app-bio-ideas-for-guys', label: 'Write a profile that starts conversations' },
    { slug: 'best-tinder-openers-for-guys', label: 'Use better dating app openers' },
    { slug: 'texting-mistakes-new-conversation-feel-forced', label: 'Avoid forced conversation habits' },
    { slug: 'dating-app-red-flags-before-first-date', label: 'Spot dating app red flags' },
    { slug: 'what-to-text-after-getting-someones-number', label: 'Handle the first messages after a match' }
  ],
  'how-to-tell-if-someone-is-losing-interest-without-overthinking': [
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking the silence' },
    { slug: 'signs-texting-conversation-losing-momentum', label: 'Spot fading conversation momentum' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'Choose a calm follow-up' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'how-to-ask-for-clarity-in-a-situationship', label: 'Ask for clarity in a situationship' }
  ],
  'how-to-ask-for-clarity-in-a-situationship': [
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Pace a new relationship' },
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'how-to-handle-jealousy-in-a-new-relationship', label: 'Handle jealousy without control' }
  ],
  'how-to-say-no-to-a-date-without-overexplaining': [
    { slug: 'dating-app-red-flags-before-first-date', label: 'Spot dating app red flags' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'what-to-text-after-getting-someones-number', label: 'Handle the first messages' },
    { slug: 'follow-up-after-awkward-first-date', label: 'Follow up after an awkward date' },
    { slug: 'what-to-text-when-someone-needs-space', label: 'Respect a request for space' }
  ],
  'what-to-text-when-someone-needs-space': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking the silence' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Spot one-sided effort' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'Choose a calm follow-up' },
    { slug: 'respond-to-last-minute-date-cancellation', label: 'Handle a changed dating plan' }
  ],
  'how-to-stop-overthinking-while-dating': [
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection' },
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Spot emotional availability' },
    { slug: 'how-to-know-if-you-are-ready-to-date-again', label: 'Check if you are ready to date' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' }
  ],
  'chemistry-vs-compatibility': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection while dating' },
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Recognize emotional availability' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Pace a new relationship' },
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'love-bombing-vs-genuine-interest', label: 'Tell intensity from genuine interest' }
  ],
  'talk-about-what-you-want-in-dating': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection while dating' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Pace a new relationship' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'build-real-connection-first-date', label: 'Build a real connection on a first date' }
  ],
  'how-to-pace-a-new-relationship-without-losing-yourself': [
    { slug: 'how-to-know-if-you-are-ready-to-date-again', label: 'Know if you are ready to date again' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' }
  ],
  'love-bombing-vs-genuine-interest': [
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Spot emotional availability' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional closeness' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' }
  ],
  'how-to-tell-if-someone-is-emotionally-available': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'How to build emotional closeness' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Spot one-sided effort early' }
  ],
  'what-to-text-when-they-stop-replying': [
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' },
    { slug: 'reply-when-she-says-haha', label: 'How to keep a playful chat moving' }
  ],
  'reply-to-dry-texts': [
    { slug: 'reply-when-she-says-haha', label: 'How to reply when she says haha' },
    { slug: 'best-tinder-openers-for-guys', label: 'Better Tinder openers' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' }
  ],
  'best-tinder-openers-for-guys': [
    { slug: 'funny-pickup-lines-that-work', label: 'Funny pickup lines that work' },
    { slug: 'best-dating-app-bio-ideas-for-guys', label: 'Dating app bio ideas' },
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' }
  ],
  'reply-when-she-says-haha': [
    { slug: 'reply-to-dry-texts', label: 'How to handle a dry text' },
    { slug: 'funny-pickup-lines-that-work', label: 'Funny conversation starters' },
    { slug: 'what-to-text-after-a-first-date', label: 'Post-date texting advice' }
  ],
  'funny-pickup-lines-that-work': [
    { slug: 'best-tinder-openers-for-guys', label: 'Best Tinder openers' },
    { slug: 'reply-when-she-says-haha', label: 'What to say after a laugh' },
    { slug: 'best-dating-app-bio-ideas-for-guys', label: 'Write a better dating bio' }
  ],
  'best-dating-app-bio-ideas-for-guys': [
    { slug: 'best-tinder-openers-for-guys', label: 'Openers that start conversations' },
    { slug: 'funny-pickup-lines-that-work', label: 'Playful pickup lines' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a date' }
  ],
  'what-to-text-after-a-first-date': [
    { slug: 'reply-to-dry-texts', label: 'Reply to a short message' },
    { slug: 'reply-when-she-says-haha', label: 'Keep a playful chat moving' },
    { slug: 'best-dating-app-bio-ideas-for-guys', label: 'Refresh your dating profile' }
  ],
  'respond-to-last-minute-date-cancellation': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Spot one-sided effort' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking the pattern' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Make a clear dating plan' },
    { slug: 'follow-up-after-awkward-first-date', label: 'Follow up after an awkward date' }
  ],
  'follow-up-after-awkward-first-date': [
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' },
    { slug: 'signs-a-first-date-went-well', label: 'Read the signs a first date went well' },
    { slug: 'build-real-connection-first-date', label: 'Build real connection on a first date' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out clearly' }
  ],
  'signs-texting-conversation-losing-momentum': [
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'What to text when they stop replying' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' }
  ],
  'signs-texting-conversation-becoming-one-sided': [
    { slug: 'signs-texting-conversation-losing-momentum', label: 'Signs a conversation is losing momentum' },
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'What to text when they stop replying' }
  ],
  'how-to-tell-if-someone-is-flirting-over-text': [
    { slug: 'how-to-ask-someone-out-over-text', label: 'How to ask someone out over text' },
    { slug: 'texting-mistakes-new-conversation-feel-forced', label: 'Avoid forced texting' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Read one-sided effort' }
  ],
  'texting-boundaries-while-dating': [
    { slug: 'how-to-tell-if-someone-is-flirting-over-text', label: 'Read flirting over text' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out clearly' },
    { slug: 'what-to-text-after-getting-someones-number', label: 'Start a new conversation' }
  ],
  'how-to-connect-emotionally-while-dating': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'how-to-tell-if-someone-is-flirting-over-text', label: 'Read signs of mutual interest' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' }
  ],
  'texting-mistakes-new-conversation-feel-forced': [
    { slug: 'what-to-text-after-getting-someones-number', label: 'What to text after getting their number' },
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Signs the conversation is one-sided' }
  ],
  'how-to-ask-someone-out-over-text': [
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' },
    { slug: 'signs-texting-conversation-losing-momentum', label: 'Signs a conversation is losing momentum' },
    { slug: 'reply-to-dry-texts', label: 'How to reply to dry texts' }
  ],
  'how-long-should-you-text-before-asking-someone-out': [
    { slug: 'how-to-ask-someone-out-over-text', label: 'How to ask someone out over text' },
    { slug: 'signs-texting-conversation-losing-momentum', label: 'Signs a conversation is losing momentum' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' }
  ],
  'what-to-text-after-getting-someones-number': [
    { slug: 'best-tinder-openers-for-guys', label: 'Better dating app openers' },
    { slug: 'how-long-should-you-text-before-asking-someone-out', label: 'When to ask someone out' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'How to ask someone out over text' }
  ],
  'build-real-connection-first-date': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional closeness' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out clearly' },
    { slug: 'texting-boundaries-while-dating', label: 'Keep dating boundaries healthy' }
  ],
  'how-to-know-if-you-are-ready-to-date-again': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'love-bombing-vs-genuine-interest', label: 'Tell genuine interest from intensity' }
  ],
  'signs-a-first-date-went-well': [
    { slug: 'build-real-connection-first-date', label: 'Build real connection on a first date' },
    { slug: 'what-to-text-after-a-first-date', label: 'What to text after a first date' },
    { slug: 'how-long-should-you-text-before-asking-someone-out', label: 'When to ask someone out' }
  ],
  'keep-dating-fun-when-you-want-something-serious': [
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' },
    { slug: 'build-real-connection-first-date', label: 'Build connection on a first date' },
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'how-to-know-if-you-are-ready-to-date-again', label: 'Check if you are ready to date' }
  ],
  'how-to-build-trust-in-a-new-relationship': [
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Pace a new relationship' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection while dating' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' }
  ],
  'dating-app-red-flags-before-first-date': [
    { slug: 'texting-boundaries-while-dating', label: 'Set boundaries while texting' },
    { slug: 'love-bombing-vs-genuine-interest', label: 'Tell intensity from genuine interest' },
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Recognize emotional availability' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Ask someone out safely' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Separate facts from anxious stories' }
  ],
  'how-to-handle-jealousy-in-a-new-relationship': [
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust without rushing' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Separate facts from anxious stories' },
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Recognize emotional availability' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Keep a healthy relationship pace' }
  ],
  'how-to-reconnect-with-an-old-friend-after-months-of-silence': [
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build friendships that fit your life' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make everyday conversations easier' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Handle a difficult conversation' },
    { slug: 'why-you-feel-disconnected-from-people-even-when-you-are-social', label: 'Understand why you feel disconnected' },
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Set boundaries without disappearing' }
  ],
  'what-to-do-when-you-outgrow-your-friend-group': [
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build friendships that fit your life' },
    { slug: 'how-to-reconnect-with-an-old-friend-after-months-of-silence', label: 'Reconnect without making it awkward' },
    { slug: 'why-you-feel-disconnected-from-people-even-when-you-are-social', label: 'Understand feeling disconnected' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Have a difficult conversation' },
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Set boundaries without guilt' }
  ],
  'why-you-feel-behind-in-life-when-everyone-else-seems-ahead': [
    { slug: 'how-to-stop-comparing-your-life-to-everyone-else-online', label: 'Stop letting comparison run your life' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build a social life that fits your week' },
    { slug: 'how-to-stop-people-pleasing-without-feeling-selfish', label: 'Protect your priorities without guilt' },
    { slug: 'why-you-feel-disconnected-from-people-even-when-you-are-social', label: 'Understand feeling disconnected' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Talk about pressure without a fight' }
  ],
  'why-socializing-leaves-you-drained': [
    { slug: 'when-venting-becomes-emotional-dumping', label: 'Set limits when every conversation feels heavy' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build friendships that fit your week' },
    { slug: 'how-to-reconnect-with-an-old-friend-after-months-of-silence', label: 'Reconnect without making it awkward' },
    { slug: 'what-to-do-when-you-outgrow-your-friend-group', label: 'Notice when a friendship no longer fits' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make everyday conversations easier' },
    { slug: 'why-you-feel-disconnected-from-people-even-when-you-are-social', label: 'Understand feeling disconnected' }
  ],
  'why-you-keep-checking-your-phone': [
    { slug: 'how-to-stop-comparing-your-life-to-everyone-else-online', label: 'Stop letting online comparison run your attention' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Rest without reaching for another task' },
    { slug: 'why-you-overexplain-yourself', label: 'Stop using extra words to manage reactions' },
    { slug: 'why-socializing-leaves-you-drained', label: 'Understand what drains your social energy' },
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build connection that fits real life' }
  ],
  'how-to-make-a-big-decision-when-every-option-feels-wrong': [
    { slug: 'why-you-feel-behind-in-life-when-everyone-else-seems-ahead', label: 'Step outside someone else’s timeline' },
    { slug: 'how-to-stop-comparing-your-life-to-everyone-else-online', label: 'Stop letting comparison make the choice for you' },
    { slug: 'why-you-overexplain-yourself', label: 'Communicate the decision without defending it' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Make room to think without guilt' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Discuss a difficult choice calmly' }
  ],
  'why-small-things-annoy-you-lately': [
    { slug: 'why-you-keep-checking-your-phone', label: 'Break the automatic phone-checking loop' },
    { slug: 'why-socializing-leaves-you-drained', label: 'Understand what drains your patience' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Rest before exhaustion becomes resentment' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Talk about a recurring problem calmly' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Set a boundary before you snap' }
  ],
  'why-you-procrastinate-on-things-you-care-about': [
    { slug: 'how-to-make-a-big-decision-when-every-option-feels-wrong', label: 'Make a difficult decision without waiting for certainty' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Separate recovery from avoidance' },
    { slug: 'why-you-feel-behind-in-life-when-everyone-else-seems-ahead', label: 'Step outside someone else’s timeline' },
    { slug: 'why-you-overexplain-yourself', label: 'Stop performing for an imagined audience' },
    { slug: 'why-you-keep-checking-your-phone', label: 'Break the automatic distraction loop' }
  ]
};

const ArticleInternalLinks: React.FC<{ post: BlogPost; navigate: (path: string) => void }> = ({ post, navigate }) => (
  <nav aria-label="Related guides" className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
    <p className="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Continue reading</p>
    <div className="mt-4 flex flex-wrap gap-2.5">
      {(ARTICLE_INTERNAL_LINKS[post.slug] || []).map((link) => <a key={link.slug} href={`/blog/${link.slug}`} onClick={(event) => { event.preventDefault(); navigate(`/blog/${link.slug}`); }} className="rounded-full border border-white/10 bg-black/20 px-3.5 py-2 text-xs font-bold text-white/65 transition-colors hover:border-pink-300/30 hover:text-pink-100">{link.label} <span aria-hidden="true">→</span></a>)}
    </div>
  </nav>
);

const ArticleResources: React.FC<{ post: BlogPost }> = ({ post }) => {
  if (!post.resources?.length) return null;

  return (
    <section className="rounded-3xl border border-amber-300/15 bg-amber-300/[0.04] p-5 md:p-6">
      <p className="text-xs font-black uppercase tracking-[0.2em] text-amber-200/80">Further reading</p>
      <p className="mt-3 text-sm leading-6 text-white/50">For more perspective on communication, boundaries, and healthy relationship patterns:</p>
      <div className="mt-4 flex flex-col gap-2">
        {post.resources.map((resource) => <a key={resource.url} href={resource.url} target="_blank" rel="noreferrer" className="text-sm font-bold text-amber-100/80 transition-colors hover:text-white">{resource.label} <span aria-hidden="true">-&gt;</span></a>)}
      </div>
    </section>
  );
};

const ArticleFaq: React.FC<{ post: BlogPost }> = ({ post }) => {
  if (!post.faqs?.length) return null;

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6" aria-labelledby="article-faq-heading">
      <p id="article-faq-heading" className="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Common questions</p>
      <div className="mt-4 divide-y divide-white/10">
        {post.faqs.map((faq) => <details key={faq.question} className="group py-4 first:pt-0 last:pb-0">
          <summary className="cursor-pointer list-none pr-6 text-sm font-bold leading-6 text-white/85 marker:hidden group-open:text-pink-100">{faq.question}</summary>
          <p className="mt-3 text-sm leading-7 text-white/60">{faq.answer}</p>
        </details>)}
      </div>
    </section>
  );
};

const ArticleSectionImage: React.FC<{ section: BlogPost['sections'][number] }> = ({ section }) => {
  if (!section.image) return null;

  return (
    <figure className="my-8 overflow-hidden rounded-3xl border border-white/10 bg-black/20">
      <picture><source type="image/webp" srcSet={section.imageWebp} /><img src={section.image} alt={section.imageAlt || section.heading} loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover" /></picture>
      <figcaption className="border-t border-white/10 px-5 py-3 text-xs leading-5 text-white/35">
        {section.imageCaption}
      </figcaption>
    </figure>
  );
};

const ArticlePage: React.FC<{ post: BlogPost; navigate: (path: string) => void }> = ({ post, navigate }) => {
  const promotionLayout = getArticlePromotionLayout(post.slug, post.sections.length);
  const reviewPromotionLayout = promotionLayout.ebook;
  const middleIndex = promotionLayout.firstIndex;

  return <>
    <main className="marketing-container marketing-page-padding">
      <a href="/blog" onClick={(event) => { event.preventDefault(); navigate('/blog'); }} className="mb-10 inline-flex items-center gap-2 text-sm font-bold text-white/45 transition-colors hover:text-white">← Back to the blog</a>
      <article className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-white/35"><span className="text-pink-300/80">{post.category}</span><span>•</span><span>{post.readingTime}</span><span>•</span><time dateTime={post.date}>{new Date(`${post.date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</time></div>
        <h1 className={`mt-6 ${post.webOnly ? 'text-3xl sm:text-4xl' : 'text-4xl'} font-black leading-[1.05] tracking-[-0.04em] text-white md:text-6xl`}>{post.title}</h1>
        {post.author && <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/40">By {EDITORIAL_AUTHORS[post.author].name} <span className="text-white/20">·</span> {EDITORIAL_AUTHORS[post.author].role}</p>}
        <p className="mt-7 text-lg leading-8 text-white/55">{post.description}</p>
        {post.image && <figure className="mt-9 overflow-hidden rounded-3xl border border-pink-300/15 bg-black/20 shadow-[0_24px_80px_rgba(236,72,153,0.12)]"><picture><source type="image/webp" srcSet={post.imageWebp} /><img src={post.image} alt={post.imageAlt || post.title} className={post.webOnly ? 'w-full' : 'aspect-[16/9] w-full object-cover'} loading="eager" decoding="async" /></picture><figcaption className="border-t border-white/10 px-5 py-3 text-xs text-white/35">{post.imageCaption || 'A better follow-up is clear, calm, and gives the other person room to choose.'}</figcaption></figure>}
        <div className="mt-10 space-y-5">
          <ArticleQuickAnswer post={post} />
          <ArticleExampleBox examples={ARTICLE_EXAMPLES[post.slug]} />
          <ArticleDoDont post={post} />
          {!post.webOnly && <ArticleInternalLinks post={post} navigate={navigate} />}
          {post.slug === 'what-to-text-when-they-stop-replying' && <figure className="overflow-hidden rounded-3xl border border-amber-300/15 bg-black/20"><img src="/blog/what-to-text-when-they-stop-replying-follow-up.svg" alt="Three calm follow-up directions: check in, make a plan, or close the conversation" className="aspect-[3/2] w-full object-cover" loading="lazy" decoding="async" /><figcaption className="border-t border-white/10 px-5 py-3 text-xs text-white/35">Choose the message that matches what you actually want, not the one most likely to provoke a reply.</figcaption></figure>}
          <ArticleResources post={post} />
          {!post.webOnly && <ArticleFaq post={post} />}
        </div>
        <div className="mt-12 space-y-12">
          {post.sections.map((section, index) => <React.Fragment key={section.heading}>
            {reviewPromotionLayout && index === promotionLayout.appIndex && <ArticleCta navigate={navigate} />}
            {!post.webOnly && index === middleIndex && (reviewPromotionLayout ? <aside aria-label="Ebook promotion" className="my-2 flex items-center gap-5 rounded-3xl border border-pink-300/25 bg-gradient-to-br from-pink-500/15 to-purple-500/10 p-5 md:p-7"><picture className="w-24 shrink-0 sm:w-36"><source type="image/webp" srcSet="/promotions/make-her-think-about-you-cover.webp" /><img src="/promotions/make-her-think-about-you-cover.png" alt="Make Her Think About You Every Night by Amelia Smith" width="600" height="600" loading="lazy" decoding="async" className="aspect-square w-full rounded-xl object-contain" /></picture><div><p className="text-xs font-bold uppercase tracking-widest text-pink-200/75">Our ebook</p><h2 className="mt-2 text-xl font-bold leading-tight text-white sm:text-2xl">Make Her Think About You Every Night</h2><p className="mt-3 text-sm leading-6 text-white/60">A private guide to words, timing, and tension that lingers.</p><a href="https://ameliasmithreal.gumroad.com/l/yzcpp" target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex rounded-full bg-pink-500 px-5 py-3 text-sm font-bold text-white hover:bg-pink-400">Get the PDF →</a></div></aside> : <ArticleCta navigate={navigate} compact />)}
            <section><h2 className="text-2xl font-bold tracking-tight text-white md:text-3xl">{section.heading}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph} className="mt-5 text-base leading-8 text-white/60">{paragraph}</p>)}<ArticleSectionImage section={section} />{section.bullets && <ul className="mt-6 space-y-3 rounded-2xl border border-pink-300/10 bg-pink-300/[0.04] p-5 text-sm leading-7 text-white/65">{section.bullets.map((bullet) => <li key={bullet} className="flex gap-3"><span className="mt-1 text-pink-300">&#10022;</span><span>{bullet}</span></li>)}</ul>}</section>
          </React.Fragment>)}
        </div>
        {post.webOnly && <ArticleFaq post={post} />}
        {!reviewPromotionLayout && <ArticleCta navigate={navigate} webOnly={post.webOnly} />}
        <RelatedPosts post={post} navigate={navigate} />
      </article>
    </main>
    <MarketingFooter navigate={navigate} webOnly={post.webOnly} />
  </>;
};

const WebArticleCta = () => (
  <a href="/" className="mt-8 inline-flex rounded-full bg-pink-500 px-6 py-3 text-sm font-bold text-white hover:bg-pink-400">
    Try Rizz Master free
  </a>
);

const ArticleCta: React.FC<{ navigate: (path: string) => void; compact?: boolean; webOnly?: boolean }> = ({ navigate, compact = false, webOnly }) => webOnly ? <WebArticleCta /> : <div className={`relative overflow-hidden rounded-3xl border border-pink-300/15 bg-gradient-to-br from-pink-500/15 to-purple-500/10 ${compact ? 'my-2 p-6' : 'mt-16 p-7 md:p-9'}`}><div className="absolute -right-12 -top-12 h-32 w-32 rounded-full bg-pink-400/20 blur-3xl" /><p className="relative text-xs font-bold uppercase tracking-[0.22em] text-pink-200/75">Need a second opinion?</p><h2 className="relative mt-3 text-2xl font-bold text-white">Turn the situation into a send-ready reply.</h2><p className="relative mt-3 max-w-xl text-sm leading-6 text-white/50">Rizz Master helps you find the right words without losing your personality.</p><div className="relative mt-6 flex flex-col gap-3 sm:flex-row"><PlayStoreButton /><button onClick={() => navigate(MARKETING_HOME_PATH)} className="rounded-2xl px-5 py-3.5 text-sm font-bold text-white/60 transition-colors hover:text-white">Explore Rizz Master &#8594;</button></div></div>;

const LegalPage: React.FC<{ kind: MarketingLegalPageKey; navigate: (path: string) => void }> = ({ kind, navigate }) => {
  const content = MARKETING_LEGAL_PAGES[kind];

  return <>
    <main className="marketing-container marketing-page-padding">
      <button onClick={() => navigate(MARKETING_HOME_PATH)} className="mb-10 inline-flex items-center gap-2 text-sm font-bold text-white/45 transition-colors hover:text-white">&#8592; Back home</button>
      <div className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">{content.eyebrow}</p>
        <h1 className="mt-5 text-5xl font-black tracking-[-0.04em] text-white md:text-7xl">{content.title}</h1>
        <p className="mt-6 text-lg leading-8 text-white/55">{content.intro}</p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/30">Last updated {content.updatedAt}</p>
      </div>
      <div className="mt-12 max-w-3xl space-y-5">
        {content.sections.map((section) => <section key={section.heading} className="marketing-card p-6 md:p-8">
          <h2 className="text-xl font-bold text-white">{section.heading}</h2>
          {section.paragraphs?.map((paragraph) => <p key={paragraph} className="mt-3 text-sm leading-7 text-white/55">{paragraph}</p>)}
          {section.bullets && <ul className="mt-4 space-y-2 text-sm leading-7 text-white/55">{section.bullets.map((bullet) => <li key={bullet} className="flex gap-3"><span className="mt-3 h-1.5 w-1.5 shrink-0 rounded-full bg-pink-300" aria-hidden="true" /><span>{bullet}</span></li>)}</ul>}
        </section>)}
      </div>
      <a href={content.actionHref} className="mt-8 inline-flex rounded-2xl border border-white/15 bg-white/[0.05] px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-white/10">{content.actionLabel}</a>
    </main>
    <MarketingFooter navigate={navigate} />
  </>;
};

const NotFoundPage: React.FC<{ navigate: (path: string) => void }> = ({ navigate }) => <main className="marketing-container marketing-page-padding"><p className="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">404</p><h1 className="mt-5 text-5xl font-black text-white">That page ghosted you.</h1><p className="mt-5 text-white/55">Let's get you back to the good part.</p><button onClick={() => navigate(MARKETING_HOME_PATH)} className="marketing-cta-primary mt-8 rounded-2xl px-5 py-3.5 text-sm font-bold text-white">Back home &#8594;</button></main>;

const MarketingSite: React.FC = () => {
  const [pathname, setPathname] = useState(() => typeof window === 'undefined' ? '/' : window.location.pathname);
  const route = useMemo(() => getRoute(pathname), [pathname]);
  const article = route.kind === 'article' ? getBlogPost(route.slug) : undefined;
  useEditorialAds(route.kind === 'blog' || route.kind === 'rizzline' || Boolean(article));

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    updateSeo(route);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [route]);

  const navigate = (path: string) => {
    const [pathnamePart, hash] = path.split('#');
    const nextPath = pathnamePart || '/';
    window.history.pushState({}, '', `${nextPath}${hash ? `#${hash}` : ''}`);
    setPathname(nextPath);
    window.setTimeout(() => {
      if (hash) document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'auto' });
    }, 0);
  };

  return <div className="marketing-site min-h-screen overflow-x-hidden bg-[#050407] text-white"><MarketingNav navigate={navigate} webOnly={article?.webOnly} />{route.kind === 'home' ? <HomePage navigate={navigate} /> : route.kind === 'rizzline' ? <><Suspense fallback={<main className="marketing-container py-12" aria-busy="true"><h1 className="text-4xl font-bold">Pickup lines for every vibe.</h1><p className="mt-4">Loading Rizzline…</p></main>}><RizzlinePage /></Suspense><MarketingFooter navigate={navigate} /></> : route.kind === 'blog' ? <BlogIndexPage navigate={navigate} /> : article ? <ArticlePage post={article} navigate={navigate} /> : route.kind === 'privacy' || route.kind === 'terms' || route.kind === 'support' ? <LegalPage kind={route.kind} navigate={navigate} /> : <><NotFoundPage navigate={navigate} /><MarketingFooter navigate={navigate} /></>}</div>;
};

export default MarketingSite;
