import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const distRoot = join(projectRoot, 'dist');
const contentPath = join(projectRoot, 'services', 'marketingContent.ts');
const legalPath = join(projectRoot, 'services', 'marketingLegal.ts');
const shellPath = join(distRoot, 'index.html');

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const escapeAttribute = escapeHtml;

const ADSENSE_SCRIPT = '<script id="rizzmaster-adsense-script" async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7381421031784616" crossorigin="anonymous"></script>';

const withEditorialAds = (html) => html.replace('</head>', `${ADSENSE_SCRIPT}\n</head>`);

const loadTypeScriptModule = async (sourcePath) => {
  const source = await readFile(sourcePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
      removeComments: true
    },
    fileName: sourcePath
  }).outputText;
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`;
  return import(moduleUrl);
};

const loadMarketingContent = () => loadTypeScriptModule(contentPath);
const loadMarketingLegal = () => loadTypeScriptModule(legalPath);

const replaceTag = (html, pattern, replacement) => html.replace(pattern, replacement);

const dateLabel = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric'
});

const renderBullets = (bullets = []) => bullets.length
  ? `<ul class="mt-6 space-y-3 rounded-2xl border border-pink-300/10 bg-pink-300/[0.04] p-5 text-sm leading-7 text-white/65">${bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join('')}</ul>`
  : '';

const renderSectionImage = (section) => section.image
  ? `<figure class="my-8 overflow-hidden rounded-3xl border border-white/10 bg-black/20"><picture>${section.imageWebp ? `<source type="image/webp" srcset="${escapeAttribute(section.imageWebp)}">` : ''}<img src="${escapeAttribute(section.image)}" alt="${escapeAttribute(section.imageAlt || section.heading)}" loading="lazy" decoding="async" class="aspect-[16/9] w-full object-cover"></picture><figcaption class="border-t border-white/10 px-5 py-3 text-xs leading-5 text-white/35">${escapeHtml(section.imageCaption || '')}</figcaption></figure>`
  : '';

const renderResourcesOnly = (post) => post.resources?.length
  ? `<section class="rounded-3xl border border-amber-300/15 bg-amber-300/[0.04] p-5 md:p-6"><p class="text-xs font-black uppercase tracking-[0.2em] text-amber-200/80">Further reading</p><p class="mt-3 text-sm leading-6 text-white/50">For more perspective on communication, boundaries, and healthy relationship patterns:</p><div class="mt-4 flex flex-col gap-2">${post.resources.map((resource) => `<a href="${escapeAttribute(resource.url)}" target="_blank" rel="noreferrer" class="text-sm font-bold text-amber-100/80">${escapeHtml(resource.label)} -&gt;</a>`).join('')}</div></section>`
  : '';

const renderFaqs = (post) => post.faqs?.length
  ? `<section class="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6" aria-labelledby="article-faq-heading"><p id="article-faq-heading" class="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Common questions</p><div class="mt-4 divide-y divide-white/10">${post.faqs.map((faq) => `<details class="group py-4 first:pt-0 last:pb-0"><summary class="cursor-pointer list-none pr-6 text-sm font-bold leading-6 text-white/85 marker:hidden">${escapeHtml(faq.question)}</summary><p class="mt-3 text-sm leading-7 text-white/60">${escapeHtml(faq.answer)}</p></details>`).join('')}</div></section>`
  : '';

const renderResources = (post) => `${renderResourcesOnly(post)}${renderFaqs(post)}`;

