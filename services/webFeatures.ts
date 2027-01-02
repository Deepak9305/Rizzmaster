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
  {
    slug: 'ai-text-reply-generator',
    updatedAt: '2027-01-02',
    title: 'Rizz Master’s AI Text Reply Generator for Dating',
    description: 'Use Chat Reply on rizzmaster.online to turn a dating message into three suggested replies. See how Rizz Master uses context to tailor each one.',
    intro: 'Chat Reply is the AI texting tool in Rizz Master. Open rizzmaster.online, paste their message and add a detail about your conversation. You’ll get three ways to answer in your own style.',
    button: 'Try Rizz Master Chat Reply free',
    cost: '1 credit per text request',
    example: 'They texted “You’re trouble.” What happened just before?',
    context: 'You promised to split dessert, then ate the last bite. Try pasting that detail with their text. Here’s how the same little confession could sound in three different moods.',
    results: [
      ['Tease', 'You had a whole fork and still let me get away with it.'],
      ['Smooth', 'I owe you dessert. Friday? This time you get the last bite.'],
      ['Chaotic', 'My lawyer says the cake was unattended.'],
    ],
    takeaway: 'Now imagine they said “You’re trouble” after you talked them into karaoke. Try “You were the one who picked the duet.” A single detail gives them something to answer. If you want a second date, the Smooth version makes it easy to say yes.',
    steps: [
      ['Paste the exchange', 'Open Chat Reply. Include what you said before their last message. If you’re pasting several lines, label them “Me” and “Them.”'],
      ['Pick the mood', 'Try Funny for the dessert joke or Flirty for the invitation. Choose Short for a quick comeback, Medium or Long when you need room to explain.'],
      ['Choose your line', 'Tap Get Rizz. Read all three options and choose the one that sounds like you. Use Share Rizz to send it through your messaging app.'],
    ],
    questions: [
      ['How many replies do I get for one credit?', 'One text request gives you Tease, Smooth and Chaotic together, plus a short read on the conversation. You can try three text requests per day for free as a guest.'],
      ['Which vibes can I use for free?', 'Try Flirty, Funny, Wholesome or Nonchalant. Premium adds Savage, Intellectual and Romantic. You can also leave the vibe blank.'],
      ['Can I use a screenshot instead?', 'Yes. Choose Gallery in Chat Reply and upload a cropped screenshot. That costs 2 credits and gives you the same three reply styles.'],
      ['Does Rizz Master send the message for me?', 'You choose what to send. Copy the text, save a favorite or share a card with just the reply you picked.'],
    ],
    guide: ['See how to reply to a dating app match', '/blog/why-use-rizz-master-for-dating-app-replies'],
  },
];
