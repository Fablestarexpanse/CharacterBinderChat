# Images and video

Pictures and clips are made by **[ComfyUI](https://github.com/comfyanonymous/ComfyUI)** running on your computer (or a
cloud image service you add).

## Connecting ComfyUI

1. Start ComfyUI (default `http://127.0.0.1:8188`).
2. **Settings → Media → Media connections**: **Use my ComfyUI** under Images (and Video).
3. **Test** makes a real image (or a 2-second clip for video).
4. Under **Use for**, pick which connection makes portraits, photo messages, scene images and video.

## Workflows

The **Workflows** screen lists the bundled workflows (including **Krea2 photo** and **MOSS photo**) and any you add.
To add your own, in ComfyUI use **Export (API)** and drop the file on the Workflows screen: FableChat finds the prompt,
seed and size inputs itself.

## Making pictures

- **`/image`** in the message box draws the current scene; `/image a close-up of her hands` steers it.
- The **image icon** under a reply draws that moment.
- **Image Studio** (sidebar) makes pictures from a prompt. Under a render: **Delete** (with Undo) and
  **Use for a character** (set as someone's portrait, or start a new character from it).
- In a chat, the inspector's **Images** tab is that chat's own: it lists only pictures made in that chat, and its
  settings (workflow, size, steps…) are kept for that chat. Every picture made in the chat uses them: `/image`, photo
  messages and clips. **Use Image Studio's settings** goes back to the shared ones. The **Image Studio** page keeps the
  shared settings that new chats start from.
- **Comic it** — see [Comic pages](#comic-pages) below.
- **Gallery** keeps everything made. Deleting a chat keeps its pictures (under "Deleted chat") unless you tick "Also
  delete its pictures".

## Comic pages

Switch it on in **Settings → Media → Comic-it**; a **Comic it** button then sits beside the picture button in the
message box. It needs ComfyUI with the MOSS photo workflow's models.

- **What a page covers:** the story since the last page. The memory model writes up to six panels with speech balloons
  and narration, FableChat lays the page out, and MOSS-Image draws it with the lettering spelled exactly. A phone
  call or a text is drawn as two places: one person to a panel, the other as a voice from the phone.
- **Each page carries on** where the last one ended, even after you branch the chat or delete a message. The persona
  you played and anyone who keeps turning up (a ghost, a stranger) keep their look from page to page.
- **On the page in the chat:** **Redo page** writes a new script for the same stretch and draws it; **Re-draw** draws
  the same panels and lines again (with the current looks, LoRAs and style); the bin deletes it. Deleting the latest
  page means the next one starts where it did, so you can make that stretch again.
- **Pages are kept inside FableChat**, so they survive ComfyUI's output folder being cleared.
- **Style:** describe the art style on the Comic-it card, and optionally pick a **style LoRA** (LoRAs made for
  MOSS-Image are listed first; others won't work on MOSS). A character's own comic LoRA goes in their look (below).
- MOSS sometimes misspells a word in a long balloon; Re-draw usually fixes it.

## A character's look

In the editor, **How images draw them** describes them for image models:

- **Fill from description** — the local memory model reads their description and personality and writes both tag sets
  below for you. **Undo** puts back what was there.
- **Image tags** — a short description used word for word in every picture of them (hair, eyes, build, clothes).
- **Image tags, undressed** (optional) — the same person with no clothing words. Each picture picks one set by itself:
  when its prompt (written by the scene director from the story, a photo line, or what you typed) has them nude or
  undressed, these lead; otherwise the usual tags. Portraits always use the usual tags. For adult characters only.
- **Avoid** — what to keep out.
- **LoRA** — a LoRA trained on them, with its trigger word and weight.
- **LoRA for comic pages** — a MOSS-Image LoRA of them for Comic it and MOSS-drawn cards, kept apart from the LoRA
  above because that one is for a different image model.
- **Fixed seed** — the same face more often, less variety.
- **Reference pictures** — their portrait and any picture you **Keep as reference**.
- **Make pictures look like** them — uses the reference pictures with a likeness workflow so faces stay consistent.

Personas have the same, so pictures of you look like you.

## Clips

**Make a clip** under a photo turns it into a few seconds of video with sound, through **MiniMax H3**. Everyone in the
scene (the character, your persona, others present) is given to it as a reference so faces hold. **Cancel** stops the
job in ComfyUI.

H3 needs these files in ComfyUI (Hugging Face `Comfy-Org/MiniMax-H3`):
`minimax_h3_fl2va_pruned_int8_convrot` and `minimax_h3_ref2va_pruned_int8_convrot` (diffusion_models),
`qwen3vl_32b_minimax_h3_nvfp4_awq` (text_encoders), `minimax_h3_video_vae_fp16` and `minimax_h3_audio_vae_fp32` (vae),
and the turbo LoRAs `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16` and `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16`
(loras, in a `MiniMax H3` subfolder). If one is missing, FableChat names it.

## Saving copies to a folder

Pictures and clips live inside FableChat (and in backups). To also get a copy of each in a folder, set one in
**Settings → Media → Save chat media to a folder**, optionally one sub-folder per character.
