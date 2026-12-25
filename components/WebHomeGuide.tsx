import React from 'react';

interface WebHomeGuideProps {
  onPremium?: () => void;
  isPremium?: boolean;
}

const examples = [
  ['Tease', 'You missed me already? I was gone for ten minutes.'],
  ['Smooth', 'I was hoping you’d say that. I miss you too.'],
  ['Chaotic', 'I’m turning this bus around. Somebody tell the driver.'],
];

export default function WebHomeGuide({ onPremium, isPremium }: WebHomeGuideProps) {
  return (
    <section aria-label="About Rizz Master" className="mx-auto w-full max-w-5xl px-4 py-10 text-left text-sm leading-6 text-white/75">
      <div className="grid gap-8 md:grid-cols-2 md:gap-12">
        <div>
          <h2 className="text-xl font-bold text-white">What should I text back?</h2>
          <p className="mt-2">Rizz Master is an AI dating assistant. Paste a message or upload a chat screenshot to get three replies. You can also write a dating bio or ask Rizz AI Coach for advice.</p>
          <p className="mt-5 font-semibold text-white">They texted “I miss you already.”</p>
          <dl className="mt-2 space-y-2">
            {examples.map(([style, reply]) => (
              <div key={style} className="grid grid-cols-[4.5rem_1fr] gap-2">
                <dt className="font-semibold text-pink-300">{style}</dt>
                <dd>“{reply}”</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5">
          <h2 className="text-xl font-bold text-white">Why get Rizz Master Premium?</h2>
          <p className="mt-2">Free web users get 3 credits a day. A text request costs 1 credit and a screenshot costs 2. That’s one screenshot and one follow-up.</p>
          <p className="mt-3">With <strong className="text-white">unlimited generations</strong>, you can keep going as the conversation changes. Unlock every reply and bio style, all 4 Coach personas and 3 custom personas.</p>
          <p className="mt-4 font-bold text-amber-200">Standard prices in USD</p>
          <p className="text-lg font-bold text-white">$4.99/week or $15.99/month</p>
          <p className="mt-1">Purchasing Power Parity pricing offers up to 50% off in eligible countries.</p>
          <p className="mt-2 text-xs leading-5 text-white/65">Plans renew automatically. Cancel anytime in the billing portal.</p>
          <a href="/blog/is-rizz-master-premium-worth-it" className="mt-3 inline-block font-medium text-amber-200 underline underline-offset-4">Is Premium worth it?</a>
          {onPremium && !isPremium && (
            <button type="button" onClick={onPremium} className="mt-4 w-full rounded-xl bg-amber-300 px-4 py-3 font-bold text-black hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              See my price
            </button>
          )}
        </div>
      </div>
      <nav aria-label="More from Rizz Master" className="mt-6 flex flex-wrap gap-x-6 gap-y-2 font-medium text-pink-200">
        <a href="/blog" className="hover:underline">Dating and texting guides</a>
        <a href="/rizzline-pickup-lines" className="hover:underline">Pickup lines</a>
        <a href="/support" className="hover:underline">Help and billing</a>
      </nav>
    </section>
  );
}
