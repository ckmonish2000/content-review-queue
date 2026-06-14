export const LOCALES = ["west_coast", "east_coast", "midwest", "south"];
export function isLocale(value) {
    return typeof value === "string" && LOCALES.includes(value);
}
