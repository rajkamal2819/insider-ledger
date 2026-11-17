// Insider-list export templates. The column mapping is data, not code, so a desk check can correct it
// without touching logic (04_feature_specs.md F9).
//
// EU/UK: Commission Implementing Regulation (EU) 2026/1291, Annex I, Template 1 (section for one piece of
// inside information). Column list from desk check D1 on 17 Nov 2026, read from two secondary sources
// because the Official Journal text could not be fetched; confirm against the Official Journal before
// relying on it (workspace/plan/11_risks_and_decisions.md).

export type ColumnSource =
  | 'first_names'
  | 'surnames'
  | 'professional_phone'
  | 'function_and_reason'
  | 'obtained'
  | 'ceased'
  | 'national_id_or_dob';

export interface TemplateColumn {
  header: string;
  source: ColumnSource;
  /** Not held in Atlassian: always blank, and named in the header note. */
  notHeld?: boolean;
}

export interface ExportTemplate {
  id: string;
  title: string;
  reference: string;
  columns: TemplateColumn[];
  headerFields: string[];
}

export const EU_UK_INSIDER_LIST: ExportTemplate = {
  id: 'eu_uk_insider_list',
  title: 'Insider list: section for a specific piece of inside information',
  reference: 'Template 1, Annex I, Commission Implementing Regulation (EU) 2026/1291 (column list to be confirmed against the Official Journal)',
  headerFields: [
    'Inside information',
    'Date and time (creation of this section, i.e. when the inside information was identified)',
    'Date and time (last update)',
    'Date of transmission to the competent authority',
  ],
  columns: [
    { header: 'First name(s) of the insider', source: 'first_names' },
    { header: 'Surname(s) of the insider', source: 'surnames' },
    { header: 'Professional telephone number(s)', source: 'professional_phone', notHeld: true },
    { header: 'Function and reason for being an insider', source: 'function_and_reason' },
    { header: 'Obtained (date and time at which the person obtained access to the inside information; yyyy-mm-dd, hh:mm UTC)', source: 'obtained' },
    { header: 'Ceased (date and time at which the person ceased to have access to the inside information; yyyy-mm-dd, hh:mm UTC)', source: 'ceased' },
    { header: 'National identification number (if applicable), or date of birth (yyyy-mm-dd)', source: 'national_id_or_dob', notHeld: true },
  ],
};

export const TEMPLATES: Record<string, ExportTemplate> = { [EU_UK_INSIDER_LIST.id]: EU_UK_INSIDER_LIST };
