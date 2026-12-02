export function normalizeForComparison(text) {
    return text.replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE");
}
