export function estimatePostCardTitleWidthEm(title: string): number {
  let raw = 0;

  for (const char of title.trim()) {
    if (/[\u3000-\u303F\u3400-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u.test(char)) {
      raw += 1;
    } else if (/\s/u.test(char)) {
      raw += 0.30;
    } else if (/[MW]/.test(char)) {
      raw += 0.94;
    } else if (/[IJ]/.test(char)) {
      raw += 0.36;
    } else if (/[ADGHKNOQRUVXY]/.test(char)) {
      raw += 0.76;
    } else if (/[A-Z]/.test(char)) {
      raw += 0.64;
    } else if (/[mw]/.test(char)) {
      raw += 0.88;
    } else if (/[ijlfrt]/.test(char)) {
      raw += 0.36;
    } else if (/[a-z]/.test(char)) {
      raw += 0.58;
    } else if (/[0-9]/.test(char)) {
      raw += 0.60;
    } else if (/[!,.:;'"|()\[\]/_\-]/.test(char)) {
      raw += 0.36;
    } else if (/[@%&#+=~$]/.test(char)) {
      raw += 0.78;
    } else if (/[\u0021-\u007E]/.test(char)) {
      raw += 0.54;
    } else if (char.codePointAt(0)! > 0xFFFF || /\p{Extended_Pictographic}/u.test(char)) {
      raw += 1.15;
    } else {
      raw += 0.70;
    }
  }

  return Math.max(1, Math.round(raw * 1.06 * 100) / 100);
}