const articleInternalLinks = {
  'what-to-say-when-someone-keeps-interrupting-you': [
    { slug: 'why-group-conversations-feel-invisible', label: 'Find your place in a group conversation' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Discuss a recurring problem without a fight' },
    { slug: 'why-you-overexplain-yourself', label: 'Keep the point clear and concise' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Hold a boundary without guilt' }
  ],
  'how-to-have-a-difficult-conversation-without-getting-defensive': [
    { slug: 'what-to-say-when-someone-keeps-interrupting-you', label: 'Handle repeated interruptions' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Build confidence in everyday conversations' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' }
  ],
  'why-you-overexplain-yourself': [
    { slug: 'what-to-say-when-someone-keeps-interrupting-you', label: 'Finish your point when someone talks over you' },
    { slug: 'how-to-have-a-difficult-conversation-without-getting-defensive', label: 'Discuss a recurring problem calmly' },
    { slug: 'why-you-say-yes-when-you-mean-no', label: 'Hold a boundary without guilt' }
  ],
  'how-to-stop-comparing-your-life-to-everyone-else-online': [
    { slug: 'how-to-make-friends-as-an-adult-when-life-feels-too-busy', label: 'Build a social life that fits your week' },
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk with more confidence' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Talk about what you enjoy' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking your next move' },
    { slug: 'how-to-build-trust-in-a-new-relationship', label: 'Build trust through consistency' }
  ],
  'how-to-make-friends-as-an-adult-when-life-feels-too-busy': [
    { slug: 'how-to-make-small-talk-when-you-have-nothing-in-common', label: 'Make small talk when you have nothing in common' },
    { slug: 'how-to-answer-what-do-you-do-for-fun', label: 'Answer what you do for fun' },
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
  'how-to-ask-for-clarity-in-a-situationship': [
    { slug: 'talk-about-what-you-want-in-dating', label: 'Talk about what you want in dating' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Pace a new relationship' },
    { slug: 'chemistry-vs-compatibility', label: 'Separate chemistry from compatibility' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'how-to-handle-jealousy-in-a-new-relationship', label: 'Handle jealousy without control' }
  ],
  'respond-to-last-minute-date-cancellation': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'signs-texting-conversation-becoming-one-sided', label: 'Spot one-sided effort' },
    { slug: 'how-to-stop-overthinking-while-dating', label: 'Stop overthinking the pattern' },
    { slug: 'how-to-ask-someone-out-over-text', label: 'Make a clear dating plan' },
    { slug: 'follow-up-after-awkward-first-date', label: 'Follow up after an awkward date' }
  ],
  'restart-conversation-after-long-pause': [
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy texting boundaries' },
    { slug: 'what-to-text-when-they-stop-replying', label: 'Choose a calm follow-up' },
    { slug: 'signs-texting-conversation-losing-momentum', label: 'Notice when a conversation loses momentum' },
    { slug: 'how-to-tell-if-someone-is-flirting-over-text', label: 'Read the signs of interest over text' },
    { slug: 'what-to-text-after-a-first-date', label: 'Text after a first date' }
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
  'do-i-like-them-or-just-like-the-attention': [
    { slug: 'how-to-tell-if-someone-is-emotionally-available', label: 'Recognize emotional availability' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection while dating' },
    { slug: 'how-to-pace-a-new-relationship-without-losing-yourself', label: 'Find a healthy relationship pace' }
  ],
  'how-to-flirt-without-coming-on-too-strong': [
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection while dating' },
    { slug: 'build-real-connection-first-date', label: 'Build a real connection on a first date' },
    { slug: 'how-to-tell-if-someone-is-flirting-over-text', label: 'Read the signs of flirting over text' }
  ],
  'how-to-pace-a-new-relationship-without-losing-yourself': [
    { slug: 'how-to-know-if-you-are-ready-to-date-again', label: 'Know if you are ready to date again' },
    { slug: 'how-to-connect-emotionally-while-dating', label: 'Build emotional connection' },
    { slug: 'texting-boundaries-while-dating', label: 'Set healthy dating boundaries' }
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
  'why-you-procrastinate-on-things-you-care-about': [
    { slug: 'how-to-make-a-big-decision-when-every-option-feels-wrong', label: 'Make a difficult decision without waiting for certainty' },
    { slug: 'why-you-feel-guilty-when-you-rest', label: 'Separate recovery from avoidance' },
    { slug: 'why-you-feel-behind-in-life-when-everyone-else-seems-ahead', label: 'Step outside someone else’s timeline' },
    { slug: 'why-you-overexplain-yourself', label: 'Stop performing for an imagined audience' },
    { slug: 'why-you-keep-checking-your-phone', label: 'Break the automatic distraction loop' }
  ]
};

const renderRelated = (post, posts) => [
  ...getRelatedGuideSlugs(post.slug).flatMap(slug => posts.filter(candidate => candidate.slug === slug)),
  ...posts.filter(candidate => candidate.slug !== post.slug && !getRelatedGuideSlugs(post.slug).includes(candidate.slug))
]
  .slice(0, 3)
  .map((related) => `<a href="/blog/${escapeAttribute(related.slug)}" class="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><span class="text-xs font-bold uppercase tracking-[0.18em] text-pink-300/80">${escapeHtml(related.category)}</span><h3 class="mt-3 text-lg font-bold text-white">${escapeHtml(related.title)}</h3><p class="mt-2 text-sm leading-6 text-white/50">${escapeHtml(related.excerpt)}</p><span class="mt-4 inline-block text-sm font-bold text-pink-200">Read the guide -&gt;</span></a>`)
  .join('');

const renderArticleCta = (compact = false, webOnly = false) => webOnly
  ? `<a href="/" class="mt-8 inline-flex rounded-full bg-pink-500 px-6 py-3 text-sm font-bold text-white">Try Rizz Master free</a>`
  :  `<section class="${compact ? 'my-2 p-6' : 'mt-16 p-7'} rounded-3xl border border-pink-300/15 bg-pink-500/[0.08]"><p class="text-xs font-bold uppercase tracking-[0.22em] text-pink-200/75">Need a second opinion?</p><h2 class="mt-3 text-2xl font-bold text-white">Turn the situation into a send-ready reply.</h2><p class="mt-3 max-w-xl text-sm leading-6 text-white/50">Rizz Master helps you find the right words without losing your personality.</p><a href="${escapeAttribute(PLAY_STORE_URL)}" class="mt-6 inline-flex rounded-2xl bg-pink-500 px-5 py-3.5 text-sm font-bold text-white">Get it on Google Play</a></section>`;

const renderArticle = (post, posts) => {
  const promotionLayout = getArticlePromotionLayout(post.slug, post.sections.length);
  const reviewPromotionLayout = promotionLayout.ebook;
  const middleIndex = promotionLayout.firstIndex;
  const author = post.author ? EDITORIAL_AUTHORS[post.author] : null;
  const authorLine = author ? `<p class="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/40">By ${escapeHtml(author.name)} <span class="text-white/20">&middot;</span> ${escapeHtml(author.role)}</p>` : '';
  const middlePromotion = post.webOnly ? '' : reviewPromotionLayout ? `<aside aria-label="Ebook promotion" class="my-2 flex items-center gap-5 rounded-3xl border border-pink-300/25 bg-pink-500/10 p-5 md:p-7"><picture class="w-24 shrink-0 sm:w-36"><source type="image/webp" srcset="/promotions/make-her-think-about-you-cover.webp"><img src="/promotions/make-her-think-about-you-cover.png" alt="Make Her Think About You Every Night by Amelia Smith" width="600" height="600" loading="lazy" class="aspect-square w-full rounded-xl object-contain"></picture><div><p class="text-xs font-bold text-pink-200/75">Our ebook</p><h2 class="mt-2 text-xl font-bold text-white sm:text-2xl">Make Her Think About You Every Night</h2><p class="mt-3 text-sm leading-6 text-white/60">A private guide to words, timing, and tension that lingers.</p><a href="https://ameliasmithreal.gumroad.com/l/yzcpp" target="_blank" rel="noopener noreferrer" class="mt-4 inline-flex rounded-full bg-pink-500 px-5 py-3 text-sm font-bold text-white">Get the PDF →</a></div></aside>` : renderArticleCta(true);
  const articleSections = post.sections.map((section, index) => `${index === middleIndex ? middlePromotion : ''}${reviewPromotionLayout && index === promotionLayout.appIndex ? renderArticleCta() : ''}<section><h2 class="text-2xl font-bold tracking-tight text-white md:text-3xl">${escapeHtml(section.heading)}</h2>${section.paragraphs.map((paragraph) => `<p class="mt-5 text-base leading-8 text-white/60">${escapeHtml(paragraph)}</p>`).join('')}${renderSectionImage(section)}${renderBullets(section.bullets)}</section>`).join('');
  const internalLinks = (articleInternalLinks[post.slug] || posts
    .filter((candidate) => candidate.slug !== post.slug)
    .slice(0, 3)
    .map((related) => ({ slug: related.slug, label: related.title })))
    .map((link) => `<a href="/blog/${escapeAttribute(link.slug)}" class="rounded-full border border-white/10 bg-black/20 px-3.5 py-2 text-xs font-bold text-white/65">${escapeHtml(link.label)} -&gt;</a>`)
    .join('') + (PICKUP_LINE_GUIDE_SLUGS.includes(post.slug)
      ? '<a href="/rizzline-pickup-lines" class="rounded-full border border-pink-300/20 px-3.5 py-2 text-xs font-bold text-pink-200">Browse Rizzline pickup lines by vibe</a>'
      : '');

  return `<main class="marketing-container marketing-page-padding"><a href="/blog" class="mb-10 inline-flex items-center gap-2 text-sm font-bold text-white/45">&lt;- Back to the blog</a><article class="mx-auto max-w-3xl"><div class="flex flex-wrap items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-white/35"><span class="text-pink-300/80">${escapeHtml(post.category)}</span><span aria-hidden="true">&bull;</span><span>${escapeHtml(post.readingTime)}</span><span aria-hidden="true">&bull;</span><time datetime="${escapeAttribute(post.date)}">${escapeHtml(dateLabel(post.date))}</time></div><h1 class="mt-6 ${post.webOnly ? 'text-3xl sm:text-4xl' : 'text-4xl'} font-black leading-[1.05] tracking-[-0.04em] text-white md:text-6xl">${escapeHtml(post.title)}</h1>${authorLine}<p class="mt-7 text-lg leading-8 text-white/55">${escapeHtml(post.description)}</p>${post.image ? `<figure class="mt-9 overflow-hidden rounded-3xl border border-pink-300/15 bg-black/20"><picture>${post.imageWebp ? `<source type="image/webp" srcset="${escapeAttribute(post.imageWebp)}">` : ''}<img src="${escapeAttribute(post.image)}" alt="${escapeAttribute(post.imageAlt || post.title)}" class="${post.webOnly ? 'w-full' : 'aspect-[16/9] w-full object-cover'}"></picture><figcaption class="border-t border-white/10 px-5 py-3 text-xs text-white/35">${escapeHtml(post.imageCaption || 'A better follow-up is clear, calm, and gives the other person room to choose.')}</figcaption></figure>` : ''}<div class="mt-10 space-y-5"><aside class="relative overflow-hidden rounded-3xl border border-pink-300/20 bg-pink-500/[0.08] p-6"><p class="text-xs font-black uppercase tracking-[0.2em] text-pink-200/80">Quick answer</p><p class="mt-3 text-base leading-7 text-white/75">${escapeHtml(post.excerpt)}</p></aside>${post.webOnly ? '' : `<nav aria-label="Related dating guides" class="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6"><p class="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Continue reading</p><div class="mt-4 flex flex-wrap gap-2.5">${internalLinks}</div></nav>`}${post.webOnly ? '' : renderResources(post)}</div><div class="mt-12 space-y-12">${articleSections}</div>${post.webOnly ? renderFaqs(post) : ''}${reviewPromotionLayout ? '' : renderArticleCta(false, post.webOnly)}<section class="mt-20 border-t border-white/10 pt-12"><p class="text-xs font-black uppercase tracking-[0.2em] text-pink-200/75">Keep reading</p><h2 class="mt-3 text-2xl font-black text-white md:text-3xl">More help for your next text</h2><div class="mt-7 grid gap-4 md:grid-cols-3">${renderRelated(post, posts)}</div></section></article></main><footer class="marketing-container border-t border-white/10 py-10 text-sm text-white/45"><a href="/blog">Blog</a> <a href="/privacy" class="ml-4">Privacy</a> <a href="/terms" class="ml-4">Terms</a> <a href="/support" class="ml-4">Support</a></footer>`;
};

const renderBlogIndex = (posts) => `<main class="marketing-container marketing-page-padding"><div class="max-w-3xl"><p class="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">The Rizz Master blog</p><h1 class="mt-5 text-5xl font-black tracking-[-0.04em] text-white md:text-7xl">Better texts start with a better next move.</h1><p class="mt-6 max-w-2xl text-lg leading-8 text-white/55">Practical texting and dating advice for the conversations you want to handle with a little more confidence.</p></div><div class="mt-16 grid gap-5 md:grid-cols-2">${posts.map((post) => `<article class="rounded-3xl border border-white/10 bg-white/[0.03] p-5"><a href="/blog/${escapeAttribute(post.slug)}">${post.image ? `<img src="${escapeAttribute(post.image)}" alt="${escapeAttribute(post.imageAlt || post.title)}" class="aspect-[16/9] w-full rounded-2xl ${post.webOnly ? 'object-contain' : 'object-cover'}">` : ''}<p class="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-pink-300/80">${escapeHtml(post.category)} &bull; ${escapeHtml(post.readingTime)}</p><h2 class="mt-3 text-xl font-bold text-white">${escapeHtml(post.title)}</h2><p class="mt-3 text-sm leading-6 text-white/55">${escapeHtml(post.excerpt)}</p><span class="mt-5 inline-block text-sm font-bold text-pink-200">Read the guide -&gt;</span></a></article>`).join('')}</div></main><footer class="marketing-container border-t border-white/10 py-10 text-sm text-white/45"><a href="/landing">Rizz Master</a> <a href="/privacy" class="ml-4">Privacy</a> <a href="/terms" class="ml-4">Terms</a> <a href="/support" class="ml-4">Support</a></footer>`;

const renderLanding = (posts, playStoreUrl) => `<main><section class="marketing-hero relative overflow-hidden"><div class="marketing-grid absolute inset-0 opacity-60"></div><div class="marketing-container relative grid items-center gap-16 pb-20 pt-16 md:grid-cols-[1.05fr_0.95fr] md:pb-28 md:pt-24"><div class="relative z-10 max-w-2xl"><p class="marketing-kicker mb-6 inline-flex items-center gap-2 rounded-full border border-pink-300/15 bg-pink-300/[0.06] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-pink-100/75">AI dating assistant</p><h1 class="max-w-xl text-5xl font-black leading-[0.98] tracking-[-0.06em] text-white sm:text-6xl md:text-7xl">Never run out of <span class="marketing-text-gradient">replies</span> again.</h1><p class="mt-7 max-w-xl text-lg leading-8 text-white/58 md:text-xl">Rizz Master helps you create thoughtful replies, dating bios, openers, and conversation starters when you know what you feel but not what to say.</p><div class="mt-9 flex flex-col gap-3 sm:flex-row"><a href="${escapeAttribute(playStoreUrl)}" target="_blank" rel="noreferrer" class="marketing-cta-primary inline-flex items-center justify-center rounded-2xl px-5 py-3.5 text-sm font-bold text-white">Get it on Google Play</a><a href="/blog" class="inline-flex items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-3.5 text-sm font-bold text-white/75">Read dating advice</a></div></div><div class="marketing-card relative min-h-[280px] overflow-hidden p-6 md:min-h-[360px]"><div class="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-pink-500/20 blur-3xl"></div><p class="relative text-xs font-bold uppercase tracking-[0.22em] text-pink-200/75">A better next move</p><div class="relative mt-8 space-y-3"><div class="rounded-2xl rounded-tl-sm border border-white/10 bg-black/30 px-4 py-3 text-sm text-white/50">They said: "haha, maybe"</div><div class="ml-8 rounded-2xl rounded-tr-sm border border-pink-300/20 bg-pink-500/[0.12] px-4 py-3 text-sm leading-6 text-white/85">Keep the maybe. What would make it a yes?</div><div class="mt-8 flex items-center gap-3 text-xs text-white/40"><span class="h-2 w-2 rounded-full bg-pink-300 shadow-[0_0_12px_rgba(244,114,182,0.9)]"></span> Pick a tone. Make it yours.</div></div></div></div></section><section class="marketing-section marketing-container"><div class="max-w-3xl"><p class="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">For the moments that matter</p><h2 class="mt-4 text-3xl font-black tracking-tight text-white sm:text-4xl md:text-5xl">Less staring. More real conversation.</h2><p class="mt-5 text-base leading-7 text-white/55">Use a little AI support without handing over your personality. Add the situation, choose the energy, and get options you can actually send.</p></div><div class="mt-12 grid gap-4 md:grid-cols-3"><article class="marketing-card p-6"><span class="text-xs font-black tracking-[0.2em] text-pink-300/60">01</span><h3 class="mt-8 text-xl font-bold text-white">Reply with personality</h3><p class="mt-3 text-sm leading-6 text-white/50">Turn dry messages, awkward pauses, and good news into a natural next move.</p></article><article class="marketing-card p-6"><span class="text-xs font-black tracking-[0.2em] text-pink-300/60">02</span><h3 class="mt-8 text-xl font-bold text-white">Build a better profile</h3><p class="mt-3 text-sm leading-6 text-white/50">Find dating bio ideas and openers that show what makes you interesting.</p></article><article class="marketing-card p-6"><span class="text-xs font-black tracking-[0.2em] text-pink-300/60">03</span><h3 class="mt-8 text-xl font-bold text-white">Think through the situation</h3><p class="mt-3 text-sm leading-6 text-white/50">Use Rizz AI Coach to understand the vibe, set a boundary, or decide what to do next.</p></article></div></section><section class="marketing-section marketing-container"><div class="grid gap-4 rounded-[2rem] border border-white/[0.08] bg-gradient-to-br from-pink-500/[0.08] via-white/[0.02] to-purple-500/[0.07] p-6 md:grid-cols-2 md:p-10"><div><p class="text-xs font-bold uppercase tracking-[0.25em] text-pink-300/80">How it works</p><h2 class="mt-4 text-3xl font-black tracking-tight text-white">From overthinking to send-ready in three steps.</h2></div><div class="space-y-5 text-sm leading-7 text-white/55"><p><strong class="text-white">1. Add context.</strong> Paste the message, describe the date, or share what you want to say.</p><p><strong class="text-white">2. Choose your tone.</strong> Go playful, flirty, funny, direct, wholesome, or thoughtful.</p><p><strong class="text-white">3. Make the call.</strong> Use the suggestion as-is, edit it, or let it spark your own words.</p></div></div></section><section class="marketing-section marketing-container"><div class="flex flex-col gap-5 md:flex-row md:items-end md:justify-between"><div class="max-w-2xl"><p class="text-xs font-bold uppercase tracking-[0.25em] text-pink-300/80">From the blog</p><h2 class="mt-4 text-3xl font-black tracking-tight text-white sm:text-4xl">Practical advice for modern dating.</h2><p class="mt-4 text-base leading-7 text-white/55">Read clear guides about texting, boundaries, emotional connection, dating apps, and the conversations you keep replaying.</p></div><a href="/blog" class="whitespace-nowrap text-sm font-bold text-pink-200">Explore all guides -&gt;</a></div><div class="mt-10 grid gap-4 md:grid-cols-3">${posts.slice(0, 3).map((post) => `<article class="marketing-card p-5"><p class="text-xs font-bold uppercase tracking-[0.16em] text-pink-300/80">${escapeHtml(post.category)}</p><h3 class="mt-3 text-lg font-bold leading-snug text-white">${escapeHtml(post.title)}</h3><p class="mt-3 text-sm leading-6 text-white/50">${escapeHtml(post.excerpt)}</p><a href="/blog/${escapeAttribute(post.slug)}" class="mt-5 inline-block text-sm font-bold text-pink-200">Read the guide -&gt;</a></article>`).join('')}</div></section><section class="relative overflow-hidden border-y border-white/[0.08] bg-gradient-to-br from-pink-500/10 via-black to-purple-500/10"><div class="marketing-container relative py-20 text-center md:py-28"><p class="text-xs font-bold uppercase tracking-[0.25em] text-pink-300/80">Your next message is closer than you think</p><h2 class="mx-auto mt-5 max-w-2xl text-4xl font-black tracking-tight text-white md:text-6xl">Show up as yourself, just less stuck.</h2><p class="mx-auto mt-5 max-w-lg text-base text-white/50">Get a second opinion for the moments you want to handle well.</p><a href="${escapeAttribute(playStoreUrl)}" target="_blank" rel="noreferrer" class="marketing-cta-primary mt-8 inline-flex rounded-2xl px-5 py-3.5 text-sm font-bold text-white">Try Rizz Master free</a></div></section></main><footer class="marketing-container border-t border-white/10 py-10 text-sm text-white/45"><a href="/blog">Blog</a> <a href="/privacy" class="ml-4">Privacy</a> <a href="/terms" class="ml-4">Terms</a> <a href="/support" class="ml-4">Support</a></footer>`;

const renderLegalPage = (page) => {
  const sections = page.sections.map((section) => `<section class="rounded-3xl border border-white/10 bg-white/[0.03] p-6 md:p-8"><h2 class="text-xl font-bold text-white">${escapeHtml(section.heading)}</h2>${(section.paragraphs || []).map((paragraph) => `<p class="mt-3 text-sm leading-7 text-white/55">${escapeHtml(paragraph)}</p>`).join('')}${section.bullets?.length ? `<ul class="mt-4 space-y-2 text-sm leading-7 text-white/55">${section.bullets.map((bullet) => `<li class="flex gap-3"><span class="mt-3 h-1.5 w-1.5 shrink-0 rounded-full bg-pink-300" aria-hidden="true"></span><span>${escapeHtml(bullet)}</span></li>`).join('')}</ul>` : ''}</section>`).join('');
  return `<main class="marketing-container marketing-page-padding"><a href="/landing" class="mb-10 inline-flex items-center gap-2 text-sm font-bold text-white/45">&lt;- Back home</a><div class="max-w-3xl"><p class="text-xs font-bold uppercase tracking-[0.28em] text-pink-300/80">${escapeHtml(page.eyebrow)}</p><h1 class="mt-5 text-5xl font-black tracking-[-0.04em] text-white md:text-7xl">${escapeHtml(page.title)}</h1><p class="mt-6 text-lg leading-8 text-white/55">${escapeHtml(page.intro)}</p><p class="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/30">Last updated ${escapeHtml(page.updatedAt)}</p></div><div class="mt-12 max-w-3xl space-y-5">${sections}</div><a href="${escapeAttribute(page.actionHref)}" class="mt-8 inline-flex rounded-2xl border border-white/15 bg-white/[0.05] px-5 py-3.5 text-sm font-bold text-white">${escapeHtml(page.actionLabel)}</a></main><footer class="marketing-container border-t border-white/10 py-10 text-sm text-white/45"><a href="/landing">Rizz Master</a> <a href="/blog" class="ml-4">Blog</a> <a href="/privacy" class="ml-4">Privacy</a> <a href="/terms" class="ml-4">Terms</a> <a href="/support" class="ml-4">Support</a></footer>`;
};

const setArticleMetadata = (html, post) => {
  html = html.replace('A better follow-up is clear, calm, and gives the other person room to choose.', escapeHtml(post.imageCaption || 'A better follow-up is clear, calm, and gives the other person room to choose.'));
  const title = `${post.seoTitle || post.title} | Rizz Master`;
  const canonical = `https://rizzmaster.online/blog/${post.slug}`;
  const metadata = {
    title,
    description: post.description,
    keywords: post.keywords.join(', '),
    type: 'article',
    url: canonical,
    image: post.image ? `https://rizzmaster.online${post.image}` : ''
  };

  let result = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(metadata.title)}</title>`)
    .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow" />')
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeAttribute(metadata.description)}" />`)
    .replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeAttribute(metadata.title)}" />`)
    .replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeAttribute(metadata.description)}" />`)
    .replace(/<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="${metadata.type}" />`)
    .replace(/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${escapeAttribute(metadata.url)}" />`)
    .replace(/<link\s+rel="canonical"[^>]*>/i, '');

  result = result.replace('</head>', `<meta name="keywords" content="${escapeAttribute(metadata.keywords)}" />\n<link rel="canonical" href="${escapeAttribute(metadata.url)}" />\n${metadata.image ? `<meta property="og:image" content="${escapeAttribute(metadata.image)}" />` : ''}\n<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updatedAt,
    keywords: post.keywords.join(', '),
    articleSection: post.category,
    ...(post.image ? { image: metadata.image } : {}),
    author: post.author
      ? { '@type': 'Organization', name: `${EDITORIAL_AUTHORS[post.author].name} - ${EDITORIAL_AUTHORS[post.author].role}`, description: EDITORIAL_AUTHORS[post.author].bio }
      : { '@type': 'Organization', name: 'Rizz Master' },
    publisher: { '@type': 'Organization', name: 'Rizz Master' },
    mainEntityOfPage: canonical
  })}</script>\n</head>`);

  return withEditorialAds(result);
};

const setIndexMetadata = (html) => html
  .replace(/<title>[\s\S]*?<\/title>/i, '<title>Rizz Master Blog | Better texts, better dates</title>')
  .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow" />')
  .replace(/<meta\s+name="description"[^>]*>/i, '<meta name="description" content="Practical texting, dating app, opener, and profile advice for better conversations." />')
  .replace(/<meta\s+property="og:title"[^>]*>/i, '<meta property="og:title" content="Rizz Master Blog | Better texts, better dates" />')
  .replace(/<meta\s+property="og:description"[^>]*>/i, '<meta property="og:description" content="Practical texting, dating app, opener, and profile advice for better conversations." />')
  .replace(/<meta\s+property="og:type"[^>]*>/i, '<meta property="og:type" content="website" />')
  .replace(/<meta\s+property="og:url"[^>]*>/i, '<meta property="og:url" content="https://rizzmaster.online/blog" />')
  .replace(/<div id="root">[\s\S]*?<\/div>\s*<\/body>/i, `<div id="root" data-prerendered="true">${renderBlogIndex(BLOG_POSTS)}</div>\n</body>`)
  .replace('</head>', `${ADSENSE_SCRIPT}\n<link rel="canonical" href="https://rizzmaster.online/blog" />\n<script type="application/ld+json">{"@context":"https://schema.org","@type":"CollectionPage","name":"Rizz Master Blog","url":"https://rizzmaster.online/blog"}</script>\n</head>`);

const setLandingMetadata = (html) => html
  .replace(/<title>[\s\S]*?<\/title>/i, '<title>Rizz Master | AI Dating Assistant for Better Conversations</title>')
  .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow" />')
  .replace(/<meta\s+name="description"[^>]*>/i, '<meta name="description" content="Rizz Master helps you write better replies, dating bios, openers, and handle real dating moments with more confidence." />')
  .replace(/<meta\s+property="og:title"[^>]*>/i, '<meta property="og:title" content="Rizz Master | AI Dating Assistant for Better Conversations" />')
  .replace(/<meta\s+property="og:description"[^>]*>/i, '<meta property="og:description" content="Get a second opinion for replies, dating bios, openers, and the conversations you keep replaying." />')
  .replace(/<meta\s+property="og:type"[^>]*>/i, '<meta property="og:type" content="website" />')
  .replace(/<meta\s+property="og:url"[^>]*>/i, '<meta property="og:url" content="https://rizzmaster.online/landing" />')
  .replace(/<div id="root">[\s\S]*?<\/div>\s*<\/body>/i, `<div id="root" data-prerendered="true">${renderLanding(BLOG_POSTS, PLAY_STORE_URL)}</div>\n</body>`)
  .replace('</head>', '<link rel="canonical" href="https://rizzmaster.online/landing" />\n<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Rizz Master","url":"https://rizzmaster.online/landing","description":"AI dating assistant for replies, dating bios, openers, and conversation coaching."}</script>\n</head>');

const setLegalMetadata = (html, key, page) => {
  const canonical = `https://rizzmaster.online/${key}`;
  const schema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: page.title,
    description: page.intro,
    url: canonical,
  }).replaceAll('<', '\\u003c');
  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(page.title)} | Rizz Master</title>`)
    .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow" />')
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeAttribute(page.intro)}" />`)
    .replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeAttribute(page.title)} | Rizz Master" />`)
    .replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeAttribute(page.intro)}" />`)
    .replace(/<meta\s+property="og:type"[^>]*>/i, '<meta property="og:type" content="website" />')
    .replace(/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${escapeAttribute(canonical)}" />`)
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace(/<div id="root">[\s\S]*?<\/div>\s*<\/body>/i, `<div id="root" data-prerendered="true">${renderLegalPage(page)}</div>\n</body>`)
    .replace('</head>', `<link rel="canonical" href="${escapeAttribute(canonical)}" />\n<script type="application/ld+json">${schema}</script>\n</head>`);
};

