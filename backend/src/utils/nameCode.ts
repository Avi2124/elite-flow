export const generateNameShortCode = (name: string): string => {
  const normalizedName = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").toUpperCase();
  const words = normalizedName.match(/[A-Z0-9]+/g) ?? [];
  if (words.length === 0) {
    throw new Error("Cannot generate a code from this name");
  }
  if (words.length === 1) {
    return words[0].slice(0, 3);
  }
  return words.map((word) => word[0]).join("");
};