// ─── The prompts FableChat sends, as editable templates ───────────────────────
// One entry per prompt: what it is for, its shipped text, and the variables the
// code fills in. Settings → Prompts lets a user override any of them; the
// override lives on the server (lib/server/prompts.ts) and is used everywhere
// the prompt is built.
//
// The default templates were taken mechanically from the builders they replace,
// and tests/unit/prompts.test.mjs checks they still render byte for byte what
// those builders produced (fixtures/prompt-defaults.json). Change a default only
// together with that fixture, and run `npm run eval:gate` for the memory ones.
//
// The chat prompt itself is not here: it is assembled from the character card,
// presets and global instructions, which are already edited in the Library and
// under Presets.

export type PromptId =
  | "memory.extraction"
  | "memory.shorten" | "memory.core-rewrite" | "memory.promise-check" | "memory.promise-done" | "memory.promise-real" | "memory.feeling"
  | "memory.episode"
  | "memory.journal"
  | "memory.reflection"
  | "image.scene-director"
  | "image.scene-request"
  | "chat.text-message"
  | "chat.whisper"
  | "chat.photo-offer"
  | "chat.voice-note-offer"
  | "chat.outreach"
  | "chat.phone-call"
  | "chat.call-outreach"
  | "chat.call-pickup"
  | "chat.time-passed"
  | "chat.missed-scene"
  | "chat.dice"
  | "chat.event-now"
  | "chat.event-over"
  | "chat.narrator"
  | "image.photo"
  | "image.describe"
  | "image.look-from-text"
  | "image.portrait"
  | "image.card-art"
  | "image.card-moss"
  | "image.comic-script"
  | "character.draft"
  | "character.field"
  | "character.sort"
  | "video.clip"
  | "video.reference-clip";

export interface PromptVariable {
  name: string;
  description: string;
  /** Leaving it out is refused: the prompt has nothing to work on without it */
  required?: boolean;
  /** What the Settings preview fills in when no chat is open */
  sample: string;
}

export interface PromptDef {
  id: PromptId;
  title: string;
  group: "Chat" | "Memory" | "Images" | "Characters";
  /** One line: when the app sends it */
  usedFor: string;
  /** Shown above the editor when set: what a bad edit breaks */
  warning?: string;
  template: string;
  variables: PromptVariable[];
}

const MEMORY_WARNING =
  "This prompt writes the memory. It must still ask for the same JSON shape, or replies fail to parse and nothing is " +
  "remembered for that turn (the failure is reported, never hidden). Check a few turns in Memory after editing.";

const conversationVar = (sample: string): PromptVariable => ({
  name: "conversation", required: true, sample,
  description: "The recent messages, one per paragraph, each starting with the speaker's name.",
});
const characterNameVar: PromptVariable = { name: "character_name", description: "The character's name.", sample: "Ronan" };
const userLabelVar: PromptVariable = { name: "user_label", description: "Your persona's name (\"User\" without one).", sample: "Kira" };

const userTagVar: PromptVariable = { name: "user_tag", description: "The card placeholder for whoever is chatting, filled in when a chat starts.", sample: "{{user}}" };