const createPageShell = (shell, body) => shell
  .replace(/(\s(?:src|href)=")\.\/assets\//g, '$1/assets/')
  .replace(/(\s(?:src|href)=")\.\/logo\.png/g, '$1/logo.png')
  .replace(/<div id="root">[\s\S]*?<\/div>\s*<\/body>/i, `<div id="root" data-prerendered="true">${body}</div>\n</body>`);

const writePage = async (route, html) => {
  const outputPath = join(distRoot, route, 'index.html');
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, 'utf8');
};

const { BLOG_POSTS, EDITORIAL_AUTHORS, PLAY_STORE_URL } = await loadMarketingContent();
const { getRelatedGuideSlugs, PICKUP_LINE_GUIDE_SLUGS, getArticlePromotionLayout } = await loadTypeScriptModule(join(projectRoot, 'services/editorialDiscovery.ts'));
const { MARKETING_LEGAL_PAGES } = await loadMarketingLegal();
const shell = await readFile(shellPath, 'utf8');

// Render the same web-only React page used in the browser, including examples
// and the initial catalog. No native project or Capacitor sync is involved.
const { RIZZLINE_SEO, RIZZLINE_SCHEMA } = await loadTypeScriptModule(join(projectRoot, 'components/rizzline/pageContent.ts'));
// The tool's CSS is loaded as a route chunk. Include it in the prerendered
// document too, so the initial frame and JavaScript-disabled page are styled.
const rizzlineStylesheet = (await readdir(join(distRoot, 'assets'))).find(file => /^RizzlinePage-.*\.css$/.test(file));
if (!rizzlineStylesheet) throw new Error('Rizzline stylesheet missing from build output');
const rizzlineSsr = await createServer({
  root: projectRoot,
  configFile: false,
  server: { middlewareMode: true, watch: null },
  appType: 'custom',
});
try {
  const { WEB_FEATURES } = await loadTypeScriptModule(join(projectRoot, 'services/webFeatures.ts'));
  const { default: WebFeaturePage } = await rizzlineSsr.ssrLoadModule('/components/WebFeaturePage.tsx');
  for (const feature of WEB_FEATURES) {
    const url = `https://rizzmaster.online/${feature.slug}`;
    const title = escapeHtml(feature.title + ' | Rizz Master');
    const description = escapeAttribute(feature.description);
    const image = new URL(feature.image?.src || '/logo.png', url).href;
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      url,
      name: feature.title,
      description: feature.description,
      dateModified: feature.updatedAt,
      isPartOf: { '@id': 'https://rizzmaster.online/#website' },
      about: { '@id': 'https://rizzmaster.online/#app' },
    };
    const body = renderToStaticMarkup(createElement(WebFeaturePage, { feature }));
    const html = createPageShell(shell, body)
      .replace(/<script type="module"[^>]*><\/script>/g, '')
      .replace(/<link rel="modulepreload"[^>]*>/g, '')
      .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1" />')
      .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
      .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${description}" />`)
      .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${title}" />`)
      .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${description}" />`)
      .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}" />`)
      .replace('</head>', `<link rel="canonical" href="${url}" />
<meta property="og:image" content="${escapeAttribute(image)}" />
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>
</head>`);
    await writePage(feature.slug, html);
  }

  const { default: WebHomeGuide, webPremiumPrices } = await rizzlineSsr.ssrLoadModule('/components/WebHomeGuide.tsx');
  const homeBody = renderToStaticMarkup(createElement('main', { className: 'py-8' },
    createElement('h1', { className: 'text-center text-3xl font-bold text-white' }, 'Rizz Master'),
    createElement(WebHomeGuide),
  ));
  const homeUrl = 'https://rizzmaster.online/';
  const publisher = { '@id': `${homeUrl}#publisher` };
  const homeSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', ...publisher, name: 'Vantalum Studio' },
      {
        '@type': 'WebSite', '@id': `${homeUrl}#website`, url: homeUrl,
        name: 'Rizz Master', alternateName: 'Rizzmaster.online', publisher,
      },
      {
        '@type': 'WebApplication', '@id': `${homeUrl}#app`, url: homeUrl,
        name: 'Rizz Master', alternateName: 'Rizzmaster.online', publisher,
        applicationCategory: 'LifestyleApplication',
        browserRequirements: 'Requires a web browser with JavaScript enabled',
        image: `${homeUrl}logo.png`,
        description: 'AI dating assistant with three daily free credits. Try Chat Reply, Profile Bio and Rizz AI Coach as a guest.',
        featureList: [
          'Tease, Smooth and Chaotic replies from a text or chat screenshot',
          'Optional reply vibe and short, medium or long responses',
          'Save a favorite reply or share it as a card',
          'Dating profile bio generator',
          'Rizz AI Coach',
        ],
        offers: [
          { '@type': 'Offer', name: 'Free web access', price: 0, priceCurrency: 'USD' },
          ...Object.entries(webPremiumPrices).map(([period, price]) => ({
            '@type': 'Offer', name: `Premium ${period} subscription`,
            description: 'Standard price in USD. Regional discounts may apply.',
            price, priceCurrency: 'USD',
          })),
        ],
      },
    ],
  };
  const homeHtml = createPageShell(shell, homeBody)
    .replace('</head>', `<link rel="canonical" href="${homeUrl}" />\n<script id="rizzmaster-home-schema" type="application/ld+json">${JSON.stringify(homeSchema)}</script>\n</head>`);
  await writeFile(shellPath, homeHtml, 'utf8');

  const { default: RizzlinePage } = await rizzlineSsr.ssrLoadModule('/components/rizzline/RizzlinePage.tsx');
  const rizzlineBody = `<div class="marketing-site min-h-screen overflow-x-hidden bg-[#050407] text-white"><header class="border-b border-white/10"><nav class="marketing-container flex flex-wrap items-center gap-6 py-6 text-sm" aria-label="Site navigation"><a href="/landing" class="font-bold text-pink-200">Rizz Master</a><a href="/" class="text-white/70">Chat Reply</a><a href="/rizzline-pickup-lines" aria-current="page" class="text-white/90">Rizzline</a><a href="/blog" class="text-white/70">Blog</a></nav></header>${renderToStaticMarkup(createElement(RizzlinePage))}<footer class="marketing-container flex flex-wrap gap-6 border-t border-white/10 py-10 text-sm text-white/65"><a href="/landing">Rizz Master</a><a href="/rizzline-pickup-lines">Rizzline</a><a href="/blog">Blog</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></footer></div>`;
  const rizzlineHtml = createPageShell(shell, rizzlineBody)
    .replace('</head>', `<link rel="stylesheet" href="/assets/${escapeAttribute(rizzlineStylesheet)}" />\n</head>`)
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(RIZZLINE_SEO.title)}</title>`)
    .replace(/<meta\s+name="viewport"[^>]*>/i, '<meta name="viewport" content="width=device-width, initial-scale=1.0" />')
    .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow" />')
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeAttribute(RIZZLINE_SEO.description)}" />`)
    .replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeAttribute(RIZZLINE_SEO.title)}" />`)
    .replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeAttribute(RIZZLINE_SEO.description)}" />`)
    .replace(/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${RIZZLINE_SEO.url}" />`)
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace('</head>', `<link rel="canonical" href="${RIZZLINE_SEO.url}" />\n<meta property="og:image" content="${RIZZLINE_SEO.image}" />\n<meta name="twitter:card" content="summary_large_image" />\n<meta name="twitter:title" content="${escapeAttribute(RIZZLINE_SEO.title)}" />\n<meta name="twitter:description" content="${escapeAttribute(RIZZLINE_SEO.description)}" />\n<meta name="twitter:image" content="${RIZZLINE_SEO.image}" />\n<script id="rizzmaster-seo-schema" type="application/ld+json">${JSON.stringify(RIZZLINE_SCHEMA).replaceAll('<', '\\u003c')}</script>\n</head>`);
  await writePage('rizzline-pickup-lines', withEditorialAds(rizzlineHtml));
} finally {
  await rizzlineSsr.close();
}

await writePage('landing', setLandingMetadata(createPageShell(shell, renderLanding(BLOG_POSTS, PLAY_STORE_URL))));
await writePage('blog', setIndexMetadata(createPageShell(shell, renderBlogIndex(BLOG_POSTS))));
for (const post of BLOG_POSTS) {
  await writePage(`blog/${post.slug}`, setArticleMetadata(createPageShell(shell, renderArticle(post, BLOG_POSTS)), post));
}

for (const [key, page] of Object.entries(MARKETING_LEGAL_PAGES)) {
  await writePage(key, setLegalMetadata(createPageShell(shell, renderLegalPage(page)), key, page));
}

console.log(`Prerendered Rizzline, the landing page, ${BLOG_POSTS.length} blog articles, the blog index, and legal pages.`);

