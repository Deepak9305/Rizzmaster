export interface WebFeature {
  slug: string;
  updatedAt: string;
  title: string;
  description: string;
  intro: string;
  button: string;
  cost: string;
  example: string;
  image?: { src: string; alt: string };
  context: string;
  results: [string, string][];
  takeaway: string;
  steps: [string, string][];
  questions: [string, string][];
  guide: [string, string];
}

export const WEB_FEATURES: WebFeature[] = [
  {
    slug: 'screenshot-chat-analyzer',
    updatedAt: '2027-01-02',
    title: 'AI Chat Screenshot Analyzer',
    description: 'Upload a dating chat screenshot to Rizz Master. See what the last message might mean and get three replies that pick up the conversation. Try it free.',
    intro: 'Did they just shut you down or are they teasing you? Upload a screenshot of the last few messages. Rizz Master reads the exchange and suggests three ways to reply.',
    button: 'Try Chat Reply free',
    cost: '2 credits per screenshot',
    example: 'What would you text back to “Terrible”?',
    image: {
      src: '/mini-golf-chat.webp',
      alt: 'A mini golf rematch turns into a joke. The last two messages read “Last time I was aiming for your heart” and “Terrible.”',
    },
    context: 'You offered a mini golf rematch. They teased you about your aim. You said, “Last time I was aiming for your heart.” Their answer? “Terrible.”',
    results: [
      ['Tease', 'Terrible aim, but I hit the right target.'],
      ['Smooth', 'Guess I got your attention. When’s our rematch?'],
      ['Chaotic', 'Fine, I’m retiring from flirting. See you on the putting green.'],
    ],
    takeaway: 'These examples are adapted from a Rizz Master test. The earlier messages give you a way to laugh at your own line and bring up the rematch. If you actually want to make plans, add a time to the Smooth reply.',
    steps: [
      ['Crop the chat', 'Keep the last message and the lines that explain it. Hide names, photos, phone numbers and anything private.'],
      ['Upload it', 'Open Chat Reply on Rizzmaster.online. Choose Gallery to upload the screenshot. Add a note if the chat leaves out something useful, like who won last time.'],
      ['Choose your reply', 'Pick a vibe and length if you like, then tap Get Rizz. Read the analysis and pick a reply you’d actually send. Tap it to copy, then edit it in your chat.'],
    ],
    questions: [
      ['Can I try it without signing up?', 'Yes. Continue as Guest and use 2 of your 3 daily web credits for one screenshot. That includes the analysis and all three replies. You’ll have 1 credit left for a text request.'],
      ['Can the analyzer tell if someone likes me?', 'It can point out clues, like a running joke or an invitation to meet again. Treat the interest score as a guess about the tone. How they respond to a specific invitation tells you more.'],
      ['What if the screenshot is hard to read?', 'Crop out unrelated messages and make sure the text is sharp. For a long chat, paste the relevant lines into Chat Reply and label who said what. A text request costs 1 credit.'],
      ['Does the shared card show my screenshot?', 'The reply card shows the line you choose and its style. Your screenshot and the analysis stay out of the card.'],
    ],
    guide: ['See a dating app reply example', '/blog/why-use-rizz-master-for-dating-app-replies'],
  },
];
