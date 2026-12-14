export function toggleAnalysisDate(selected, date) {
  if (selected.includes(date)) return selected.filter((item) => item !== date);
  return selected.length < 2 ? [...selected, date] : selected;
}

export function isAnalysisDateDisabled(selected, date) {
  return selected.length >= 2 && !selected.includes(date);
}
