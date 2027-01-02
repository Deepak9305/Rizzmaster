import React from 'react';

interface WebHomeGuideProps {
  onPremium?: () => void;
  isPremium?: boolean;
  onTryGuest?: () => void;
  onReturnToTool?: () => void;
}

export const webPremiumPrices = { weekly: '4.99', monthly: '15.99' };

const examples = [
  ['Tease', 'You missed me already? I was gone for ten minutes.'],
  ['Smooth', 'I was hoping you’d say that. I miss you too.'],
  ['Chaotic', 'I’m turning this bus around. Somebody tell the driver.'],
];

export default function WebHomeGuide({ onPremium, isPremium, onTryGuest, onReturnToTool }: WebHomeGuideProps) {
  return (
    <section aria-label="About Rizz Master" className="mx-auto w-full max-w-5xl px-4 py-10 text-left text-sm leading-6 text-white/75">
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Rizz Master AI Dating Assistant</h2>
          <p className="mt-3 text-base leading-7">
            You know you like them. How do you say it without sounding like you rehearsed it? Paste their text and get three replies, from a little teasing to a straight-up confession.
          </p>
        </div>
        {!isPremium && (
          <div className="rounded-2xl border border-pink-300/20 bg-pink-500/10 p-5 md:max-w-sm">
            <h3 className="text-lg font-bold text-pink-100">3 free credits every day</h3>
            <p className="mt-1">No sign-up needed. Use your 3 credits for three text requests or one screenshot and one text request.</p>
            {(onTryGuest || onReturnToTool) && (
              <button type="button" onClick={onTryGuest || onReturnToTool} className="mt-4 w-full rounded-xl bg-pink-600 px-4 py-3 text-center font-bold text-white hover:bg-pink-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                {onTryGuest ? 'Try Rizz Master free as a guest' : 'Back to the tool'}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="mt-8 grid gap-7 md:grid-cols-2 md:gap-10">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
          <h3 className="text-base font-bold text-white">They texted “I miss you already.”</h3>
          <p className="mt-2">Pick a vibe like Flirty, Funny or Nonchalant. Choose a short, medium or long reply.</p>
          <dl className="mt-4 space-y-3">
            {examples.map(([style, reply]) => (
              <div key={style} className="grid grid-cols-[4.5rem_1fr] gap-2">
                <dt className="font-semibold text-pink-300">{style}</dt>
                <dd>“{reply}”</dd>
              </div>
            ))}
          </dl>
          <a href="/ai-text-reply-generator" className="mt-2 inline-block text-pink-200 underline underline-offset-4">See how context changes a text reply</a>
          <p className="mt-4 border-t border-white/10 pt-3">Save your favorite or share it as a card. The card shows your chosen reply and leaves out the original chat and screenshot.</p>
        </div>
        <div className="space-y-4">
          <div>
            <h3 className="text-base font-bold text-white">Upload a chat screenshot</h3>
            <p>“You owe me one” hits differently after a bet. Show Chat Reply the conversation so it can pick up the joke.</p>
            <a href="/screenshot-chat-analyzer" className="mt-1 inline-block text-pink-200 underline underline-offset-4">See how the chat screenshot analyzer works</a>
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Write a dating profile bio</h3>
            <p>Tell Profile Bio you bake on Sundays and take requests. Give your next match an easy first question about their favorite dessert.</p>
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Ask Rizz AI Coach</h3>
            <p>Had a great first date? Ask “How do I suggest Friday when I know they work late?”</p>
          </div>
        </div>
      </div>
      <a href="/blog/what-is-rizz-master" className="mt-5 inline-block font-medium text-pink-200 underline underline-offset-4">What Is Rizz Master and Why Do People Use It?</a>
      <div className="mt-7 grid gap-5 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5 md:grid-cols-2 md:gap-10">
        <div>
          <h3 className="text-lg font-bold text-white">Why get Rizz Master Premium?</h3>
          <p className="mt-2">Try a bolder reply, then ask your coach how to turn it into a date. Premium gives you <strong className="text-white">unlimited generations</strong>, every reply and bio style, all 4 Coach personas and room for 3 custom personas.</p>
          <a href="/blog/is-rizz-master-premium-worth-it" className="mt-3 inline-block font-medium text-amber-200 underline underline-offset-4">Is Premium worth it?</a>
        </div>
        <div>
          <p className="font-bold text-amber-200">Standard prices in USD</p>
          <p className="text-lg font-bold text-white">${webPremiumPrices.weekly}/week or ${webPremiumPrices.monthly}/month</p>
          <p className="mt-1">Purchasing Power Parity pricing offers up to 50% off in eligible countries.</p>
          <p className="mt-2 text-xs leading-5 text-white/65">Plans renew automatically. Cancel anytime in the billing portal.</p>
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
