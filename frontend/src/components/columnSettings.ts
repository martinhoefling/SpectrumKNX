/** Labels for the column-header settings dialog. */
export function columnSettingLabel(col: string): string {
  if (col === 'dpt') return 'DPT';
  return col.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
}

export const COLUMN_SETTINGS_DIALOG_W = 280;
