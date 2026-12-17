export function applyMergeFields(
  template: string,
  context: Record<string, string | number | null | undefined>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key) => {
    const val = context[key];
    if (val === undefined || val === null) return "";
    return String(val);
  });
}
