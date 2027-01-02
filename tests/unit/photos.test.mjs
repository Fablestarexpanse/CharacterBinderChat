// Photo messages: the opt-in switches and reading a character's [photo: …].

import { test } from "node:test";
import assert from "node:assert/strict";

const { takePhotoMarkers } = await import("../../lib/chat/photos.ts");
const { mayOfferPhotos, cleanContactSettings, DEFAULT_CONTACT } = await import("../../lib/media/contact.ts");

test("everything is off by default; both switches must be on to offer photos", () => {
  assert.deepEqual(DEFAULT_CONTACT, { enabled: false, reviewMedia: true, paused: false, userStatus: "available", userNote: "", quietStart: 1380, quietEnd: 480, dailyLimit: 3, notifications: false, sounds: true, realTime: false });
  // sounds: true is safe as a default: nothing calls or texts while the master switch (enabled) is off
  const c = cleanContactSettings({ enabled: "yes", reviewMedia: false, notifications: 1, userStatus: "busy", dailyLimit: 99, quietStart: 9999, extra: 1 });
  assert.equal(c.enabled, false, "only a real true turns it on");
  assert.equal(c.notifications, false);
  assert.equal(c.reviewMedia, false);
  assert.equal(c.userStatus, "available", "an unknown status is not stored");
  assert.equal(c.dailyLimit, 3, "an out-of-range limit falls back");
  assert.equal(c.quietStart, 1380);
  assert.equal("extra" in c, false);
  const on = { enabled: true, reviewMedia: true };
  assert.equal(mayOfferPhotos(on, { contact: { photos: true } }), true);
  assert.equal(mayOfferPhotos(on, { contact: {} }), false, "the character was not allowed");
  assert.equal(mayOfferPhotos({ ...on, enabled: false }, { contact: { photos: true } }), false, "the master switch is off");
  assert.equal(mayOfferPhotos(on, undefined), false);
});

test("a marker on its own line becomes the photo and leaves the text", () => {
  const r = takePhotoMarkers("Here, so you know I made it.\n[photo: standing by the boarded window, rain outside]\nDon't show anyone.");
  assert.equal(r.photo, "standing by the boarded window, rain outside");
  assert.equal(r.text, "Here, so you know I made it.\n\nDon't show anyone.");
  assert.equal(takePhotoMarkers("[Selfie: \"grinning at the camera\"]").photo, "grinning at the camera", "selfie and quotes accepted");
  assert.equal(takePhotoMarkers("[photo: a]\n[photo: b]").photo, "a", "one photo per reply");
  assert.equal(takePhotoMarkers("[photo: a]\n[photo: b]").text, "", "both markers are removed");
});

test("anything that is not a marker on its own line is left alone", () => {
  for (const t of ["I'd send a [photo: of me] but no.", "No markers here.", "[photograph: x]"]) {
    const r = takePhotoMarkers(t);
    assert.equal(r.photo, null, t);
    assert.equal(r.text, t);
  }
});

test("a voice note is offered only with both switches and a voice, and its marker is taken out of the reply", async () => {
  const { takeVoiceNote } = await import("../../lib/chat/voiceNotes.ts");
  const { mayOfferVoiceNotes } = await import("../../lib/media/contact.ts");
  const on = { ...DEFAULT_CONTACT, enabled: true };
  const voice = { demo: "en-Alice_woman" };
  assert.equal(mayOfferVoiceNotes(on, { contact: { voiceNotes: true }, voice }), true);
  assert.equal(mayOfferVoiceNotes(on, { contact: { voiceNotes: true } }), false, "no voice to say it in");
  assert.equal(mayOfferVoiceNotes(on, { contact: { photos: true }, voice }), false, "photos allowed is not voice notes allowed");
  assert.equal(mayOfferVoiceNotes({ ...on, enabled: false }, { contact: { voiceNotes: true }, voice }), false, "the master switch is off");
  const r = takeVoiceNote("Can't type, driving.\n[voice note: \"I'm ten minutes out. Put the kettle on.\"]");
  assert.equal(r.words, "I'm ten minutes out. Put the kettle on.");
  assert.equal(r.text, "Can't type, driving.");
  assert.equal(takeVoiceNote("[Voice message: a]\n[voicenote: b]").words, "a", "one note per reply");
  assert.equal(takeVoiceNote("He left a [voice note: hi] on it").words, null, "only on a line of its own");
});
