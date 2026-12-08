/** Saves a file the server made (a spreadsheet, a template, a ZIP) under a name a computer takes. */
export function saveFile(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
