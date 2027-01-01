/**
 * Lessons on what the person said earlier in the same talk. They tell something about themselves, talk of other things, and then ask for it or need it.
 * {v} is what they said. The last question of each is kept for the test.
 */
export interface Told { says: string[]; hears: string[]; of: string[]; asks: string[]; answers: string[] }
export const TOLD: Told[] = [
  { says: ['hello, they call me {v}', '{v} here, good morning', 'i am {v} and i am new here', 'you can call me {v}'], hears: ['Hello {v}. What would you like to look at?', 'Welcome, {v}.'], of: ['Eric', 'Claudine', 'Kevin', 'Diane', 'Samuel', 'Fatuma', 'Olivier', 'Grace', 'Moses', 'Yvonne', 'Patrick', 'Amina'], asks: ['do you still know who i am', 'who are you talking to', 'tell me my name', 'what am i called'], answers: ['You are {v}.', '{v}. You told me at the start.', 'You said you are {v}.'] },
  { says: ['my account is {v} dollars', 'i start with {v} dollars', 'i have {v} dollars to trade with'], hears: ['Good to know. Then keep each loss near 1% of that.', 'Thank you. I will keep that in mind.'], of: ['300', '500', '800', '1200', '2500', '4000'], asks: ['how big did i say my account is', 'how much money do i have for trading', 'what was my balance again'], answers: ['You told me {v} dollars.', '{v} dollars, as you told me.', 'You said {v} dollars.'] },
  { says: ['i only trade {v}', 'my market is {v}', 'i trade nothing but {v}'], hears: ['Then we stay with {v}.', 'Good. One market is easier to learn than ten.'], of: ['the euro', 'silver', 'ethereum', 'the pound', 'the yen', 'solana'], asks: ['which market is mine', 'what do i trade, do you remember', 'which one did i say i trade'], answers: ['You trade {v}.', '{v}. You told me you stay with that one.', 'You said {v}.'] },
  { says: ['i can only trade {v} because of my job', 'i am at the screen {v}', 'i have time {v}'], hears: ['Then the plan has to fit those hours.', 'That is enough time if you keep it simple.'], of: ['in the evening', 'early in the morning', 'at lunch time', 'on weekends', 'after nine at night'], asks: ['when did i say i can trade', 'when do i have time', 'do you remember my hours'], answers: ['You said you can trade {v}.', 'Your time is {v}.', 'You told me {v}.'] },
  { says: ['my rule is {v}', 'i promised myself {v}', 'write this down, {v}'], hears: ['A good rule. Keep it on the bad days too.', 'I will hold you to that while we talk.'], of: ['no more than two trades a day', 'never to move my stop', 'to stop after two losses', 'never to trade when i am angry', 'to risk 1% and not more'], asks: ['what was my rule', 'what did i promise myself', 'remind me what i told you to write down'], answers: ['Your rule: {v}.', 'You told me this: {v}.', 'It was this: {v}.'] },
  { says: ['i want to {v}', 'my goal is to {v}', 'i am learning this to {v}'], hears: ['That takes time, and small steps.', 'Good. Then the first job is not to lose what you have.'], of: ['pay school fees', 'leave my job one day', 'buy land', 'help my parents', 'open a shop'], asks: ['what is my goal', 'why did i say i am learning this', 'what do i want to reach with this'], answers: ['You want to {v}.', 'You told me you want to {v}.', 'Your goal is to {v}.'] },
];
/** What is talked about in between, so that the answer has to be looked for. */
export const BETWEEN: Array<[string, string]> = [
  ['what is a pip', 'The small step a currency price is counted in.'], ['what does spread mean', 'The gap between the buy price and the sell price. You pay it on every trade.'], ['is trading gambling', 'It is when there is no plan and no stop. With both, it is a business with many small losses.'],
  ['what is a demand zone', 'A place where buyers were strong enough to push the price away.'], ['how long does it take to learn', 'Longer than most people hope. Count in years, and begin on a demo account.'], ['thanks', 'You are welcome.'],
  ['what is leverage', 'Borrowed size from the broker. It makes wins and losses bigger in the same measure.'], ['ok i understand', 'Good. Ask whenever something is not clear.'],
];
/** Asked for something they never said. Then there is nothing to remember, and nothing is made up. */
export const NEVER: Array<[string[], string[]]> = [
  [['do you know my name', 'who am i', 'what am i called'], ['You have not told me your name yet. What is it?', 'I do not know it. You have not told me.']],
  [['how big did i say my account is', 'what was my balance again'], ['You have not told me that in this talk.', 'I do not know. You have not said how big it is.']],
  [['what was my rule', 'what did i promise myself'], ['You have not told me a rule yet. Which one do you want to keep?', 'I have none from you in this talk.']],
  [['which broker did i say i use', 'what broker am i with'], ['You have not told me your broker.', 'I do not know. You have not named one.']],
];
