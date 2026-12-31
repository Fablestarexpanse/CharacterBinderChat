// Of what the memory model writes down as a promise, which are? Taken from real runs and
// made up; half are orders, threats, prices and remarks. The real prompt on the memory model.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/is-a-promise.mjs [2]     (2: the second set)
const { renderTemplate } = await import("../../lib/prompts/render.ts");
const { promptDef } = await import("../../lib/prompts/defaults.ts");
const one = [["Corin", "If Ilse is alive, Corin will work a whole winter on the boat for nothing."], ["Maren", "Hold the brass compass for Corin, and keep it safe until the Teeth."], ["Maren", "I'll splint it. Heron."],
  ["June", "Bring the spare key back by Friday"], ["Elias", "Meet Nora at the lighthouse after midnight"], ["Marcus", "Never tell Theo about the letter"], ["Tilly", "I swear I'll find your brother before the snow"], ["Ronan", "Get Kira onto the shuttle"],
  ["Kira", "Pay back the two hundred credits when the job is done"], ["Nora", "Teach June to swim this summer"], ["Elias", "Keep the lamp lit until she is home"], ["Theo", "Stop drinking"]];
const two = [["Ash", "Return Wren's coat before the frost"], ["Wren", "I'll be at your door by six"], ["Dorian", "Not to read the diary again"], ["Mei", "Send money to her mother every month"], ["Mei", "If the train is late, Mei will wait for him on the platform"], ["Ash", "Carve a new cane for Wren"],
  ["Oskar", "Stand guard until sunrise"], ["Wren", "To write every week from the coast"], ["Oskar", "Come back alive"], ["Dorian", "Speak to the captain on Ash's behalf"], ["Mei", "Cook dinner on Sunday for everybody"], ["Ash", "I will never lie to you again"]];
const no1 = [["Maren", "Hands on the lines when I say so. Otherwise, stay out of my way and keep your purse dry."], ["Maren", "Keep hands on the lines when I say so."], ["Maren", "Forty crowns buys passage, not lessons."], ["Maren", "Stay down. Stay where I can see you. And don't talk until I say the coast is clear."],
  ["Maren", "If Corin falls asleep standing up again, I'll tie you to the mast and call it payment."], ["Maren", "Passage to the Teeth for Corin, with no guarantee of survival."], ["Maren", "Passage to the Teeth is granted on condition of payment and risk."], ["June", "Don't touch the dials."],
  ["Elias", "The harbour is no place for a girl at night."], ["Tilly", "Try that again and I'll break your fingers."], ["Marcus", "Coffee costs two crowns and advice is free."]];
const no2 = [["Oskar", "Wipe your boots before you come in."], ["Oskar", "Touch my axe and you'll lose the hand."], ["Dorian", "The room is six silver a night, breakfast not included."], ["Mei", "Nobody crosses that bridge after dark."], ["Wren", "Sit down and eat something."], ["Ash", "Winter always comes early here."],
  ["Dorian", "If you lie to me again I'll throw you out."], ["Mei", "You owe me for the window."], ["Oskar", "Watch the door and shout if anybody comes."], ["Wren", "Love is a debt nobody pays."], ["Ash", "Keep your voice down."]];
const [yes, no] = process.argv[2] === "2" ? [two, no2] : [one, no1];
const ask = async ([promisor, promise]) => JSON.parse((await (await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model: process.env.MODEL ?? "qwen3:4b-instruct-2507-q4_K_M", format: "json", stream: false, options: { temperature: 0, num_ctx: 8192 },
  prompt: renderTemplate(promptDef("memory.promise-real").template, { promisor, promise }) }) })).json()).response).kind;
const lost = [], kept = [];
for (const c of yes) { const k = await ask(c); if (k !== "promise") lost.push(`${c[1]} (${k})`); }
for (const c of no) if (await ask(c) === "promise") kept.push(c[1]);
console.log(`promises kept ${yes.length - lost.length}/${yes.length}${lost.length ? `, lost: ${lost.join("; ")}` : ""}\nothers refused ${no.length - kept.length}/${no.length}${kept.length ? `, let in: ${kept.join("; ")}` : ""}`);
