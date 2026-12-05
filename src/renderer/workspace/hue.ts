/** A steady color for each note, from its name (cards, list and graph agree). */
export const hue = (name: string): number => [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 360, 7)
