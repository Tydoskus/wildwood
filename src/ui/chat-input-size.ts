export const CHAT_INPUT_MAX_HEIGHT = 54;

type SizedInput = Pick<HTMLTextAreaElement, "value" | "scrollHeight" | "clientHeight" | "clientWidth"> & {
  style: Pick<CSSStyleDeclaration, "height">;
};

/** Grows the composer with its text. Measuring the natural height needs
 * `height: auto`, which lays the page out once to read and again to paint,
 * on every typed frame. Typed text is almost always appended, and appending
 * can only keep or grow the natural height: when the box it was sized for
 * still fits (or is already at its cap), one read settles it and the
 * frame's own layout has nothing left to do. */
export function createChatInputSizer(input: SizedInput) {
  let sizedValue: string | null = null, sizedHeight = "", sizedWidth = -1;
  return function size() {
    const value = input.value;
    if (sizedValue !== null && value.startsWith(sizedValue) && input.style.height === sizedHeight
      && input.clientWidth === sizedWidth
      && (sizedHeight === `${CHAT_INPUT_MAX_HEIGHT}px` || input.scrollHeight <= input.clientHeight)) {
      sizedValue = value;
      return;
    }
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, CHAT_INPUT_MAX_HEIGHT)}px`;
    sizedValue = value; sizedHeight = input.style.height; sizedWidth = input.clientWidth;
  };
}

/** Enter sends, except during IME composition or when adding a line with Shift. */
export function bindChatInput(input: HTMLTextAreaElement, form: HTMLFormElement) {
  let composing = false;
  input.addEventListener("compositionstart", () => { composing = true; });
  input.addEventListener("compositionend", () => { composing = false; });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || composing || event.keyCode === 229) return;
    event.preventDefault();
    form.requestSubmit();
  });
  input.addEventListener("beforeinput", (event) => {
    if (event.isComposing || composing) return;
    if (event.inputType !== "insertLineBreak" && event.inputType !== "insertParagraph") return;
    event.preventDefault();
    form.requestSubmit();
  });
  let sizingInput = false;
  const sizeInput = createChatInputSizer(input);
  input.addEventListener("input", (event) => {
    if (event instanceof InputEvent && !event.isComposing && !composing && (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph")) {
      input.value = input.value.replace(/\n$/, "");
      form.requestSubmit();
    }
    if (sizingInput) return;
    sizingInput = true;
    requestAnimationFrame(() => {
      sizingInput = false;
      sizeInput();
    });
  });
}
