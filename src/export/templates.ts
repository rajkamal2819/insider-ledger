// Insider-list export templates. The column mapping is data, not code, so a desk check can correct it
// without touching logic (04_feature_specs.md F9).
//
// EU: Commission Implementing Regulation (EU) 2026/1291 of 12 June 2026 (OJ L, 2026/1291, 15.6.2026), Annex I,
// Template 1 (section for one specific piece of inside information). Headers and formats are copied from the
// Official Journal text (desk check D1, confirmed 19 Nov 2026). This is the EU format; the UK has its own rules.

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
  title: 'Insider list: section related to a specific piece of inside information',
  reference: 'Template 1, Annex I, Commission Implementing Regulation (EU) 2026/1291',
  headerFields: [
    'Description of the specific piece of inside information to which this section relates to',
    'Date and time of creation of this section (i.e. when the specific piece of inside information was identified) [yyyy-mm-dd, hh:mm UTC]',
    'Date and time of the last update of this section [yyyy-mm-dd, hh:mm UTC]',
    'Date of transmission to the competent authority [yyyy-mm-dd]',
  ],
  columns: [
    { header: 'First name(s) of the insider', source: 'first_names' },
    { header: 'Surname(s) of the insider', source: 'surnames' },
    { header: 'Professional telephone number(s) (work direct telephone line and work mobile numbers)', source: 'professional_phone', notHeld: true },
    { header: 'Function and reason for being insider', source: 'function_and_reason' },
    { header: 'Obtained (the date and time when the insider obtained access to the specific piece of inside information) [yyyy-mm-dd, hh:mm UTC]', source: 'obtained' },
    { header: 'Ceased (the date and time when the insider ceased to have access to the specific piece of inside information) [yyyy-mm-dd, hh:mm UTC]', source: 'ceased' },
    { header: 'National Identification Number (if applicable) or otherwise Date of Birth', source: 'national_id_or_dob', notHeld: true },
  ],
};

export const TEMPLATES: Record<string, ExportTemplate> = { [EU_UK_INSIDER_LIST.id]: EU_UK_INSIDER_LIST };
