/** How the page answers a tap. Guests who ask their phone for less motion get the result at once, without the movement. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const glide = (): ScrollBehavior => (calm() ? "auto" : "smooth");

/** Scrolls softly to an element. */
export function glideTo(el: Element | null | undefined) {
  el?.scrollIntoView({ behavior: glide(), block: "start" });
}

/**
 * Changes the page as one movement: what is on both sides goes from its old place to its new one (named with
 * view-transition-name), the rest fades over. Browsers that can't, and calm phones, just change.
 */
export function morph(change: () => void) {
  if (calm() || !document.startViewTransition) return change();
  // Skipped when another one starts, or the page is hidden: the change itself is still made.
  document.startViewTransition(change).ready.catch(() => {});
}

/**
 * Adding an item, as one short movement (about half a second in all):
 * 1. the button gives under the finger and fills with gold from where it was touched: at once, so it feels like the guest's own doing;
 * 2. the item's photo lifts and is tossed in a curve to the order bar, so the eye is led to where the item went;
 * 3. the bar takes it: the photo stays there, the amount rolls over, and a light passes across it once.
 * This is for something new in the order. One more of the same only rolls the numbers: a big answer every time soon tires.
 * No sound: it is used inside a hall.
 */
export type Feel = { kind: "new"; from: Element; to?: () => HTMLElement | null } | { kind: "more" } | { kind: "less" };

/** From the tap until the photo lands. Kept under half a second: longer starts to feel like waiting. */
export const FLIGHT_MS = 440;

export function answer(feel: Feel) {
  // A light tick in the hand, on phones that can (Android); iPhones don't let web pages do this.
  if (feel.kind !== "less") navigator.vibrate?.(feel.kind === "new" ? 18 : 8);
  if (calm() || feel.kind === "less") return;
  if (feel.kind === "more") return void requestAnimationFrame(() => swell(1.012));
  // Measured now: the button may be gone after the next paint, and the bar may only be there then.
  const { from, to } = feel;
  const start = from.getBoundingClientRect();
  requestAnimationFrame(() => toss(from, start, to?.()));
}

/**
 * The cart bar takes in what was added while it was hidden (behind an item's sheet): it swells once and a light
 * crosses it, after the sheet has gone.
 */
export function welcome() {
  if (calm()) return;
  setTimeout(() => {
    swell(1.03);
    orderBar()
      ?.querySelector("[data-order-light]")
      ?.animate([{ transform: "translateX(-110%)" }, { transform: "translateX(320%)" }], { duration: 750, easing: "cubic-bezier(0.3, 0, 0.3, 1)" });
  }, 280);
}

const orderBar = () => document.querySelector<HTMLElement>("[data-order-bar]");

/** Where an element inside the bar rests, whatever movement the bar is in the middle of. */
function restingPlace(bar: HTMLElement, el: HTMLElement) {
  let { left, top } = bar.getBoundingClientRect();
  for (let at: HTMLElement | null = el; at && at !== bar; at = at.offsetParent as HTMLElement | null) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  return { left, top, size: el.offsetHeight };
}

/**
 * `target`: where it lands instead of the cart bar, such as the Done button of an item's sheet, which sits over
 * the bar. Its button then takes it in.
 */
function toss(from: Element, start: DOMRect, target?: HTMLElement | null) {
  const bar = target ? target.closest<HTMLElement>("button, [data-order-bar]") : orderBar();
  const slot = target ?? bar?.querySelector<HTMLElement>("[data-order-slot]");
  if (!bar || !slot) return;
  // A photo, or the category's art standing in for one, or else a gold dot.
  const photo =
    from instanceof HTMLImageElement
      ? (from.cloneNode() as HTMLImageElement)
      : from instanceof HTMLElement && from.dataset.art !== undefined
        ? (from.cloneNode(true) as HTMLElement)
        : document.createElement("span");
  const end = restingPlace(bar, slot);
  const size = Math.min(start.width, start.height);
  const box = { left: start.left + (start.width - size) / 2, top: start.top + (start.height - size) / 2 };
  // One element per direction: quick across and gathering speed down makes the curve of something tossed.
  const across = document.createElement("div");
  const down = document.createElement("div");
  across.className = target ? "toss toss-top" : "toss";
  across.ariaHidden = "true";
  Object.assign(across.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${size}px`, height: `${size}px` });
  photo.className = photo instanceof HTMLImageElement ? "toss-photo" : photo.dataset.art !== undefined ? `${photo.className} toss-photo` : "toss-photo gold";
  photo.removeAttribute("loading");
  // The art's picture stays in its middle as it flies.
  if (photo.dataset.art !== undefined) photo.style.display = "flex";
  down.append(photo);
  across.append(down);
  document.body.append(across);
  const duration = FLIGHT_MS;
  const [dx, dy] = [end.left - box.left, end.top - box.top];
  across.animate([{ transform: "none" }, { transform: `translateX(${dx}px)` }], { duration, easing: "cubic-bezier(0.3, 0.3, 0.4, 1)", fill: "both" });
  const fall = down.animate(
    [
      { transform: "none", easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
      { transform: "translateY(-10px) scale(1.05)", offset: 0.2, easing: "cubic-bezier(0.55, 0, 0.75, 0.75)" },
      { transform: `translateY(${dy}px) scale(${end.size / size})` },
    ],
    { duration, fill: "both" },
  );
  photo.animate([{ borderRadius: "1.5rem" }, { borderRadius: "50%" }], { duration: duration * 0.7, fill: "both" });
  // The one on the page gives a little, as if this one was taken from it.
  from.animate([{ scale: 1 }, { scale: 0.93 }, { scale: 1 }], { duration: 320, easing: "ease-out" });
  fall.finished
    .then(() => {
      swell(1.03, bar);
      const light = bar.querySelector("[data-order-light]");
      light?.animate([{ transform: "translateX(-110%)" }, { transform: "translateX(320%)" }], { duration: 750, easing: "cubic-bezier(0.3, 0, 0.3, 1)" });
    })
    .catch(() => {})
    .finally(() => across.remove());
}

/** The bar (or the button `at`) takes in what it was given, and settles. */
function swell(to: number, at: HTMLElement | null = orderBar()) {
  (at?.matches("button") ? at : at?.querySelector("button"))?.animate([{ scale: 1 }, { scale: to, offset: 0.35, easing: "ease-in-out" }, { scale: 1 }], {
    duration: 340,
    easing: "ease-out",
  });
}