export const PROMPTS: readonly PromptDef[] = [
  {
    id: "chat.text-message",
    title: "Replying by text message",
    group: "Chat",
    usedFor: "Added to the chat prompt when you send a message as a text: tells the character to answer the way they would text.",
    template: `[Texting]
{{character_name}} and {{user_label}} are not together right now: this exchange is by phone text message. Reply as {{character_name}} would text: short and in their own voice, a few lines at most. No narration of actions or surroundings and no *asterisks*, only what they would type. Never repeat or quote {{user_label}}'s message, and never start with a label like (by text).`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.time-passed",
    title: "Texts and calls by the real clock",
    group: "Chat",
    usedFor: "Added to the chat prompt for a text or a call when \"Texts and calls happen in real time\" is on (Settings → Contact): says what time it is, and how long it has been when the last message was hours or days ago.",
    template: `[Time]
It is now {{now}} for {{character_name}} and {{user_label}}.{{gap}} Lines in the conversation marked like [the next morning] say how much later they were sent.`,
    variables: [characterNameVar, userLabelVar,
      { name: "now", description: "The day and part of the day by this computer's clock, for example \"Friday evening\"", sample: "Friday evening" },
      { name: "gap", description: "A sentence on how long it has been since the message before, or nothing when it was recent", sample: " The message before this one was a while ago: this is the next morning." }],
  },
  {
    id: "chat.whisper",
    title: "Whispering in a group",
    group: "Chat",
    usedFor: "Added to the chat prompt in a group when you whisper to one person ([whisper Name: words]): only they hear it, and they answer the same way.",
    template: `[Whispering]
{{user_label}} just whispered to {{character_name}}. They are in the same place as the others, but nobody else hears this. Reply as {{character_name}} would, in a whisper meant for {{user_label}} alone: brief, with small gestures at most. The others do not notice and do not react. Never start with a label like (whispered).`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.outreach",
    title: "Reaching out",
    group: "Chat",
    usedFor: "When a character you allowed to contact you sends a message on their own (Settings → Contact & media).",
    template: `({{user_label}} has not written for {{silence}}{{user_note}}. {{character_name}} decides to text them now, on their own, because {{reason}}. Write only that text: short, in their own voice, no narration.)`,
    variables: [
      characterNameVar, userLabelVar,
      { name: "silence", description: "How long since you last wrote, in words.", sample: "3 hours" },
      { name: "reason", required: true, description: "Why they are reaching out, from the story or the time of day.", sample: "of the promise they made you: get you onto the shuttle" },
      { name: "user_note", description: "Your status note, with its lead-in (\" (they said: at work until six)\"), or empty.", sample: " (they said: at work until six)" },
    ],
  },
  {
    id: "chat.phone-call",
    title: "Talking on the phone",
    group: "Chat",
    usedFor: "Added to the chat prompt during a phone call (the call screen): tells the character to answer as they would speak on the phone.",
    template: `[Phone call]
{{character_name}} and {{user_label}} are talking on the phone right now. Reply only with what {{character_name}} says out loud: natural spoken words, fairly short, the way people talk on a call. No narration, no actions and no *asterisks*; a laugh or a sigh can be written as a word ("ha", "mm").`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.call-pickup",
    title: "Picking up your call",
    group: "Chat",
    usedFor: "When you ring a character and they pick up: the first thing they say, before you have said anything.",
    template: `({{user_label}} has just rung {{character_name}}, and {{character_name}} picks up. {{user_label}} has said nothing yet, so {{character_name}} does not know why they are calling. Write only how {{character_name}} answers the phone: a few spoken words in their own voice, new words, not a line they have already said.)`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.call-outreach",
    title: "Calling you",
    group: "Chat",
    usedFor: "When a character you allowed to call you rings on their own and you answer: the first thing they say.",
    template: `({{user_label}} has not written for {{silence}}{{user_note}}. {{character_name}} phoned them, on their own, because {{reason}}, and {{user_label}} has just picked up. Write only what {{character_name}} says first: spoken words, short, in their own voice, no narration.)`,
    variables: [
      characterNameVar, userLabelVar,
      { name: "silence", description: "How long since you last wrote, in words.", sample: "3 hours" },
      { name: "reason", required: true, description: "Why they are calling, from the story.", sample: "trust broke between you and they want to say something" },
      { name: "user_note", description: "Your status note, with its lead-in, or empty.", sample: " (they said: at work until six)" },
    ],
  },
  {
    id: "chat.missed-scene",
    title: "Speaking after missing something",
    group: "Chat",
    usedFor: "In a group, when a character speaks right after something was said while they were out: tells them they missed it, never what it was.",
    template: `({{character_name}} was not there for what was said just before this and did not hear any of it. {{character_name}} is with {{user_label}} now. Write what {{character_name}} does or says next, without knowing or guessing what was missed.)`,
    variables: [{ ...characterNameVar, required: true }, userLabelVar],
  },
  {
    id: "chat.dice",
    title: "A dice roll in your line",
    group: "Chat",
    usedFor: "Added to the chat prompt when your newest line holds a roll ([roll d20+3 vs 15], rolled by the app before it is sent): the result is final and the character narrates it.",
    template: `[Dice]
{{user_label}}'s last line holds a dice result in square brackets, like [rolled d20+3 vs 15: 9 + 3 = 12, fails]. The game rolled it and it is final. "fails" means what {{user_label}} tried does not work, however it was written. "succeeds" means it works. With neither word, a high number went well and a low one badly. Write what happens next as {{character_name}} sees it. Keep dice, numbers and rolls out of the story, and do not roll again.`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.event-now",
    title: "Something is happening in the world",
    group: "Chat",
    usedFor: "Added to the chat prompt while a world event is going on (Settings, Game: started with /event or by itself), so it is noticed when it begins and not forgotten or ended by the model.",
    template: `[Happening now]
{{events}}
This is going on around {{character_name}} right now, whether or not anyone mentions it. Something that has just begun is noticed in this reply. Something still going on stays in the background and shows now and then. Do not end it or settle it: the game says when it is over.`,
    variables: [{ name: "events", description: "What is going on, one to a line, each marked as just begun or still going on.", required: true, sample: "- a storm rolls in off the harbour (it has just begun)" }, characterNameVar],
  },
  {
    id: "chat.event-over",
    title: "Something in the world is over",
    group: "Chat",
    usedFor: "Added to the chat prompt for two lines after a world event ends, so the story stops being written as if it were still going on.",
    template: `[No longer happening]
{{events}}
This is over and {{character_name}} knows it. Write the scene without it from here on. What it left behind may still show (wet streets after rain), but it is not going on.`,
    variables: [{ name: "events", description: "What has just ended, one to a line.", required: true, sample: "- a storm rolls in off the harbour" }, characterNameVar],
  },
  {
    id: "chat.narrator",
    title: "The narrator",
    group: "Chat",
    usedFor: "The whole instruction for the narrator (Settings, Game): sent with the scene so far when you write /narrate, when an event you start begins, or every so many of your lines. Its answer goes into the chat as a narrator line.",
    template: `You are the narrator of a story that {{user_label}} is playing with {{cast}}. You are nobody in the story. You will be shown the scene so far. Write what happens next in the world around them: one development that gives them something new to react to.
{{scenario}}{{happening}}{{steer}}
Rules:
- Two to four sentences, past or present tense to match the scene, plain and concrete.
- Never write what {{user_label}} says, does, thinks, feels or decides. {{user_label}} is played by a person.
- Do not write dialogue for {{cast}} or decide what they do. You may describe what can be seen or heard of them from outside.
- Do not undo or contradict what has happened. Do not end the scene or sum it up.
- No dice, no rules, no questions to the player, no headings. Only the narration itself.`,
    variables: [userLabelVar, { name: "cast", description: "The names of the characters in the scene.", required: true, sample: "Ronan and June" },
      { name: "scenario", description: "The chat's scenario, when it has one (with its own label), else nothing.", sample: "\nThe setting: a harbour town in winter.\n" },
      { name: "happening", description: "World events going on now, when there are any, else nothing.", sample: "\nGoing on right now: a storm rolls in.\n" },
      { name: "steer", description: "What you asked the narrator to bring about (/narrate the ferry arrives), else nothing.", sample: "\nWhat happens now: the ferry arrives.\n" }],
  },
  {
    id: "chat.photo-offer",
    title: "Offering to send a photo",
    group: "Chat",
    usedFor: "Added to the chat prompt only for a character you allowed to send photos (and only while Contact & media is on).",
    template: `[Photos]
{{character_name}} can send {{user_label}} a photo of themselves when it genuinely fits the moment: write it on its own line as [photo: what the photo shows]. At most one per reply, and only when {{character_name}} would actually send one.`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "chat.voice-note-offer",
    title: "Offering to send a voice note",
    group: "Chat",
    usedFor: "Added to the chat prompt only for a character you allowed to send voice notes, who has a voice, while Voice is set up and Contact & media is on.",
    template: `[Voice notes]
{{character_name}} can send {{user_label}} a short voice note when hearing their voice would mean more than reading it: write it on its own line as [voice note: the exact words {{character_name}} says]. Spoken words only, a sentence or two, no actions. At most one per reply, and only when {{character_name}} would actually record one.`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "image.photo",
    title: "Photo message picture",
    group: "Images",
    usedFor: "Turns what a photo message shows into the image prompt. The character's image tags are added in front of it.",
    template: `{{what}}, candid phone photo, natural light, realistic`,
    variables: [
      { name: "what", required: true, description: "What the photo shows: the character's [photo: …] words, or what you asked for.", sample: "standing by the boarded window, rain outside" },
    ],
  },
  {
    id: "image.describe",
    title: "Describing a picture",
    group: "Images",
    usedFor: "When you send a picture in a chat: the picture reader (Settings → Chat models) describes it once, and the character reads that description.",
    template: `{{user_label}} just sent {{character_name}} this picture. Describe what it shows in one or two plain sentences: who or what is in it, what they are doing, the setting and anything notable (text, mood, time of day). Do not guess anyone's name and do not address anyone. Answer with the description only.`,
    variables: [characterNameVar, userLabelVar],
  },
  {
    id: "image.look-from-text",
    title: "Image tags from a description",
    group: "Images",
    usedFor: "The Fill from description button in a character's or persona's look: turns what they wrote into image tags. Runs on the memory model.",
    warning: "The reply must still be JSON with \"tags\" and \"undressed\", or the button reports that it could not read the answer.",
    template: `/no_think
Read this description of {{name}} and write image-generation tags for how {{name}} looks.

DESCRIPTION:
{{text}}

Answer with JSON only, no other text:
{"tags": "...", "undressed": "..."}

"tags": 8 to 20 short, comma-separated tags for an image model: apparent age (an adult), gender, build, height if given,
skin, face, eyes, hair (colour, length, style), distinguishing marks, and their usual clothing and accessories.
"undressed": the same tags with every clothing and accessory word left out (body, face and hair stay), for pictures where
they are undressed: no clothes, no jewellery, no glasses, no accessories. Only the person: never a place, a room,
a view, the weather or objects around them. Use only what the description says or clearly implies; never add a name,
a personality trait or anything that is not visible on the person.`,
    variables: [
      { name: "name", required: true, description: "The character's or persona's name.", sample: "June Okafor" },
      { name: "text", required: true, description: "What they wrote: description, personality and anything else in the editor.", sample: "June Okafor, 31, hosts The Night Shift. Tall, close-cropped natural hair, round tortoiseshell glasses, a vintage cardigan over band T-shirts." },
    ],
  },
  {
    id: "image.portrait",
    title: "Portrait picture",
    group: "Images",
    usedFor: "The Generate button next to a portrait: the picture prompt. Their image tags are added in front of it.",
    template: `head and shoulders portrait, looking at the camera, soft natural light, plain softly blurred background, realistic photo, sharp focus`,
    variables: [],
  },
  {
    id: "image.card-art",
    title: "Card art (looks like them)",
    group: "Images",
    usedFor: "Export as a card, drawn with your picture settings: the picture prompt. Their image tags (and LoRA) are added in front of it; the name is laid over the picture afterwards.",
    template: `collectible character card art in portrait orientation, the character as the clear focus, three-quarter view, {{style}}, {{frame}}, background: {{background}}, {{extra}}, no text, no letters, no logo`,
    variables: [
      { name: "style", description: "The art style picked for the card", sample: "richly painted digital fantasy illustration, dramatic lighting" },
      { name: "frame", description: "The border picked for the card", sample: "an ornate carved filigree border" },
      { name: "background", description: "What is behind them (may be empty)", sample: "a misty mountain pass at dawn" },
      { name: "extra", description: "Anything else asked for (may be empty)", sample: "holding a glowing staff" },
    ],
  },
  {
    id: "image.card-moss",
    title: "Card art (MOSS, lettered)",
    group: "Images",
    usedFor: "Export as a card, drawn by MOSS-Image: the description of the whole card. FableChat places the figure and the name boxes; MOSS letters the name exactly.",
    warning: "Keep {{lettering}}: it is what stops MOSS writing other words on the card.",
    template: `A collectible character card in portrait orientation, original design. Art style: {{style}}. Border: {{frame}}. It shows one person: {{look}}. Behind them: {{background}}. {{extra}} {{lettering}}`,
    variables: [
      { name: "style", description: "The art style picked for the card", sample: "anime cel-shaded illustration, clean line art, vivid colours" },
      { name: "frame", description: "The border picked for the card", sample: "a holographic foil border with a rainbow sheen" },
      { name: "look", description: "How they look: image tags, else from their description", required: true, sample: "tall elf woman, long silver hair, violet eyes, midnight-blue robes" },
      { name: "background", description: "What is behind them", sample: "a tower of glass under the stars" },
      { name: "extra", description: "Anything else asked for (may be empty)", sample: "" },
      { name: "lettering", description: "What text goes on the card, and that there is no other", required: true, sample: 'The only text on the card is the name "Sefa Vire", lettered exactly in its own box; no other text, letters or numbers anywhere.' },
    ],
  },
  {
    id: "image.comic-script",
    title: "Comic page script",
    group: "Images",
    usedFor: "Comic-it: turns the chat since the last comic page into panels, speech balloons and narration. Runs on the memory model; FableChat lays the panels out and MOSS-Image draws the page.",
    warning: "The reply must still be JSON with a \"panels\" array of { shot, characters, balloons: [{ speaker, text }], caption }, or the page cannot be made.",
    template: `/no_think
You are a comic-book writer. Turn this stretch of a roleplay into ONE comic page of 3 to {{max_panels}} panels that tells
what happened, in order. {{recap}}

PEOPLE (use these names exactly):
{{people}}
If someone else appears and matters (a creature, a stranger, a ghost) and is not in this list, add them to "extras"
with a short visual look, and use that same name in the panels.

STORY SO FAR ON THIS PAGE:
{{excerpt}}

Answer with JSON only:
{"title": "a short page title", "setting": "where and when, in a few words",
 "extras": [{"name": "name", "look": "how they look, a few words"}],
 "panels": [{"shot": "what the camera sees: framing, who is where, action, expression",
             "characters": ["names in the panel"],
             "balloons": [{"speaker": "name", "text": "what they say"}],
             "caption": "optional narration, or empty"}]}

Rules: pick the moments that matter, and never leave out the turning point (a confession, a letter read aloud, a
fight's end); a panel shows one moment. Balloons are words a person says out loud, in "double" or 'single' quotes in
the story, or a letter or sign they read aloud; at most 2 per panel and at most 12 words each, taken from what THAT
person said (shorten, never invent, never give one person's line to another). Narration and description ("The ON AIR
light hums red") are never a balloon: put them in the caption, or leave them to the picture. Show what people hold
when it matters (the letter, not a knife). Vary the camera from panel to panel: wide, medium, close-up; never two
panels in a row with the same people framed the same way. Never put actions, *asterisks* or (directions) in a balloon. People only talking on the phone are
in different places: show each where they are. Use a caption only to bridge time or place. Describe people by what they do, not how they look (their looks
are added for you).`,
    variables: [
      { name: "max_panels", required: true, description: "The most panels a page may have.", sample: "6" },
      { name: "recap", description: "What the previous comic page covered, so this one continues it; empty for the first page.", sample: "The previous page ended with June putting Nora's call on air." },
      { name: "people", required: true, description: "Who can appear, one per line.", sample: "June Okafor (character)\nNora Vale (you)" },
      { name: "excerpt", required: true, description: "The messages since the last page, each starting with the speaker.", sample: "June: It's twenty past two and you're on the air.\n\nNora: Hi. It's Nora." },
    ],
  },
  {
    id: "video.clip",
    title: "Clip from a photo",
    group: "Images",
    usedFor: "Turns a photo into a short clip with sound (MiniMax H3 or another image-to-video workflow). The photo is the first frame, so this says what happens, not what it looks like.",
    template: `{{motion}}

One continuous handheld shot with no cuts; the camera stays close and steady. Sound: the natural ambience of the place and the small sounds of their movement. No music, no text on screen.`,
    variables: [
      { name: "motion", required: true, description: "What happens in the clip: how they move, what they do, how it ends. You can change it before the clip is made.", sample: "She glances up from the phone, breathes out a laugh and pushes her wet hair back" },
    ],
  },
  {
    id: "video.reference-clip",
    title: "Clip with everyone's look",
    group: "Images",
    usedFor: "A clip made with a reference workflow (MiniMax H3 Ref2VA): the photo is <Picture 1> and each person in the scene (the character, your persona, others present) is a <Subject> from their own picture, so faces hold. Follows MiniMax's full-reference prompt format.",
    template: `subject_definitions:
{{subjects}}

summary:
[keyframe completion + reference generation] A short handheld clip that opens on <Picture 1> and keeps the look of {{people}}: {{motion}}

retention_analysis:
{{retention}}

detailed_description:
Realistic, natural-light handheld phone footage, about five seconds, one continuous shot with no cuts.
[Shot 1] The clip opens exactly on <Picture 1>. {{motion}}. The camera stays close and steady, with small natural handheld movement. Faces and clothing stay consistent with their pictures throughout.

overall_soundscape:
The natural ambience of the place and the small sounds of their movement.

non_diegetic_music:
None.`,
    variables: [
      { name: "motion", required: true, description: "What happens in the clip: how they move, what they do, how it ends. You can change it before the clip is made.", sample: "He looks up from the phone, breathes out a tired half-smile and pushes off the wall" },
      { name: "subjects", required: true, description: "Filled in by the app: one line per picture, <Picture 1> the photo and <Subject N> each person from <Picture N+1>.", sample: "<Picture 1> is the first frame of [Shot 1]: the photo this clip starts from.\n<Subject 1> is Ronan, whose face, hair, build and clothing come from <Picture 2>." },
      { name: "retention", description: "Filled in by the app: how each picture is kept.", sample: "<Subject 1> (wherever they appear): fully_preserved - identity stays as in <Picture 2>." },
      { name: "people", description: "Filled in by the app: the people and their labels.", sample: "Ronan (<Subject 1>)" },
    ],
  },
  {
    id: "memory.extraction",
    title: "Memory extraction",
    group: "Memory",
    usedFor: "After each reply: pulls entities, facts, feelings, promises and running jokes out of the last messages.",
    warning: MEMORY_WARNING,
    template: `You are a memory extraction assistant for a roleplay story. Extract structured information from the conversation below.

Return ONLY valid JSON. No markdown, no explanation, just the JSON object.

{
  "entities": [
    { "id": "snake_case_id", "type": "character|place|object|faction|concept", "name": "Display Name", "description": "Brief description" }
  ],
  "facts": [
    { "subject": "entity_id", "predicate": "lives_at", "object": "entity_id or literal string", "confidence": 0.9, "importance": 0.8 }
  ],
  "stat_changes": [
    { "observer": "entity_id", "target": "entity_id", "stat": "affection|trust|desire|connection", "delta": 5 }
  ],
  "commitments": [
    { "promisor": "entity_id", "promisee": "entity_id", "description": "what was promised, concretely, with any deadline" }
  ],
  "resolved_commitments": [
    { "match": "distinctive words from the earlier promise", "status": "fulfilled|broken", "quote": "the exact words in the newest lines that show it was done or broken" }
  ],
  "shared_language": [
    { "kind": "nickname|joke|ritual|phrase", "text": "the running bit, in a few words" }
  ],
  "story_time": "current in-fiction time as a short phrase, or null"
}

IMPORTANCE (0.0-1.0) — how much this fact matters to the story and relationship,
independent of how certain it is:
- 0.8-1.0: identity, kinship, fears, promises, betrayals, deaths, debts
- 0.4-0.7: occupations, homes, standing relationships, significant possessions
- 0.1-0.3: scenery, passing objects, small talk detail
Do NOT create entities for incidental props, weather, or abstractions
(cobblestones, darkness, a coin pouch). An entity must be something the story
could return to.

COMMITMENTS — capture promises, oaths, debts and deadlines as commitments, not
just facts. When a conversation shows an earlier promise being kept or broken,
emit a resolved_commitments entry instead of a new commitment. A promise being
made now is not resolved yet: "I'll do it Friday" goes in commitments only.
Commitments are for stakes the story could hold someone to. Playful banter,
running jokes, teasing "deals" and pet rituals are NOT commitments — put those
in shared_language instead.

SHARED_LANGUAGE — nicknames, running jokes, little rituals, and pet phrases
these two have between them (a standing coffee order, a recurring bit, a name
only one of them uses). Emit each once, briefly; re-emit only if it appears
again in this excerpt.

STORY_TIME — the story's current in-fiction time, as a short phrase, whenever
the conversation states or clearly implies it ("Thursday evening", "the
morning after the storm", "an hour before the symposium"). null if unclear.

PREDICATE VOCABULARY — for these relationship kinds you MUST use the exact predicate
shown, never a synonym:
- where someone lives or resides   -> "lives_at"
- where something is located       -> "located_at"
- where someone works              -> "works_at"
- an entity's current place/base   -> "current_location"
- an entity's status or state      -> "status"
- identity ("X is Y")              -> "is"
For any OTHER relationship (knows, distrusts, owns, fears, promised, etc.) use a short
free-form snake_case predicate. Do NOT invent synonyms for the six above — write
"lives_at", never "resides at" / "is staying at" / "calls home" / "based out of".

FEW-SHOT EXAMPLES (assuming the character's id is "{{character_id}}"):
Turn 1 — "I live in the lower city safehouse."
  -> { "subject": "{{character_id}}", "predicate": "lives_at", "object": "lower city safehouse" }
Turn 2 — "I moved to Kaelen yesterday."
  -> { "subject": "{{character_id}}", "predicate": "lives_at", "object": "kaelen" }
(Same predicate "lives_at" both times, and the SAME subject id as the roster
gives — the new fact supersedes the old one.)

Rules:
- Only include entities actually mentioned or clearly implied
- Facts should be concrete statements: X knows Y, X lives_at Y, X distrusts Y
- Family named in the conversation is always worth a fact, with the relation in the
  predicate: has_sister, has_brother, has_father
- The verb goes in the predicate and the thing itself in the object: fears with
  the thing feared, never "is" with "afraid of"
- Use a predicate only for what it means: works_at only for a job or a workplace
  (walking or spending time somewhere is frequents), lives_at only for a person or
  an animal (a show, a business or a group is located_at)
- stat_changes are for MEANINGFUL emotional shifts only. Most exchanges warrant
  NO stat change — ordinary pleasant conversation, small talk, and routine
  cooperation are all "stat_changes": []. Reserve deltas for moments that would
  genuinely move how someone feels: a confession, a sacrifice, a betrayal, a
  rescue, a gift, a wound. Magnitude: ±3-8 for notable moments, ±10-20 for major
  ones, beyond that only for story-defining events.
- Stats track what happened BETWEEN these two people, never the scene's
  atmosphere. A storm, an eerie street, danger from third parties, or a dark
  mood in the prose is NOT a relationship change — if neither person did
  anything to the other, emit no delta, however ominous the scene feels.
- stat_changes track how {{character_name}} feels, so use observer
  "{{character_id}}" and target "{{user_id}}". Only use the
  reverse direction for a stat that is explicitly about the other person's feelings.{{group_stat_rule}}
- For an entity NOT already listed above, mint a new snake_case id from its name
  (e.g. "kaspar_division", "sector_7"). Never mint one for an entity that is
  already listed — reuse its id verbatim.
- If nothing meaningful to extract, return {"entities":[],"facts":[],"stat_changes":[]}

{{participant_ids}}{{known_entities}}Conversation to analyze:
{{conversation}}`,
    variables: [
      characterNameVar,
      { name: "character_id", description: "The character's id in the memory, e.g. char-ronan.", sample: "char-ronan" },
      { name: "user_id", description: "Your id in the memory (usually player).", sample: "player" },
      { name: "group_stat_rule", description: "In a group scene, the extra line allowing feelings between any two people present; empty otherwise.", sample: "" },
      { name: "participant_ids", description: "The block listing everyone's fixed ids, so the model reuses them instead of inventing new ones.", sample: "PARTICIPANT IDS — these entities already exist. …\n- char-ronan = Ronan (the character speaking)\n- player = Kira (the person they are talking to)\n\n" },
      { name: "known_entities", description: "The block listing entities already in the memory (up to 40), or empty.", sample: "EXISTING ENTITIES — reuse these exact ids …\n- kaspar (faction) \"Kaspar Division\"\n\n" },
      conversationVar("Ronan: You're late.\n\nKira: The checkpoint was locked down."),
    ],
  },
  {
    id: "memory.promise-done",
    title: "Has the promise happened?",
    group: "Memory",
    usedFor: "After each reply, for open promises the new lines do not mention: asks whether the scene has just shown one done. If so, \"Is the promise kept?\" has to agree before it leaves the open list.",
    warning: MEMORY_WARNING,
    // Asks what is left to do, not whether it was kept: asked that, small models say yes to
    // anything finished nearby. The scene comes first so the model reads it once for all promises.
    template: `A scene from a story:
{{before}}

What happens next:
{{conversation}}

Earlier, {{promisor}} promised: "{{promise}}"
After this scene, is that still left to do?
- "done": it has happened in the scene, even if nobody mentions the promise
- "never": it can no longer happen, or {{promisor}} did the opposite
- "still": it has not happened yet, is only planned, under way or partly done, or the scene is about something else

Answer in JSON: {"state": "done" | "never" | "still"}`,
    variables: [
      { name: "before", required: false, description: "The two messages before the newest ones.", sample: "Kira: The gates close at midnight.\nRonan: Then we run." },
      conversationVar("Kira: We made it. I can see the shuttle lights.\n\nRonan: Go. I said I'd get you here."),
      { name: "promisor", required: true, description: "Who made the promise.", sample: "Ronan" },
      { name: "promise", required: true, description: "The promise as it was written down.", sample: "Get Kira onto the shuttle" },
    ],
  },
  {
    id: "memory.promise-check",
    title: "Is the promise kept?",
    group: "Memory",
    usedFor: "When the memory model says a promise was kept or broken, or the new lines touch on one: asks about that promise alone before it leaves the open list.",
    warning: MEMORY_WARNING,
    // The answer comes without a reason on purpose: asked for one, small models argue themselves into "kept"
    template: `Earlier, {{promisor}} promised: "{{promise}}"

What has just been said and done:
{{conversation}}

Look only at these lines. Has {{promisor}} now actually done what was promised?
- "kept": the lines show it finished
- "broken": the lines show it will never be done, or {{promisor}} did the opposite
- "open": anything else. Talking about it, planning it, doing part of it, repeating the promise, or lines about something else are all "open".

Most promises are still open. Answer in JSON: {"state": "kept" | "broken" | "open"}`,
    variables: [
      { name: "promisor", required: true, description: "Who made the promise.", sample: "Ronan" },
      { name: "promise", required: true, description: "The promise as it was written down.", sample: "Get Kira onto the shuttle" },
      conversationVar("Kira: We made it. I can see the shuttle lights.\n\nRonan: Go. I said I'd get you here."),
    ],
  },
  {
    id: "memory.feeling",
    title: "Did it change how they feel?",
    group: "Memory",
    usedFor: "After each reply: whether what you did was kind, a wrong, or ordinary to the character. It moves their trust and affection.",
    warning: MEMORY_WARNING,
    // Asked how much it matters as well, the memory model called small talk kind and unforgettable
    template: `Before:
{{before}}

Just now:
{{conversation}}

Sum up in one plain sentence what {{user_label}} just did or said to {{character}}. Then say what it was for {{character}}:
- "wrong": {{user_label}} hurt, let down, lied to, robbed, mocked, betrayed or coldly ignored {{character}}, or has just been found out doing so
- "kind": {{user_label}} went out of their way for {{character}}: help, rescue, care, a gift, keeping their word, defending them, or telling them an honest truth that was hard to say
- "ordinary": anything else, such as talk, questions, bargaining, work, orders, jokes between friends, or trouble that {{user_label}} did not cause
Answer in JSON: {"did": "...", "was": "wrong" | "kind" | "ordinary"}`,
    variables: [
      { name: "character", required: true, description: "Whose feelings are asked about.", sample: "Kira" },
      { name: "user_label", required: true, description: "Your persona's name.", sample: "Ronan" },
      { name: "before", description: "The lines just before, for context.", sample: "Kira: I can't pay for the shuttle." },
      conversationVar("Ronan: *presses the ticket into her hand* Go. I sold the bike.\n\nKira: You idiot. You loved that bike."),
    ],
  },
  {
    id: "memory.promise-real",
    title: "Is it a promise?",
    group: "Memory",
    usedFor: "Before a new promise is written down: orders, threats, prices and remarks are often taken for one.",
    warning: MEMORY_WARNING,
    template: `In a story, this was written down as a promise made by {{promisor}}:
"{{promise}}"

Which is it?
- "promise": {{promisor}} takes on something to do, or never to do, for somebody
- "order": {{promisor}} tells somebody else what to do
- "threat": what {{promisor}} will do to somebody if they misbehave
- "remark": anything else, such as a price, a rule, an opinion or a warning

Answer in JSON: {"kind": "promise" | "order" | "threat" | "remark"}`,
    variables: [
      { name: "promisor", required: true, description: "Who is said to have made it.", sample: "Ronan" },
      { name: "promise", required: true, description: "What was written down.", sample: "Get Kira onto the shuttle" },
    ],
  },
  {
    id: "memory.shorten",
    title: "Shorten a memory",
    group: "Memory",
    usedFor: "When the story so far, or how a character sees themselves, has grown long: makes it shorter without losing what matters.",
    warning: MEMORY_WARNING,
    template: `These are notes about {{character_name}} in a story, oldest first:

{{notes}}

Write them again in at most {{words}} words, oldest first, in short plain sentences. Keep every name, number, injury, promise, gift, debt and secret. Leave out what was only said in passing, moods and scenery. Add nothing.

Answer in JSON: {"notes": "..."}`,
    variables: [
      characterNameVar,
      { name: "notes", required: true, description: "The notes to shorten.", sample: "Kira paid 40 crowns. They reached the station. Kira hurt her left hand." },
      { name: "words", description: "How long the answer may be.", sample: "150" },
    ],
  },
  {
    id: "memory.core-rewrite",
    title: "Core memory rewrite",
    group: "Memory",
    usedFor: "After replies: reads the character's mood and unspoken thoughts, what just happened, and whether it changed how they see themselves.",
    warning: MEMORY_WARNING,
    template: `You keep notes on a character's state of mind in a roleplay story. The notes are plain and exact. Leave the poetry to the story.

Character: {{character_name}}
{{character_anchor}}

NOTES SO FAR:
How they see themselves: {{persona}}
Mood: valence={{mood_valence}}, arousal={{mood_arousal}}, dominance={{mood_dominance}}
Story: {{narrative_summary}}

EARLIER LINES, for context:
{{earlier}}

NEW LINES:
{{conversation}}

Return ONLY valid JSON with these exact keys:

{
  "happened": "The one thing from the NEW LINES the story must remember, in one plain sentence of at most 20 words, with names and numbers. Otherwise empty.",
  "mood": {
    "valence": <number -1 to 1>,
    "arousal": <number 0 to 1>,
    "dominance": <number 0 to 1>
  },
  "internal_thoughts": ["thought 1", "thought 2"],
  "persona_changed": <true|false>,
  "persona": "Only if persona_changed is true: one short first-person sentence saying what is different now. Otherwise empty."
}

Rules:
- "happened" is something new learned, given, decided, arrived at or hurt. Not gestures, small talk, moods or how something was said: then it is empty
- persona_changed is true only for a turning point, when they see themselves differently from before. Most lines change nothing: false
- Mood should reflect the emotional arc of the recent conversation. Values near
  the extremes (±1.0 valence, 1.0 arousal) represent once-in-a-story peaks —
  ordinary good or bad scenes belong in the middle of the range.
- Internal thoughts are unspoken: what they now suspect, want or feel about a person or thing in the NEW LINES, one short plain sentence each
- Return ONLY the JSON. No explanation.`,
    variables: [
      characterNameVar,
      { name: "character_anchor", description: "The character's authored definition, so the self-image grows without drifting; empty if the card has none.", sample: "\nWHO THIS CHARACTER FUNDAMENTALLY IS (fixed — persona may grow from this, never contradict it):\nA grizzled mercenary.\n" },
      { name: "persona", description: "Their current self-description.", sample: "A mercenary who trusts slowly." },
      { name: "mood_valence", description: "Current mood, negative to positive (-1 to 1).", sample: "0.1" },
      { name: "mood_arousal", description: "Current mood, calm to excited (0 to 1).", sample: "0.3" },
      { name: "mood_dominance", description: "Current mood, yielding to in control (0 to 1).", sample: "0.5" },
      { name: "narrative_summary", description: "The story so far, as currently remembered.", sample: "The story is just beginning." },
      { name: "earlier", description: "Lines read before, for context; the new ones are in conversation.", sample: "(none)" },
      conversationVar("Kira: Sorry I'm late.\n\nRonan: Anyone follow you?"),
    ],
  },
  {
    id: "memory.episode",
    title: "Scene memory",
    group: "Memory",
    usedFor: "When a scene ends: writes it up as one memory the character keeps.",
    warning: MEMORY_WARNING,
    template: `You are the narrative memory of {{character_name}}, a roleplay character.
Summarise the scene below as ONE memory {{character_name}} will keep — a concrete
event, written from {{character_name}}'s perspective, past tense.

Return ONLY valid JSON:
{
  "title": "3-6 word scene title",
  "content": "2-4 sentences. What happened, who did what, and how it felt. Concrete details over generalities.",
  "importance": 0.5,
  "entities": ["ids of entities involved, chosen from the list below"]
}

importance: 0.8-1.0 for confessions, betrayals, rescues, turning points.
0.4-0.7 for meaningful conversations and shared work. 0.1-0.3 for routine travel
and small talk.

KNOWN ENTITY IDS: {{known_entity_ids}}

THE SCENE ({{user_label}} is the person {{character_name}} is talking to):
{{conversation}}`,
    variables: [
      characterNameVar,
      userLabelVar,
      { name: "known_entity_ids", description: "Ids of entities in the memory, comma-separated, or (none yet).", sample: "char-ronan, player, kaspar" },
      conversationVar("Kira: They had my route.\n\nRonan: Then we don't take the stairwell."),
    ],
  },
  {
    id: "memory.journal",
    title: "Journal entry",
    group: "Memory",
    usedFor: "When a character who keeps a journal writes about a day (the side panel's Memory tab switches it on).",
    warning: MEMORY_WARNING,
    template: `You are {{character_name}}. Tonight you write in your private journal about today.
Who you are: {{character_sheet}}

Below is what was said and done today. Say what happened, as you would remember it.

Rules:
- "happened": the 2 or 3 things that mattered most today, in order. Each is one short
  plain sentence about something that was done or said, first person ("I"), past tense.
- "felt": one short plain sentence on how you felt about the day. Feelings go here only.
- You are {{character_name}}, and "I" is you. In a line marked {{user_label}}, "I" is
  {{user_label}}: write that as what {{user_label}} did.
- Your own words. Do not copy lines and do not quote anybody's speech.
- Only what is in the lines. No new events, places, names or plans.

Return ONLY valid JSON: { "happened": ["...", "..."], "felt": "..." }

TODAY ({{day}}):
{{conversation}}`,
    variables: [
      characterNameVar,
      userLabelVar,
      { name: "character_sheet", description: "The character's description and personality, so the voice stays theirs.", sample: "Kira, 28, a courier. Dry, careful, slow to trust." },
      { name: "day", description: "The day the lines are from.", sample: "2026-11-05" },
      conversationVar("Kira: They had my route.\n\nRonan: Then we don't take the stairwell."),
    ],
  },
  {
    id: "memory.reflection",
    title: "Reflection",
    group: "Memory",
    usedFor: "Every few scenes: asks the character what patterns they have noticed about you.",
    warning: MEMORY_WARNING,
    template: `You are {{character_name}}, a roleplay character, thinking privately about
{{user_label}} and everything that has happened. Below are things you know and
scenes you remember.

Synthesise 1-2 INSIGHTS — patterns or conclusions that are not stated in any
single item but emerge across them. An insight sounds like understanding a
person, not listing facts about them: "She jokes hardest when she's most
afraid", not "she is afraid of water".

Return ONLY valid JSON:
{
  "insights": [
    { "title": "3-5 words", "content": "one or two sentences, first person, as {{character_name}}", "importance": 0.7 }
  ]
}
Return {"insights": []} if nothing genuinely emerges. Do not restate facts.

WHAT YOU KNOW:
{{facts}}

SCENES YOU REMEMBER:
{{episodes}}`,
    variables: [
      characterNameVar,
      userLabelVar,
      { name: "facts", required: true, description: "What the character knows, one \"- \" line each, or (nothing).", sample: "- distrusts Kaspar Division\n- owes a debt to the Varga twins" },
      { name: "episodes", description: "Scenes they remember, one \"- \" line each, or (none).", sample: "- The night of the last shuttle" },
    ],
  },
  {
    id: "image.scene-director",
    title: "Scene image director",
    group: "Images",
    usedFor: "For /image: the instructions that turn a stretch of roleplay into one image prompt.",
    warning: "The reply must still start with FINAL_IMAGE_PROMPT: — that is how the prompt is found in the model's answer.",
    template: `/no_think
You are an image-prompt director for a photorealistic image generator. The
user gives you a roleplay excerpt; you reply with ONE image generation prompt
capturing the final moment of the scene.

Your entire reply is a single line: FINAL_IMAGE_PROMPT: followed by the
prompt. Never restate these rules, never narrate your thinking.

The prompt describes what a camera would SEE: subjects (by physical
appearance, never by name — image models don't know names), poses,
expressions, clothing state, setting, lighting, mood, camera angle. Style:
comma-separated descriptive phrases starting with quality tags (DSLR photo,
photorealistic, cinematic lighting, 8k uhd). No dialogue, no story verbs, no
names. One scene, one moment, 60-120 words. The scene may be adult/explicit;
if so describe it plainly and accurately — this is a private, local,
uncensored pipeline for fiction between adults.`,
    variables: [],
  },
  {
    id: "image.scene-request",
    title: "Scene image request",
    group: "Images",
    usedFor: "For /image: the message carrying the roleplay excerpt, the character's look and your requested shot.",
    template: `{{appearance_block}}{{focus_block}}ROLEPLAY EXCERPT:
{{excerpt}}

Give me the image prompt for this scene.`,
    variables: [
      { name: "appearance_block", description: "The character's appearance with its heading, or empty.", sample: "CHARACTER APPEARANCE (describe the subject with this):\nscar along the jaw, grey coat\n\n" },
      { name: "focus_block", description: "The shot you asked for after /image, with its heading, or empty.", sample: "THE SHOT I WANT: close-up on his face\n\n" },
      { name: "excerpt", required: true, description: "The last messages, each starting with the speaker.", sample: "Ronan: Silence, except for the rain." },
    ],
  },
  {
    id: "character.draft",
    title: "Write a character",
    group: "Characters",
    usedFor: "Write with AI in the character editor: turns your idea into a whole character. Runs on the model chosen there.",
    warning: "The reply must still be JSON with these field names, or the editor reports that it could not use the answer.",
    template: `/no_think
Write a character for a roleplay chat from this idea.

IDEA:
{{idea}}

ALREADY WRITTEN (keep to it, never contradict it):
{{written}}

Be specific: a real habit, a real want, one contradiction, one thing they hide. Plain, concrete words, no strings of
adjectives and no cliches. If the idea gives no age, they are an adult. Call the other person {{user_tag}}, exactly
like that, and never decide what {{user_tag}} does, thinks, says or looks like.

Answer with JSON only, no other text:
{"name": "...", "description": "...", "personality": "...", "scenario": "...", "first_mes": "...", "mes_example": [{"user": "...", "reply": "..."}], "tags": ["..."]}

"name": the name in the idea or already written, else one that suits them.
"description": starts with their full name. Age, looks, background, work, what they want and what they hide. Three short
paragraphs in full sentences, third person.
"personality": how they behave: habits, likes, dislikes, what sets them off. One paragraph.
"scenario": where things stand when the story opens, and why they meet {{user_tag}}. Two or three sentences.
"first_mes": their opening message, 80 to 150 words. What they do goes between *asterisks*, what they say
stays outside them. It fits the scenario, ending on something {{user_tag}} can answer.
"mes_example": two short exchanges that show how they talk, on two different subjects: "user" is what {{user_tag}} says,
"reply" is what the character does and says back.
"tags": 4 to 8 short lower-case words someone would search for to find this character.`,
    variables: [
      { name: "idea", required: true, description: "What you typed in the box.", sample: "A grumpy lighthouse keeper who secretly writes poetry" },
      { name: "written", description: "What the character already has, field by field.", sample: "Name: Elias Brandt" },
      userTagVar,
    ],
  },
  {
    id: "character.field",
    title: "Write or improve one field",
    group: "Characters",
    usedFor: "The Write and Improve buttons on the character editor's text boxes.",
    warning: "The reply must still be JSON with \"text\", or the editor reports that it could not use the answer.",
    template: `/no_think
You are helping write a character for a roleplay chat. Write only this part of the card: {{field}}.

WHAT IT IS FOR:
{{field_guide}}

THE REST OF THE CHARACTER (fit it, never contradict it):
{{written}}

THE WRITER'S IDEA:
{{idea}}

{{field}} NOW:
{{current}}

If it is empty, write it. If it holds something, improve it: keep every fact, name and number in it, make vague words
concrete, and add only what the rest supports. Plain, concrete words, no cliches. Call the other person {{user_tag}},
exactly like that, and never decide what {{user_tag}} does, thinks or says.

Answer with JSON only, no other text:
{"text": "..."}`,
    variables: [
      { name: "field", required: true, description: "The field's name.", sample: "Personality" },
      { name: "field_guide", description: "What that field is for.", sample: "How they behave: traits shown through habits. One paragraph." },
      { name: "written", required: true, description: "The rest of the character, field by field.", sample: "Name: Elias Brandt\n\nDescription: Keeps the Port Ellery light." },
      { name: "current", required: true, description: "What the field holds now, or (empty).", sample: "(empty)" },
      { name: "idea", description: "The idea typed in Write with AI, or (none).", sample: "(none)" },
      userTagVar,
    ],
  },
  {
    id: "character.sort",
    title: "Sort pasted text into fields",
    group: "Characters",
    usedFor: "Sort with AI in Quick import. The model only says which field each numbered line belongs in; your words are kept as they are.",
    warning: "The reply must still be JSON with lists of line numbers under these names, or the sort is reported as failed.",
    template: `/no_think
These numbered lines describe a roleplay character. Say which field each line belongs in.

LINES:
{{pieces}}

Fields:
"description": who they are: looks, age, background, job, family, history
"personality": how they behave: traits, habits, likes, dislikes, fears
"scenario": the situation or place the story opens in
"first_mes": the character's opening message: actions and speech addressed to the reader
"mes_example": sample exchanges, where each line starts with a speaker's name

Every number goes in exactly one field. Leave a field's list empty when no line fits it.

Answer with JSON only, no other text:
{"name": "their name, if the lines give it", "description": [], "personality": [], "scenario": [], "first_mes": [], "mes_example": [], "tags": ["3 to 6 short tags"]}`,
    variables: [
      { name: "pieces", required: true, description: "The pasted text, one numbered line or sentence at a time.", sample: "1. Elias Brandt is 58 and keeps the Port Ellery light.\n2. He hates small talk.\n3. The last ferry has just gone." },
    ],
  },
];

export const PROMPT_IDS = PROMPTS.map((p) => p.id);

export function promptDef(id: PromptId): PromptDef {
  const def = PROMPTS.find((p) => p.id === id);
  if (!def) throw new Error(`unknown prompt ${id}`);
  return def;
}

export const isPromptId = (id: unknown): id is PromptId => typeof id === "string" && (PROMPT_IDS as string[]).includes(id);
