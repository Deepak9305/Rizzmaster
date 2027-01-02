import React from 'react';
import type { WebFeature } from '../services/webFeatures';

export default function WebFeaturePage({ feature }: { feature: WebFeature }) {
  const action = (
    <a href="/" className="inline-block rounded-full bg-pink-500 px-7 py-3 font-bold text-black hover:bg-pink-300">
      {feature.button}
    </a>
  );
  return (
    <main className="min-h-screen bg-[#0c0913] text-white">
      <div className="mx-auto max-w-5xl px-5 py-6 sm:px-10">
        <nav className="flex items-center justify-between text-sm">
          <a href="/" className="text-xl font-bold text-pink-300">Rizz Master</a>
          <a href="/blog" className="text-white/80 hover:underline">Dating guides</a>
        </nav>
        <header className="py-10 sm:py-14">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">{feature.title}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-7 text-white/80">{feature.intro}</p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            {action}
            <span className="text-sm text-white/75">{feature.cost} · 3 free credits daily</span>
          </div>
        </header>
        <section className="rounded-3xl border border-white/10 bg-[#171222] p-5 sm:p-8">
          <h2 className="text-2xl font-bold">{feature.example}</h2>
          <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
            <div>
              {feature.image && <img src={feature.image.src} alt={feature.image.alt} width="1080" height="620" className="mb-4 w-full rounded-2xl" />}
              <p className="leading-7 text-white/80">{feature.context}</p>
            </div>
            <dl className="space-y-3">
              {feature.results.map(([label, line]) => (
                <div key={label} className="rounded-2xl bg-white/5 px-5 py-4">
                  <dt className="text-sm font-bold text-pink-300">{label}</dt>
                  <dd className="mt-1 leading-6">{line}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="mt-6 border-t border-white/10 pt-5 leading-7 text-white/80">{feature.takeaway}</p>
        </section>
        <section className="py-10">
          <h2 className="text-2xl font-bold">How to use it</h2>
          <ol className="mt-5 grid gap-6 md:grid-cols-3">
            {feature.steps.map(([title, body], index) => (
              <li key={title}>
                <h3 className="font-bold text-pink-200">{index + 1}. {title}</h3>
                <p className="mt-2 leading-7 text-white/80">{body}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="max-w-3xl">
          <h2 className="text-2xl font-bold">Common questions</h2>
          {feature.questions.map(([question, answer]) => (
            <div key={question} className="mt-5">
              <h3 className="font-bold">{question}</h3>
              <p className="mt-1 leading-7 text-white/80">{answer}</p>
            </div>
          ))}
        </section>
        <footer className="mt-10 flex flex-wrap items-center gap-5 border-t border-white/10 py-8">
          {action}
          <a className="text-pink-200 underline underline-offset-4" href={feature.guide[1]}>{feature.guide[0]}</a>
          <a className="text-white/75 hover:underline" href="/privacy">Privacy</a>
        </footer>
      </div>
    </main>
  );
}
