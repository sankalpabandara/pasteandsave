// How a browser can pass our film on to WhatsApp when it comes straight from
// the page. No imports, so the tests can load this file on its own.

/**
 * film: the phone's share menu takes the film and the caption together.
 * film only: an iPhone, where WhatsApp drops a film that comes with words.
 * link: a phone whose browser cannot hand over files, such as the one inside
 *   Facebook. WhatsApp opens with the caption and its link instead.
 * file: a computer. The film is saved there and posted by hand.
 */
export type ShareKind = "film" | "film only" | "link" | "file";

export function shareKind(browser: { agent: string; touchPoints: number; files: boolean }): ShareKind {
  // An iPad says it is a Mac, but a Mac has no touch screen.
  const apple = /iPhone|iPad|iPod/.test(browser.agent) || (/Macintosh/.test(browser.agent) && browser.touchPoints > 1);
  if (apple) return browser.files ? "film only" : "link";
  if (/Android/.test(browser.agent)) return browser.files ? "film" : "link";
  return /Mobile/.test(browser.agent) ? "link" : "file";
}

/** Opens WhatsApp with words already typed, for the person to choose who gets them. */
export const whatsAppWith = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
